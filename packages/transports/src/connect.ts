/** Connections that make themselves, and what there is to connect to. Utilities/USBAutoConnect.cs, AutoConnect.cs, MainV2.cs */
import { createSocket, type Socket } from 'node:dgram'
import type { connectMethods } from '@tpn/core/api/connect.ts'
import type { SerialPortInfo, TransportSpec } from '@tpn/core/api/link.ts'
import type { FeatureFactory, HostContext } from '@tpn/core/host/feature.ts'
import { findFlightController, type AutoEntry } from '@tpn/core/link/auto-list.ts'
import { FrameParser } from '@tpn/core/mavlink/frame.ts'
import { MAV_CMD } from '@tpn/core/mavlink/generated/enums.ts'
import { messageByName } from '@tpn/core/mavlink/payload.ts'
import { hears } from './listen.ts'
import { createTransport } from './index.ts'
import { radios } from './radio.ts'
import { scanSerialPorts } from './scan.ts'
import { serialGate } from './serial-gate.ts'
import { close, lentPorts } from './udp.ts'
import { Discovery } from './zeroconf.ts'

export interface ConnectFeatureOptions {
  /** Nothing is listened for, opened or asked by itself: the end-to-end tests, beside real aircraft. */
  quiet?: boolean
  /** ... but for what announces itself on the network: the test of that */
  discover?: boolean
  /** ms between looks at the serial ports */
  every?: number
  /** USBAutoConnect.EnumerationDelayMs: a board's bootloader shows first, and then the board */
  settle?: number
  /** AfterRebootDelayMs, when one was rebooted from here in the last half minute */
  afterReboot?: number
}
const REBOOT_WINDOW = 30_000

/** A vehicle told to restart: COMMAND_LONG with MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN, its command after seven floats. */
function isReboot(b: Uint8Array): boolean {
  const v2 = b[0] === 0xfd
  const id = v2 ? b[7]! | (b[8]! << 8) | (b[9]! << 16) : b[5]!
  const at = (v2 ? 10 : 6) + 28
  return id === messageByName('COMMAND_LONG')?.id && (b[at]! | (b[at + 1]! << 8)) === MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN
}

export const connectFeature = (o: ConnectFeatureOptions = {}): FeatureFactory<typeof connectMethods> => (ctx) => {
  const busy = () => ctx.links().some((l) => l.isOpen && !l.playback)
  const usb = new UsbWatch(ctx, busy, o)
  const list = new AutoList(ctx, busy, () => !usb.blocked && !serialGate.closed)
  let discovery: Discovery | undefined
  const offs = [radios.onWrite((e) => ctx.emit('radioWrite', e)), radios.onClose((e) => ctx.emit('radioClose', e))]
  ctx.onLink((link) => link.onSent((b) => {
    if (isReboot(b)) usb.rebooted = Date.now()
  }))
  return {
    handlers: {
      'connect.configure': (c) => {
        if (c.blocked !== undefined) usb.blocked = c.blocked
        if (!o.quiet) {
          if (c.usb !== undefined) usb.enable(c.usb)
          if (c.list) list.start(c.list)
        }
        if (c.discover === true && (!o.quiet || o.discover)) discovery ??= new Discovery((s) => ctx.emit('networkFound', s))
        if (c.discover === false) {
          discovery?.stop()
          discovery = undefined
        }
      },
      'connect.scan': async (_p, { signal, progress }) => {
        serialGate.check()
        progress({ percent: -1, text: 'Waiting for ports' })
        const inUse = new Set(ctx.links().filter((l) => l.isOpen).map((l) => l.transport?.id))
        const ports = (await ctx.platform.listSerialPorts()).filter((p) => !inUse.has(`serial:${p.path}`))
        const found = ports.length ? await scanSerialPorts(ports, signal, progress) : undefined
        if (!found) throw new Error('Timeout waiting for autoscan/no mavlink device connected')
        return found
      },
      'connect.network': () => [...(discovery?.found.values() ?? [])],
      'radio.open': ({ id }) => radios.open(id),
      'radio.data': ({ id, data }) => radios.data(id, data),
      'radio.closed': ({ id, error }) => radios.closed(id, error),
    },
    async stop() {
      offs.forEach((off) => off())
      usb.enable(false)
      discovery?.stop()
      await list.stop()
    },
  }
}

/** Flight controllers, as they are plugged in. USBAutoConnect.cs */
class UsbWatch {
  blocked = false
  rebooted = -Infinity
  readonly #ctx: HostContext
  readonly #busy: () => boolean
  readonly #every: number
  readonly #settle: number
  readonly #after: number
  #known: Set<string> | undefined
  #timer: NodeJS.Timeout | undefined
  #on = false
  #waiting = false

  constructor(ctx: HostContext, busy: () => boolean, o: ConnectFeatureOptions) {
    this.#ctx = ctx
    this.#busy = busy
    this.#every = o.every ?? 2000
    this.#settle = o.settle ?? 6000
    this.#after = o.afterReboot ?? 2000
  }
  enable(on: boolean): void {
    if (on === this.#on) return
    this.#on = on
    clearTimeout(this.#timer)
    this.#known = undefined
    if (on) void this.#look()
  }
  #idle(): boolean {
    return this.#on && !this.blocked && !serialGate.closed && !this.#busy()
  }
  async #look(): Promise<void> {
    const ports = await this.#ctx.platform.listSerialPorts().catch((): SerialPortInfo[] => [])
    if (!this.#on) return
    const known = this.#known
    this.#known = new Set(ports.map((p) => p.path))
    if (!known) {
      // one that was there already is connected to at once
      const there = findFlightController(ports)
      if (there && this.#idle()) this.#found(there)
    } else {
      const arrived = findFlightController(ports.filter((p) => !known.has(p.path)))
      if (arrived && this.#idle() && !this.#waiting) void this.#arrived(arrived)
    }
    this.#timer = setTimeout(() => void this.#look(), this.#every)
  }
  async #arrived({ path, description }: SerialPortInfo): Promise<void> {
    this.#waiting = true
    this.#ctx.emit('usbWaiting', { path, description })
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    await wait(this.#settle)
    if (Date.now() - this.rebooted < REBOOT_WINDOW) await wait(this.#after)
    const board = this.#idle() ? findFlightController(await this.#ctx.platform.listSerialPorts().catch((): SerialPortInfo[] => [])) : undefined
    this.#waiting = false
    if (board && this.#idle()) this.#found(board)
  }
  #found({ path, description }: SerialPortInfo): void {
    // TP connects at the speed kept for that port; the window knows it
    this.#ctx.emit('connectFound', { transport: { kind: 'serial', path, baud: 115200 }, label: path, description, by: 'usb' })
  }
}

/** The MAVLink entries of TP's AutoConnect list. Each connects once; while another link is open it goes on waiting. */
class AutoList {
  readonly #ctx: HostContext
  readonly #busy: () => boolean
  /** false while firmware is installed: a serial port is neither looked at nor offered */
  readonly #serial: () => boolean
  #run: AbortController | undefined

  constructor(ctx: HostContext, busy: () => boolean, serial: () => boolean) {
    this.#ctx = ctx
    this.#busy = busy
    this.#serial = serial
  }
  start(list: readonly AutoEntry[]): void {
    void this.stop().then(() => {
      const { signal } = (this.#run = new AbortController())
      for (const e of list) if (e.Enabled && e.Format === 'MAVLink') this.#entry(e, signal)
    })
  }
  async stop(): Promise<void> {
    this.#run?.abort()
    this.#run = undefined
    await Promise.all([...lentPorts.values()].map((let_go) => let_go()))
  }
  #found(transport: TransportSpec, label: string, e: AutoEntry): void {
    this.#ctx.emit('connectFound', { transport, label, description: e.Label, by: 'list' })
  }
  #entry(e: AutoEntry, signal: AbortSignal): void {
    const heartbeat = (t: TransportSpec, ms: number) => hears(createTransport(t), ms, (f) => f.name === 'HEARTBEAT', signal)
    if (e.Protocol === 'Udp' && e.Direction === 'Inbound') return this.#udp(e)
    if (e.Protocol === 'Udp' || (e.Protocol === 'Tcp' && e.Direction === 'Outbound')) {
      const spec: TransportSpec = { kind: e.Protocol === 'Udp' ? 'udpcl' : 'tcp', host: e.ConfigString, port: e.Port }
      // TP says a first byte to an outbound UDP address, so that the other end learns ours: a link there begins with our heartbeat
      const ask = e.Protocol === 'Udp' ? Promise.resolve(true) : heartbeat(spec, 5000)
      void ask.then((yes) => yes && !signal.aborted && !this.#busy() && this.#found(spec, `${e.Protocol === 'Udp' ? 'UDPCl' : 'TCP'} ${e.ConfigString}:${e.Port}`, e))
    } else if (e.Protocol === 'Tcp') this.#found({ kind: 'tcplisten', port: e.Port }, `TCP listening on ${e.Port}`, e)
    else void (async () => {
      while (!this.#serial() && !signal.aborted) await new Promise((r) => setTimeout(r, 500))
      if (signal.aborted) return
      await Promise.all((await this.#ctx.platform.listSerialPorts()).map(async ({ path }) => {
        const spec: TransportSpec = { kind: 'serial', path, baud: e.Port }
        if (await heartbeat(spec, 1200) && !signal.aborted && !this.#busy() && this.#serial()) this.#found(spec, path, e)
      }))
    })().catch(console.error)
  }
  #udp(e: AutoEntry): void {
    const s: Socket = createSocket('udp4')
    const parser = new FrameParser()
    let open = true
    const let_go = async () => {
      if (!open) return
      open = false
      lentPorts.delete(e.Port)
      await close(s)
    }
    s.on('error', (err) => {
      // another program has it; a link that is opened on it says so
      console.warn(`${e.Label}: ${err.message}`)
      void let_go()
    })
    s.on('message', (d) => {
      if (!open || !parser.push(d).length || this.#busy()) return
      void let_go().then(() => this.#found({ kind: 'udp', port: e.Port }, `UDP ${e.Port}`, e))
    })
    lentPorts.set(e.Port, let_go)
    s.bind(e.Port)
  }
}
