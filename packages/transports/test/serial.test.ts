import { SerialPort, SerialPortMock } from 'serialport'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { createTransport, listSerialPorts, SerialTransport, type SerialOptions } from '../src/index.ts'
import type { PortSources } from '../src/ports.ts'
import { bytes, until, watch } from './util.ts'

const PATH = '/dev/cu.usbmodem1'
const { binding } = SerialPortMock
/** the state of the lines after each change, and "close" */
let lines: string[]
let port: SerialPortMock
const create: SerialOptions['create'] = (o) => {
  port = new SerialPortMock(o)
  port.on('open', () => {
    const b = port.port!
    const set = b.set.bind(b)
    const close = b.close.bind(b)
    b.set = (f: { dtr?: boolean; rts?: boolean }) => {
      lines.push(`DTR${f.dtr ? 1 : 0} RTS${f.rts ? 1 : 0}`)
      return set(f)
    }
    b.close = () => {
      lines.push('close')
      return close()
    }
  })
  return port
}
const make = (path = PATH) => new SerialTransport(path, 57600, { settle: 0, create })
beforeEach(() => {
  binding.reset()
  binding.createPort(PATH, { record: true })
  lines = []
})

it('carries bytes both ways at its speed', async () => {
  const t = make()
  const w = watch(t)
  await t.open()
  expect(port.baudRate).toBe(57600)
  expect([t.baud, t.id, t.label]).toEqual([57600, `serial:${PATH}`, PATH])
  await t.write(bytes('hello'))
  await until(() => port.port!.recording.toString() === 'hello')
  port.port!.emitData('there')
  await until(() => w.data() === 'there')
  await t.close()
  expect(w.states).toEqual(['opening', 'open', 'closed'])
  expect(t.stats).toEqual({ bytesIn: 5, bytesOut: 5 })
})
it('never has RTS on without DTR, which resets an ESP32', async () => {
  const t = make()
  await t.open()
  await t.close()
  expect(lines).toEqual(['DTR1 RTS0', 'DTR1 RTS1', 'DTR1 RTS0', 'DTR0 RTS0', 'close'])
})
it('resets the board when asked to', async () => {
  const t = make()
  await t.open()
  lines = []
  await t.toggleDTR()
  expect(lines).toEqual(['DTR0 RTS1', 'DTR0 RTS0', 'DTR1 RTS0', 'DTR1 RTS1'])
  await t.close()
})
it('lets a starting board settle for a second', async () => {
  const t = new SerialTransport(PATH, 57600, { create })
  const started = performance.now()
  await t.open()
  expect(performance.now() - started).toBeGreaterThan(990)
  await t.close()
})
it('reports an unplugged port as a state', async () => {
  const t = make()
  const w = watch(t)
  await t.open()
  port._disconnected(new Error('Error: Device not configured, cannot read'))
  await until(() => w.states.length === 3)
  expect(w.states[2]).toEqual({ error: `${PATH} was unplugged, or stopped working.` })
  await expect(t.write(bytes('x'))).rejects.toThrow('is not open')
  await t.close()
  expect(w.states).toHaveLength(3)
  await t.open()
  expect(w.states.at(-1)).toBe('open')
  await t.close()
})
it('reports one unplugged while it settles', async () => {
  const t = new SerialTransport(PATH, 57600, { create })
  const opening = t.open()
  const failed = expect(opening).rejects.toThrow('was unplugged')
  await until(() => lines.length === 2)
  port._disconnected(new Error('gone'))
  await failed
  expect(t.state).toEqual({ error: expect.stringContaining('was unplugged') })
})
it('notices that the device file has gone when the driver says nothing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tgcs-'))
  const path = join(dir, 'ttyACM0')
  await writeFile(path, '')
  binding.createPort(path)
  const t = make(path)
  await t.open()
  await rm(dir, { recursive: true })
  await until(() => t.state !== 'open')
  expect(t.state).toEqual({ error: `${path} was unplugged, or stopped working.` })
})
it('loses what a stuck port does not take, and stays open', async () => {
  const t = make()
  const w = watch(t)
  await t.open()
  const b = port.port!
  const write = b.write.bind(b)
  let free!: () => void
  const stuck = new Promise<void>((r) => (free = r))
  b.write = (d: Buffer) => stuck.then(() => write(d))
  await t.write(bytes('1'))
  await new Promise((r) => setTimeout(r, 520))
  await t.write(bytes('2'))
  free()
  await until(() => b.recording.toString() === '1')
  await t.write(bytes('3'))
  await until(() => b.recording.toString() === '13')
  expect(w.states).toEqual(['opening', 'open'])
  await t.close()
})
it('says why a port can\'t be opened', async () => {
  await expect(make('/dev/cu.none').open()).rejects.toThrow('There is no port /dev/cu.none. Check that the device is plugged in.')
  const t = make()
  await t.open()
  await expect(make().open()).rejects.toThrow(`${PATH} is in use by another program.`)
  await t.close()
  for (const [system, plain] of [
    ['Error: Error Resource temporarily unavailable Cannot lock port', 'in use by another program'],
    ['Opening COM3: Access denied', 'in use by another program'],
    ['Error: Permission denied, cannot open /dev/ttyACM0', 'dialout group'],
    ['Error: Inappropriate ioctl for device', `Couldn't open ${PATH}: Inappropriate ioctl for device`],
  ] as const) {
    const bad = new SerialTransport(PATH, 1, {
      create: (o) => {
        const p = new SerialPortMock(o)
        p.open = (cb) => cb!(new Error(system))
        return p
      },
    })
    await expect(bad.open()).rejects.toThrow(plain)
  }
})

const sources = (platform: NodeJS.Platform, dirs: Record<string, string[]>, found: Partial<Awaited<ReturnType<PortSources['list']>>[number]>[]): PortSources => ({
  platform, list: () => Promise.resolve(found as never), dir: (p) => Promise.resolve(dirs[p] ?? []),
  real: (p) => Promise.resolve(p.includes('Pixhawk') ? '/dev/ttyACM0' : p),
})
it('lists the cu.* ports of a Mac, each once', async () => {
  const list = await listSerialPorts(sources('darwin', { '/dev': ['cu.Bluetooth-Incoming-Port', 'cu.usbmodem1', 'tty.usbmodem1', 'ttys001'] }, [
    { path: '/dev/tty.Bluetooth-Incoming-Port' }, { path: '/dev/tty.usbmodem1', manufacturer: 'Titan Dynamics', vendorId: '0483', productId: '5740', serialNumber: 'A1' },
  ]))
  expect(list).toEqual([
    { path: '/dev/cu.Bluetooth-Incoming-Port', description: '' },
    { path: '/dev/cu.usbmodem1', description: 'Titan Dynamics', vendorId: '0483', productId: '5740', serialNumber: 'A1' },
  ])
})
it('lists Linux ports in TP\'s order', async () => {
  const list = await listSerialPorts(sources('linux', {
    '/dev': ['rfcomm0', 'ttyUSB0', 'ttyACM0', 'ttyS0', 'usbmon0', 'usb', 'null'], '/dev/serial/by-id': ['usb-ArduPilot_Pixhawk1-if00'],
  }, [{ path: '/dev/ttyS0' }, { path: '/dev/ttyACM0', manufacturer: 'ArduPilot', vendorId: '1209' }]))
  expect(list.map((p) => [p.path, p.description])).toEqual([
    ['/dev/serial/by-id/usb-ArduPilot_Pixhawk1-if00', 'ArduPilot'], ['/dev/ttyACM0', 'ArduPilot'], ['/dev/ttyUSB0', ''], ['/dev/rfcomm0', ''], ['/dev/ttyS0', ''],
  ])
})
it('lists Windows ports by their device\'s name', async () => {
  const list = await listSerialPorts(sources('win32', {}, [
    { path: 'COM5', friendlyName: 'CubeOrange (COM5)', manufacturer: 'CubePilot' } as never, { path: 'COM10c', manufacturer: 'Microsoft' },
  ]))
  expect(list.map((p) => [p.path, p.description])).toEqual([['COM5', 'CubeOrange (COM5)'], ['COM10', 'Microsoft']])
})
it('lists what else there is when the system\'s list fails, as it can with a bad Bluetooth driver', async () => {
  const from = { ...sources('darwin', { '/dev': ['cu.usbmodem1'] }, []), list: () => Promise.reject(new Error('a driver failed')) }
  expect((await listSerialPorts(from)).map((p) => p.path)).toEqual(['/dev/cu.usbmodem1'])
})
it('goes on without the system\'s list when a driver holds it up', async () => {
  const list = vi.spyOn(SerialPort, 'list').mockReturnValue(new Promise(() => undefined))
  try {
    const started = Date.now()
    expect(Array.isArray(await listSerialPorts())).toBe(true)
    expect(Date.now() - started).toBeLessThan(4000)
    await listSerialPorts()
    expect(list).toHaveBeenCalledOnce()
  } finally {
    list.mockRestore()
  }
})
it('reads this computer\'s ports', async () => {
  const list = await listSerialPorts()
  expect(Array.isArray(list)).toBe(true)
  if (process.platform === 'darwin') expect(list.every((p) => p.path.startsWith('/dev/cu.'))).toBe(true)
})

it('makes each kind from its spec', () => {
  expect([
    createTransport({ kind: 'serial', path: 'COM7', baud: 115200 }), createTransport({ kind: 'tcp', host: 'h', port: 5760 }),
    createTransport({ kind: 'udp', port: 14550 }), createTransport({ kind: 'udpcl', host: 'h', port: 14550 }),
    createTransport({ kind: 'ws', url: 'ws://h/x' }),
  ].map((t) => [t.kind, t.id])).toEqual([
    ['serial', 'serial:COM7'], ['tcp', 'tcp:h:5760'], ['udp', 'udp:14550'], ['udpcl', 'udpcl:h:14550'], ['ws', 'ws:ws://h/x'],
  ])
})
it('changes its speed while it is open', async () => {
  const t = make()
  await t.open()
  await t.setBaud(115200)
  expect([t.baud, port.baudRate]).toEqual([115200, 115200])
  await t.close()
})
