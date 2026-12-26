/** Putting firmware on a board. TP Utilities/Firmware.cs UploadPX4, AttemptRebootToBootloader; ConfigFirmwareManifest.cs. */
import type { BoardSeen, FirmwareFile, FoundBoards, InstallProgress, UsbBoard } from '@tgcs/core/api/services-firmware.ts'
import type { SerialPortInfo } from '@tgcs/core/api/link.ts'
import { parseApj, type Apj } from '@tgcs/core/firmware/apj.ts'
import { Bootloader, unsuitable, type BoardInfo } from '@tgcs/core/firmware/bootloader.ts'
import { parseDfu } from '@tgcs/core/firmware/dfu.ts'
import { parseIntelHex, type Segment } from '@tgcs/core/firmware/hex.ts'
import { boardIds, platformOf, type FirmwareInfo } from '@tgcs/core/firmware/manifest.ts'
import { defaultLinkConfig, doCommand, Link } from '@tgcs/core/link/index.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/index.ts'
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { openPort, type Hardware, type OpenPort } from './ports.ts'

const POLL = 250
/** TP gives a board half a minute to come back */
const LOOK = 30_000

/** TP USBAutoConnect.IsArduPilotUSBDevice, and the vendors of PX4's own boards */
const VENDORS = ['1209', '2DAE', '3162', '26AC', '27AC', '1FC9', '2341', '0483']

export function readSegments(path: string, data: Uint8Array): Segment[] {
  switch (extname(path).toLowerCase()) {
    case '.hex': return parseIntelHex(Buffer.from(data).toString('latin1'))
    case '.dfu': return parseDfu(data).segments
    // TP's "Flashing image to 0x08000000": where every STM32's flash starts
    case '.bin':
      if (data.length === 0) throw new Error('The file is empty.')
      return [{ address: 0x08000000, data }]
    default: throw new Error('This kind of file goes on through the bootloader, not DFU.')
  }
}
export async function inspect(path: string): Promise<FirmwareFile> {
  const data = await readFile(path)
  const name = basename(path)
  if (['.hex', '.dfu', '.bin'].includes(extname(path).toLowerCase())) {
    const size = readSegments(path, data).reduce((n, s) => n + s.data.length, 0)
    return { name, size, kind: 'dfu' }
  }
  const f = parseApj(data.toString())
  return { name, size: f.image.length + f.external.length, kind: 'bootloader', boardId: f.boardId, summary: f.summary, version: [f.version, f.gitIdentity].filter(Boolean).join(' '), signed: f.signed }
}

export class Installer {
  readonly #hw: Hardware
  readonly #look: number
  constructor(hw: Hardware, look = LOOK) {
    this.#hw = hw
    this.#look = look
  }

  async boards(list: readonly FirmwareInfo[]): Promise<FoundBoards> {
    const [ports, usb] = await Promise.all([this.#hw.serialPorts(), this.#hw.usb()])
    const same = (a: string | undefined, b: string) => (a ?? '').toLowerCase() === b.toLowerCase()
    return {
      ports: ports.filter((p) => p.vendorId && p.productId).map((p): UsbBoard => {
        const on = usb.filter((u) => same(p.vendorId, u.vendorId) && same(p.productId, u.productId))
        const product = (on.find((u) => p.serialNumber && same(p.serialNumber, u.serialNumber)) ?? (on.length === 1 ? on[0] : undefined))?.product
        return {
          path: p.path, name: product || p.description || p.path, vendorId: p.vendorId!, productId: p.productId!, known: VENDORS.includes(p.vendorId!.toUpperCase()),
          boardIds: boardIds(list, { vendorId: p.vendorId, productId: p.productId, product }), platform: platformOf(list, product),
        }
      }),
      dfu: usb.filter((u) => u.dfu).map((u) => ({ id: u.id, name: u.product || 'DFU device' })),
    }
  }

  async #identify(path: string): Promise<{ port: OpenPort; loader: Bootloader } | undefined> {
    let port: OpenPort | undefined
    try {
      port = await openPort(this.#hw, path)
      const loader = new Bootloader(port)
      await loader.identify()
      return { port, loader }
    } catch {
      // not a bootloader, or one that is still starting
      await port?.close().catch(() => undefined)
      return undefined
    }
  }

  /**
   * Boards that are plugged in from now on are asked once who they are. One that was there before is left alone: its
   * firmware may be running, and the port in use.
   */
  async watch(signal: AbortSignal, busy: () => boolean, seen: (b: BoardSeen | { gone: string } | { came: string }) => void): Promise<void> {
    let known = new Set((await this.#hw.serialPorts()).map((p) => p.path))
    while (!signal.aborted) {
      await delay(1000, undefined, { signal }).catch(() => undefined)
      if (signal.aborted) return
      if (busy()) {
        known = new Set((await this.#hw.serialPorts()).map((p) => p.path))
        continue
      }
      const now = await this.#hw.serialPorts()
      for (const path of known) if (!now.some((p) => p.path === path)) seen({ gone: path })
      for (const p of now) {
        if (known.has(p.path) || !p.vendorId || signal.aborted) continue
        seen({ came: p.path })
        // a bootloader that isn't spoken to starts the firmware after a few seconds
        const found = await this.#identify(p.path)
        if (!found) continue
        await found.port.close()
        seen({ path: p.path, name: found.loader.board.chip || p.description, info: found.loader.board })
      }
      known = new Set(now.map((p) => p.path))
    }
  }

  /** Asks the firmware on a port to restart into the bootloader. Throws when the vehicle says no. */
  async #restart(path: string, signal: AbortSignal): Promise<boolean> {
    const link = new Link({ id: 'firmware', label: path, kind: 'serial', transport: this.#hw.serial(path), config: { ...defaultLinkConfig(), connectTimeout: 5 } })
    try {
      const v = await link.connect(signal).catch(() => undefined)
      signal.throwIfAborted()
      if (!v) return false
      // 3: stay in the bootloader
      const r = await doCommand(link, v, MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, [3])
      if (r.outcome !== 'sent' && r.outcome !== 'accepted') throw new Error(`The vehicle wouldn't restart: ${r.text}`)
      return true
    } finally {
      await link.close()
    }
  }

  /** The chosen port, or one that has come since: a board has another port as a bootloader on some systems. */
  async #find(
    chosen: string | undefined, before: readonly SerialPortInfo[], signal: AbortSignal, fits: (b: BoardInfo) => string | undefined, tick: (left: number) => void,
  ): Promise<{ port: OpenPort; loader: Bootloader; path: string }> {
    const end = Date.now() + this.#look
    let wrong: string | undefined
    while (Date.now() < end) {
      tick(Math.ceil((end - Date.now()) / 1000))
      const now = await this.#hw.serialPorts()
      const candidates = chosen ? now.filter((p) => p.path === chosen || (p.vendorId && !before.some((b) => b.path === p.path))) : now.filter((p) => p.vendorId)
      for (const p of candidates) {
        signal.throwIfAborted()
        const found = await this.#identify(p.path)
        if (!found) continue
        wrong = fits(found.loader.board)
        if (!wrong) return { ...found, path: p.path }
        await found.port.close()
        if (chosen) throw new Error(wrong)
      }
      await delay(POLL, undefined, { signal })
    }
    throw new Error(wrong ?? (chosen
      ? `No bootloader answered on ${chosen}. Unplug the board, plug it back in, and try again.`
      : 'No board answered. Plug the board in with a USB cable that carries data, and try again.'))
  }

  async toBootloader(path: string, signal: AbortSignal, progress: (text: string) => void): Promise<BoardInfo | null> {
    const there = await this.#identify(path)
    if (there) {
      await there.port.close()
      return there.loader.board
    }
    const before = await this.#hw.serialPorts()
    progress('Waiting for the board')
    if (!(await this.#restart(path, signal))) throw new Error('Failed to connect and send the reboot command')
    const found = await this.#find(path, before, signal, () => undefined, () => progress('The board is restarting')).catch(() => {
      signal.throwIfAborted()
      return null
    })
    await found?.port.close()
    return found?.loader.board ?? null
  }

  async install(fw: Apj, chosen: string | undefined, same: boolean, signal: AbortSignal, progress: (p: InstallProgress) => void): Promise<{ result: 'installed' | 'same'; board: BoardInfo }> {
    const fits = (b: BoardInfo) => unsuitable(b, fw)
    const before = await this.#hw.serialPorts()
    let found: { port: OpenPort; loader: Bootloader } | undefined
    if (chosen) {
      if (!before.some((p) => p.path === chosen)) throw new Error(`Board on ${chosen} disconnected. Reconnect it and retry.`)
      progress({ step: 'restart', percent: -1, text: `Restarting the board on ${chosen}` })
      found = await this.#identify(chosen)
      if (found && fits(found.loader.board)) {
        await found.port.close()
        throw new Error(fits(found.loader.board))
      }
      signal.throwIfAborted()
      if (!found) await this.#restart(chosen, signal)
    }
    const looking = chosen ? 'Waiting for its bootloader. If nothing happens, unplug the board and plug it back in.' : 'Plug the board in now.'
    found ??= await this.#find(chosen, before, signal, fits, (left) => progress({ step: 'look', percent: -1, text: `${looking} ${left} s` }))
    const { port, loader } = found
    try {
      const { board } = loader
      progress({ step: 'look', percent: -1, text: 'Comparing it with what is on the board', board })
      if (!same && (await loader.hasSame(fw))) {
        await loader.reboot()
        return { result: 'same', board }
      }
      // the last moment to stop: from here on the board has no firmware until it is done
      signal.throwIfAborted()
      let last = ''
      await loader.upload(fw, (p) => {
        const what = p.external ? ' (external flash)' : ''
        const text = p.step === 'erase' ? `Erasing${what}` : p.step === 'write' ? `Writing${what}` : `Verifying${what}`
        const key = `${text}${Math.floor(p.percent)}`
        if (key !== last) progress({ step: p.step, percent: p.percent, text, board })
        last = key
      })
      return { result: 'installed', board }
    } finally {
      await port.close().catch(() => undefined)
    }
  }

  async installDfu(segments: Segment[], id: string, signal: AbortSignal, progress: (p: InstallProgress) => void): Promise<void> {
    const { device, close } = await this.#hw.dfu(id)
    try {
      signal.throwIfAborted()
      let last = ''
      await device.flash(segments, (p) => {
        const text = p.step === 'erase' ? 'Erasing' : 'Writing'
        const key = `${text}${Math.floor(p.percent)}`
        if (key !== last) progress({ ...p, text })
        last = key
      })
    } finally {
      await close()
    }
  }
}
