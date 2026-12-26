import { servicesMethods, type ServicesEvents } from '@tgcs/core/api/services.ts'
import type { BoardSeen, InstallProgress } from '@tgcs/core/api/services-firmware.ts'
import type { SerialPortInfo } from '@tgcs/core/api/link.ts'
import { parseApj, readDefaults } from '@tgcs/core/firmware/apj.ts'
import { fromBase64 } from '@tgcs/core/firmware/bytes.ts'
import { DfuDevice, parseMemory } from '@tgcs/core/firmware/dfu.ts'
import { isSignedBy } from '@tgcs/core/firmware/signing.ts'
import type { Transport, TransportState } from '@tgcs/core/link/transport.ts'
import { encodeV2, FrameParser, MAV_CMD, type MavFrame } from '@tgcs/core/mavlink/index.ts'
import { createClient } from '@tgcs/core/rpc/index.ts'
import { Emitter } from '@tgcs/core/util/event.ts'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { zipSync } from 'fflate'
import { describe, expect, it, onTestFinished } from 'vitest'
import { FakeBoard, type BoardOptions } from '../../core/test/firmware/board.ts'
import { apj, arduImage, noise } from '../../core/test/firmware/image.ts'
import { canImage } from '../src/firmware/files.ts'
import type { Hardware } from '../src/firmware/ports.ts'
import type { UsbInfo } from '../src/firmware/usb.ts'
import { ServicesHost } from '../src/index.ts'
import { fakeFetch, localServer, noFetch, portPair, put, tempDir } from './helpers.ts'

/** A flight controller on USB: its firmware runs and speaks MAVLink, until it is told to restart into its bootloader. */
class UsbBoard {
  state: 'app' | 'bootloader' | 'unplugged' = 'app'
  answer: 'accepts' | 'refuses' | 'is silent' = 'accepts'
  path = '/dev/cu.usbmodem1'
  /** the port it has as a bootloader */
  loaderPath = '/dev/cu.usbmodem1'
  board: FakeBoard
  #data: ((d: Uint8Array) => void) | undefined
  #gone: ((s: TransportState) => void) | undefined
  constructor(o: BoardOptions = {}) {
    this.board = new FakeBoard((d) => setImmediate(() => this.#data?.(d)), o)
  }
  get at() {
    return this.state === 'app' ? this.path : this.loaderPath
  }
  ports(): SerialPortInfo[] {
    if (this.state === 'bootloader' && this.board.booted) this.state = 'app'
    return this.state === 'unplugged' ? [] : [{ path: this.at, description: 'a board', vendorId: '2dae', productId: this.state === 'app' ? '1058' : '1057', serialNumber: '1' }]
  }
  open(path: string, onData: (d: Uint8Array) => void, onState: (s: TransportState) => void): () => void {
    if (path !== this.at || this.state === 'unplugged') throw new Error(`There is no port ${path}. Check that the device is plugged in.`)
    this.#data = onData
    this.#gone = onState
    const beat = () => this.state === 'app' && this.answer !== 'is silent'
      && onData(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1 }))
    const timer = setInterval(beat, 20)
    return () => {
      clearInterval(timer)
      this.#data = undefined
    }
  }
  #parser = new FrameParser()
  #hear(f: MavFrame): void {
    if (!f.is('COMMAND_LONG') || f.data.command !== MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN) return
    const ok = this.answer === 'accepts'
    this.#data?.(encodeV2('COMMAND_ACK', { command: f.data.command, result: ok ? 0 : 2, target_system: 255, target_component: 190 }, { sysid: 1, compid: 1 }))
    if (ok && f.data.param1 === 3) setTimeout(() => {
      this.state = 'bootloader'
      this.#gone?.({ error: 'unplugged' })
    }, 30)
  }
  write(d: Uint8Array): void {
    if (this.state === 'bootloader') this.board.receive(d)
    else for (const f of this.#parser.push(d)) this.#hear(f)
  }
}
function hardware(boards: UsbBoard[], more: Partial<Hardware> = {}): Hardware {
  return {
    serialPorts: () => Promise.resolve(boards.flatMap((b) => b.ports())), usb: () => Promise.resolve([]), dfu: () => Promise.reject(new Error('none')),
    serial: (path): Transport => {
      const [data, state] = [new Emitter<Uint8Array>(), new Emitter<TransportState>()]
      let close: (() => void) | undefined
      let board: UsbBoard | undefined
      return {
        id: path, label: path, kind: 'serial', stats: { bytesIn: 0, bytesOut: 0 }, state: 'open', onData: data.event, onState: state.event,
        open: () => {
          board = boards.find((b) => b.ports().some((p) => p.path === path))
          if (!board) return Promise.reject(new Error(`There is no port ${path}.`))
          close = board.open(path, (d) => data.emit(d), (s) => state.emit(s))
          return Promise.resolve()
        },
        close: () => {
          close?.()
          return Promise.resolve()
        },
        write: (d) => {
          board!.write(d)
          return Promise.resolve()
        },
      } as Transport
    },
    ...more,
  }
}
function start(hw: Hardware, fetch = noFetch) {
  const dataDir = tempDir()
  const host = new ServicesHost({ dataDir, logDir: join(dataDir, 'logs'), fetch, hardware: hw })
  onTestFinished(() => host.stop())
  const [a, b] = portPair()
  host.attach(a)
  return { client: createClient<typeof servicesMethods, ServicesEvents>(b), dataDir, host }
}
const image = noise(9_000)
const file = (dir: string, json = apj(image)) => put(join(dir, 'arducopter.apj'), json)
/** Everything after the numbers that count down. */
const texts = (p: InstallProgress[]) => [...new Set(p.map((x) => x.step))]

describe('installing through the bootloader', () => {
  it('restarts the board, writes the firmware and starts it', async () => {
    const usb = new UsbBoard()
    const { client, dataDir } = start(hardware([usb]))
    const [seen, busy]: [InstallProgress[], boolean[]] = [[], []]
    client.on('firmwareBusy', (b) => busy.push(b))
    const r = await client.call('firmware.install', { source: { path: file(dataDir) }, port: usb.path, same: false }, { onProgress: (p) => seen.push(p) })
    expect(r).toMatchObject({ result: 'installed', board: { boardId: 1063 } })
    expect(usb.board.flash.subarray(0, image.length)).toEqual(image)
    expect(usb.board.booted).toBe(true)
    expect(texts(seen)).toEqual(['restart', 'look', 'erase', 'write', 'verify'])
    expect(busy).toEqual([true, false])
  })
  it('finds it again when its bootloader is another port, and leaves other boards alone', async () => {
    const [usb, other] = [new UsbBoard(), new UsbBoard()]
    usb.loaderPath = '/dev/cu.usbmodem7'
    other.path = other.loaderPath = '/dev/cu.usbmodem9'
    other.state = 'bootloader'
    const { client, dataDir } = start(hardware([other, usb]))
    await client.call('firmware.install', { source: { path: file(dataDir) }, port: usb.path, same: false })
    expect([usb.board.booted, other.board.booted, other.board.log]).toEqual([true, false, []])
  })
  it('refuses a firmware for another board at once, and erases nothing', async () => {
    const usb = new UsbBoard({ boardId: 9 })
    const { client, dataDir } = start(hardware([usb]))
    await expect(client.call('firmware.install', { source: { path: file(dataDir) }, port: usb.path, same: false })).rejects.toThrow('This firmware is for board type 1063, and the board is type 9.')
    expect(usb.board.log).toEqual([])
  })
  it('says so when the board has it already, and writes it again only when told to', async () => {
    const usb = new UsbBoard()
    usb.board.flash.fill(0xff).set(image)
    const { client, dataDir } = start(hardware([usb]))
    const source = { path: file(dataDir) }
    expect((await client.call('firmware.install', { source, port: usb.path, same: false })).result).toBe('same')
    expect(usb.board.log).toEqual(['boot'])
    usb.board.booted = false
    usb.state = 'bootloader'
    expect((await client.call('firmware.install', { source, port: usb.path, same: true })).result).toBe('installed')
    expect(usb.board.log).toEqual(['boot', 'erase', 'boot'])
  })
  it('passes on that the vehicle refused to restart', async () => {
    const usb = new UsbBoard()
    usb.answer = 'refuses'
    const { client, dataDir } = start(hardware([usb]))
    await expect(client.call('firmware.install', { source: { path: file(dataDir) }, port: usb.path, same: false })).rejects.toThrow("The vehicle wouldn't restart")
    expect(usb.board.log).toEqual([])
  })
  it('waits for a board that is plugged in, and can be cancelled while it does', async () => {
    const usb = new UsbBoard()
    usb.state = 'unplugged'
    const { client, dataDir } = start(hardware([usb]))
    const source = { path: file(dataDir) }
    const stop = new AbortController()
    const waiting = client.call('firmware.install', { source, same: false }, { signal: stop.signal, onProgress: () => stop.abort() })
    await expect(waiting).rejects.toThrow()
    setTimeout(() => (usb.state = 'bootloader'), 300)
    // the one before may still be letting go
    await expect.poll(() => client.call('firmware.install', { source, same: false }).then((r) => r.result, (e: Error) => e.message), { timeout: 5000 }).toBe('installed')
  })
  it('goes on when it is cancelled after the erasing began', async () => {
    const usb = new UsbBoard()
    const { client, dataDir } = start(hardware([usb]))
    const stop = new AbortController()
    await client.call('firmware.install', { source: { path: file(dataDir) }, port: usb.path, same: false }, { signal: stop.signal, onProgress: (p) => p.step === 'write' && stop.abort() }).catch(() => undefined)
    await expect.poll(() => usb.board.booted).toBe(true)
    expect(usb.board.flash.subarray(0, image.length)).toEqual(image)
  })
  it('restarts a board into its bootloader on request', async () => {
    const usb = new UsbBoard()
    const { client } = start(hardware([usb]))
    expect(await client.call('firmware.toBootloader', { port: usb.path })).toMatchObject({ boardId: 1063 })
    expect(usb.state).toBe('bootloader')
  })
  it('asks only boards that are plugged in later who they are', async () => {
    const [there, later] = [new UsbBoard(), new UsbBoard({ boardId: 140 })]
    later.path = later.loaderPath = '/dev/cu.usbmodem5'
    later.state = 'unplugged'
    there.state = 'bootloader'
    const { client } = start(hardware([there, later]))
    const seen: unknown[] = []
    const stop = new AbortController()
    const done = client.call('firmware.watch', {}, { signal: stop.signal, onProgress: (p: BoardSeen | { gone: string } | { came: string }) => seen.push('info' in p ? [p.path, p.info.boardId] : p) }).catch(() => undefined)
    setTimeout(() => (later.state = 'bootloader'), 50)
    await expect.poll(() => seen, { timeout: 5000 }).toEqual([{ came: later.path }, [later.path, 140]])
    later.state = 'unplugged'
    await expect.poll(() => seen.at(-1), { timeout: 5000 }).toEqual({ gone: later.path })
    stop.abort()
    await done
  })
})
it('writes a .hex to a board in DFU mode', async () => {
  const written: Uint8Array[] = []
  let state = 2
  const device = new DfuDevice({
    out: (r, _v, d) => {
      if (r === 1 && d?.length) [state] = [5, written.push(d)]
      return Promise.resolve()
    },
    in: () => Promise.resolve(Uint8Array.of(0, 0, 0, 0, state, 0)),
  }, parseMemory('@Internal Flash  /0x08000000/04*016Kg'))
  const info: UsbInfo = { id: '0483:df11:1', vendorId: '0483', productId: 'df11', product: 'STM32  BOOTLOADER', serialNumber: '1', dfu: true }
  const { client, dataDir } = start(hardware([], { usb: () => Promise.resolve([info]), dfu: () => Promise.resolve({ device, close: () => Promise.resolve() }) }))
  expect((await client.call('firmware.boards', {})).dfu).toEqual([{ id: '0483:df11:1', name: 'STM32  BOOTLOADER' }])
  const path = put(join(dataDir, 'arducopter_with_bl.hex'), ':020000040800F2\n:0400000001020304F2\n:00000001FF\n')
  expect(await client.call('firmware.inspect', { path })).toEqual({ name: 'arducopter_with_bl.hex', size: 4, kind: 'dfu' })
  await client.call('firmware.installDfu', { source: { path }, device: info.id })
  expect(written).toContainEqual(Uint8Array.of(1, 2, 3, 4))
})

describe('the list', () => {
  const entry = { 'mav-type': 'Copter', 'mav-firmware-version-type': 'OFFICIAL', 'mav-firmware-version': '4.7.3', platform: 'CubeOrangePlus', url: 'https://firmware.ardupilot.org/a/arducopter.apj', format: 'apj', board_id: 1063, USBID: ['0x2dae/0x1058'], bootloader_str: ['CubeOrangePlus-BL'] }
  const answer = (url: string, init?: RequestInit) => {
    if (url.includes('cubepilot') || url.includes('CubePilot')) return new Response('', { status: 404 })
    const body = url.endsWith('.gz') ? gzipSync(JSON.stringify({ firmware: [entry, { ...entry, platform: 'Other', board_id: 9, 'mav-type': 'FIXED_WING' }] })) : apj(image)
    return new Response(init?.method === 'HEAD' ? null : body, { headers: { 'content-length': String(body.length), 'last-modified': 'Thu, 17 Dec 2026 10:18:33 GMT' } })
  }
  it('is fetched, narrowed to a board, and its file installed', async () => {
    const usb = new UsbBoard()
    const { client } = start(hardware([usb]), fakeFetch(answer).fetch)
    expect(await client.call('firmware.list', {})).toMatchObject({ versions: { OFFICIAL: { Copter: '4.7.3', FIXED_WING: '4.7.3' }, BETA: {}, DEV: {} }, old: false })
    const [board] = (await client.call('firmware.boards', {})).ports
    expect(board).toMatchObject({ path: usb.path, boardIds: [1063, 9], known: true })
    const c = await client.call('firmware.choose', { selection: { mavType: 'Copter' }, boardIds: [1063] })
    expect([c.total, c.options.platform]).toEqual([1, ['CubeOrangePlus']])
    expect((await client.call('firmware.install', { source: { url: c.firmware[0]!.url }, port: usb.path, same: false })).result).toBe('installed')
    await expect(client.call('firmware.install', { source: { url: 'https://elsewhere.org/x.apj' }, port: usb.path, same: false })).rejects.toThrow("isn't on the list")
  })
  it('stays from before when it cannot be fetched, and says what to do when there is none', async () => {
    let online = false
    const { client } = start(hardware([]), fakeFetch((u, i) => (online ? answer(u, i) : Promise.reject(new Error('offline')))).fetch)
    await expect(client.call('firmware.list', {})).rejects.toThrow('Check the internet connection')
    online = true
    expect((await client.call('firmware.list', {})).old).toBe(false)
  })
})

it('makes a key, signs with it, and never writes over one', async () => {
  const { client, dataDir } = start(hardware([]))
  const made = await client.call('secure.createKey', { path: join(dataDir, 'mine.pem') })
  expect(made.files.map((f) => f.slice(dataDir.length + 1))).toEqual(['mine.pem', 'mine_private_key.dat', 'mine_public_key.dat'])
  await expect(client.call('secure.createKey', { path: join(dataDir, 'mine') })).rejects.toThrow('is there already')
  expect(await client.call('secure.openKey', { path: made.files[1]! })).toEqual({ key: made.files[1], publicKey: made.publicKey })
  const signed = await client.call('secure.signFirmware', { key: made.key, file: file(dataDir, apj(arduImage(true))) })
  expect(signed.file).toBe(join(dataDir, 'arducopter-signed.apj'))
  const f = parseApj(readFileSync(signed.file, 'utf8'))
  expect(isSignedBy(f.image.subarray(0, arduImage(true).length), fromBase64(made.publicKey))).toBe(true)
  const changed = await client.call('firmware.setDefaults', { firmware: signed.file, params: put(join(dataDir, 'p.param'), 'RTL_ALT,3000\n') })
  expect(changed).toEqual({ file: join(dataDir, 'arducopter-signednew.apj'), unsigned: true })
  expect(readDefaults(readFileSync(changed.file, 'utf8'))).toBe('RTL_ALT,3000\n')
})

/** A serial device of the system's own with a simulated board behind it: serialport and its native part are the real ones. */
const PTY = `
import os, pty, select, sys, tty
m, s = pty.openpty()
tty.setraw(s)
print(os.ttyname(s), flush=True)
while True:
    for f in select.select([m, 0], [], [])[0]:
        d = os.read(f, 4096)
        if not d: sys.exit()
        os.write(1 if f == m else m, d)
`
const python = process.platform !== 'win32' && spawnSync('python3', ['--version']).status === 0
it.runIf(python)('works over a serial device of the system', async () => {
  const bridge = spawn('python3', ['-I', '-u', '-c', PTY], { stdio: ['pipe', 'pipe', 'inherit'] })
  onTestFinished(() => void bridge.kill())
  const path = await new Promise<string>((r) => bridge.stdout.once('data', (d: Buffer) => r(d.toString().trim())))
  const board = new FakeBoard((d) => bridge.stdin.write(d))
  bridge.stdout.on('data', (d: Buffer) => board.receive(d))
  const { computer } = await import('../src/firmware/ports.ts')
  const { client, dataDir } = start({ ...computer, serialPorts: () => Promise.resolve([{ path, description: 'pty', vendorId: '2dae', productId: '1058', serialNumber: undefined }]) })
  const big = noise(50_000)
  const r = await client.call('firmware.install', { source: { path: file(dataDir, apj(big)) }, port: path, same: false })
  expect(r.result).toBe('installed')
  expect(board.flash.subarray(0, big.length)).toEqual(big)
}, 20_000)
it("takes a CAN node's firmware out of a zip, and nothing from one that has two", async () => {
  const folder = tempDir(), bin = new Uint8Array([1, 2, 3])
  writeFileSync(join(folder, 'one.zip'), zipSync({ 'AP_Periph.bin': bin, 'readme.txt': bin }))
  writeFileSync(join(folder, 'two.zip'), zipSync({ 'a.bin': bin, 'b.bin': bin }))
  expect(await canImage(join(folder, 'one.zip'))).toEqual(bin)
  await expect(canImage(join(folder, 'two.zip'))).rejects.toThrow('more than one firmware')
})
it('keeps every firmware of the list in History, says which are gone, and can be canceled', async () => {
  const asked: string[] = []
  let hold = false
  const server = await localServer((req, res) => {
    asked.push(`${req.method} ${req.url}`)
    if (req.url!.startsWith('/gone')) return void res.writeHead(404).end()
    if (hold && req.method === 'GET') return // it never comes
    res.writeHead(200, { 'content-length': 4, 'last-modified': 'Thu, 17 Dec 2026 10:18:33 GMT' }).end(req.method === 'HEAD' ? undefined : 'fw!!')
  })
  const xml = `<options><Firmware><url /><url2560-2>${server}/a%2F..%2Fb/one.hex</url2560-2><urlfmuv3>${server}/Copter/two.apj?a=1&amp;b=2</urlfmuv3><urlfmuv5>${server}/Copter/two.apj?a=1&amp;b=2</urlfmuv5><name>Copter &amp; more</name></Firmware><Firmware><urlfmuv3>${server}/gone.apj</urlfmuv3></Firmware></options>`
  const lists: string[] = []
  const { client, dataDir } = start(hardware([]), ((input, init) => {
    const url = String(input)
    if (url.startsWith(server)) return fetch(url, init)
    lists.push(url)
    return Promise.resolve(url.includes('github') ? new Response('', { status: 404 }) : new Response(xml))
  }) as typeof fetch)
  const told: number[] = []
  const r = await client.call('firmware.history', {}, { onProgress: (p) => told.push(p.percent) })
  expect(lists).toHaveLength(2)
  expect(r).toEqual({ folder: join(dataDir, 'History'), files: 2, failed: [`${server}/gone.apj`] })
  expect(readFileSync(join(r.folder, 'a_.._b', 'one.hex'), 'utf8')).toBe('fw!!')
  expect(readFileSync(join(r.folder, 'Copter', 'two.apj'), 'utf8')).toBe('fw!!')
  const kept = readFileSync(join(r.folder, 'firmware2.xml'), 'utf8')
  expect(kept).toContain('<urlfmuv3>Copter/two.apj</urlfmuv3><urlfmuv5>Copter/two.apj</urlfmuv5><name>Copter &amp; more</name>')
  expect(told[0]).toBe(-1)
  // once more: only what is missing is fetched
  asked.length = 0
  await client.call('firmware.history', {})
  expect(asked.filter((a) => a.startsWith('GET'))).toEqual(['GET /gone.apj'])

  rmSync(r.folder, { recursive: true })
  hold = true
  const stop = new AbortController()
  const p = client.call('firmware.history', {}, { signal: stop.signal })
  setTimeout(() => stop.abort(), 200)
  await expect(p).rejects.toThrow()
  expect(existsSync(join(r.folder, 'firmware2.xml'))).toBe(false)
})
