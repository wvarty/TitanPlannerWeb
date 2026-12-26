/** The DroneCAN page's side that has the links, ports and files. TP GCSViews/ConfigurationView/ConfigDroneCAN.cs. */
import { createSocket, type Socket } from 'node:dgram'
import { createWriteStream, existsSync, type WriteStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server, type Socket as TcpSocket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { flashing } from '@tgcs/core/host/flashing.ts'
import type { CanMessage, CanState, CanWay, dronecanMethods } from '@tgcs/core/api/dronecan.ts'
import type { TransportSpec } from '@tgcs/core/api/link.ts'
import {
  CAN_STATS, crc16, DroneCan, frameLine, getParams, listFiles, LOG_MESSAGE, MavlinkBus, MOVING_BASELINE, NODE_STATUS, readFile as readNodeFile, RTCM_STREAM, setParam, SlcanBus, TARGETTED, textOf,
  TRANSFER_STATS, typeOf, updateFirmware, writeFile as writeNodeFile, type CanBus, type CanFrame, type DsdlStruct, type LogMessage, type Received, type Targetted,
} from '@tgcs/core/dronecan/index.ts'
import type { FeatureFactory, HostContext } from '@tgcs/core/host/feature.ts'
import { LinkError, writeParam } from '@tgcs/core/link/index.ts'
import { ubx } from '@tgcs/core/rtcm/ubx.ts'
import { Emitter } from '@tgcs/core/util/event.ts'
import { createTransport } from '@tgcs/transports/index.ts'

const MULTICAST = 57732
const MAGIC = 0x2934
/** AP_HAL's CAN over multicast. https://github.com/dronecan/pydronecan/blob/master/dronecan/driver/mcast.py */
export class MulticastBus implements CanBus {
  readonly #socket: Socket
  readonly #group: string
  readonly #frame = new Emitter<CanFrame>()
  readonly onFrame = this.#frame.event
  constructor(bus: number, failed: (e: Error) => void) {
    this.#group = `239.65.82.${bus - 1}`
    this.#socket = createSocket({ type: 'udp4', reuseAddr: true })
    this.#socket.on('error', failed)
    this.#socket.on('message', (b) => {
      if (b.length < 11 || b.readUInt16LE(0) !== MAGIC || crc16(b.subarray(4)) !== b.readUInt16LE(2)) return
      const id = b.readUInt32LE(6)
      if (id & 0x80000000) this.#frame.emit({ id: id & 0x1fffffff, fd: (b.readUInt16LE(4) & 1) !== 0, data: Uint8Array.from(b.subarray(10)) })
    })
  }
  open(adapter: string): Promise<void> {
    return new Promise((ok, no) => {
      this.#socket.once('error', no)
      this.#socket.bind(MULTICAST, () => {
        this.#socket.off('error', no)
        try {
          this.#socket.addMembership(this.#group, adapter)
          this.#socket.setMulticastInterface(adapter)
          ok()
        } catch (e) {
          no(e as Error)
        }
      })
    })
  }
  send({ id, data, fd }: CanFrame): void {
    const b = Buffer.alloc(10 + data.length)
    b.writeUInt16LE(MAGIC, 0)
    b.writeUInt16LE(fd ? 1 : 0, 4)
    b.writeUInt32LE((id | 0x80000000) >>> 0, 6)
    b.set(data, 10)
    b.writeUInt16LE(crc16(b.subarray(4)), 2)
    this.#socket.send(b, MULTICAST, this.#group, () => undefined) // a lost frame is asked for again
  }
  close(): void {
    this.#socket.close()
  }
}
/** "serial:/dev/ttyACM0" and its like as what opens it again */
export function specOf(id: string, baud: number | undefined): TransportSpec | undefined {
  const [, kind, rest] = /^(\w+):(.*)$/.exec(id) ?? []
  const at = /^(.*):(\d+)$/.exec(rest ?? '')
  if (kind === 'serial') return { kind, path: rest!, baud: baud ?? 115200 }
  if (kind === 'udp') return { kind, port: Number(rest) }
  if ((kind === 'tcp' || kind === 'udpcl') && at) return { kind, host: at[1]!, port: Number(at[2]) }
  if (kind === 'ws') return { kind, url: rest! }
  return undefined
}

interface Open { can: DroneCan; close(exit: boolean): Promise<void> | void; filter?: (ids: number[]) => void }
interface Gps { node: number | null; port: number; server: Server; client: TcpSocket | undefined; stop(): void }
const numbers = (d: DsdlStruct): Record<string, number> => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Number(v)]))
/** for a page: no bytes or 64 bit numbers, which it would have to know the kind of */
const plain = (v: unknown): unknown => v instanceof Uint8Array ? (v.length > 0 && v.every((b) => b >= 32 && b < 127) ? textOf(v) : [...v]) : typeof v === 'bigint' ? Number(v)
  : Array.isArray(v) ? v.map(plain) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v

class Can {
  readonly #ctx: HostContext
  #state: CanState['state'] = 'closed'
  #text = ''
  #open: Open | undefined
  #opening: AbortController | undefined
  #filter: number[] | null = null
  #stats = new Map<number, { can: Record<number, Record<string, number>>; transfers: Record<string, number> | null }>()
  #gps: Gps | undefined
  #log: WriteStream | undefined
  #logFile = ''
  #timer: NodeJS.Timeout | undefined
  readonly #inspectors = new Set<(m: Received) => void>()
  constructor(ctx: HostContext) {
    this.#ctx = ctx
  }

  get status(): CanState {
    const can = this.#open?.can
    return {
      state: this.#state, text: this.#text, own: can?.id ?? 127, filter: this.#filter, log: this.#logFile,
      gps: this.#gps ? { node: this.#gps.node, port: this.#gps.port, connected: this.#gps.client !== undefined } : null,
      nodes: can ? [...can.nodes.values()].sort((a, b) => a.id - b.id).map((n) => ({
        id: n.id, health: n.status.health, mode: n.status.mode, uptime: n.status.uptime_sec, vendorStatus: n.status.vendor_specific_status_code, silent: Math.round(can.now() - n.seen),
        info: n.info ?? null, can: {}, transfers: null, ...this.#stats.get(n.id),
      })) : [],
    }
  }
  #tell = (): void => this.#ctx.emit('dronecan', this.status)
  can(): DroneCan {
    if (!this.#open) throw new LinkError('The CAN bus is not connected')
    return this.#open.can
  }
  /** A node that can be asked, not this computer. */
  node(id: number): DroneCan {
    const can = this.can()
    if (id === can.id || !can.nodes.has(id)) throw new LinkError(`There is no node ${id} on the bus`)
    return can
  }

  async connect(way: CanWay, logDir: string | undefined, signal: AbortSignal): Promise<void> {
    if (this.#state !== 'closed') throw new LinkError('A CAN bus is connected already')
    this.#opening = new AbortController()
    const stop = AbortSignal.any([signal, this.#opening.signal])
    this.#state = 'connecting'
    this.#text = ''
    this.#stats.clear()
    this.#tell()
    let opened: { bus: CanBus; close: Open['close']; filter?: Open['filter'] } | undefined
    try {
      opened = await this.#bus(way, stop)
      stop.throwIfAborted()
      await this.#startLog(logDir)
      const bus = opened.bus
      const can = new DroneCan({
        onFrame: bus.onFrame, send: (f) => {
          this.#record(f)
          bus.send(f)
        },
      }, { identity: { name: 'org.titandynamics.planner', major: 1, minor: 0 } })
      const offs = [bus.onFrame((f) => this.#record(f)), can.onMessage((m) => this.#heard(m))]
      this.#open = {
        can, ...(opened.filter && { filter: opened.filter }), close: async (exit) => {
          offs.forEach((f) => f())
          can.stop()
          await opened!.close(exit)
        },
      }
      this.#state = 'open'
      this.#timer = setInterval(this.#tell, 1000)
      this.#tell()
    } catch (e) {
      const text = stop.aborted ? 'Canceled' : (e as Error).message
      await opened?.close(true)
      this.#state = 'closed'
      this.#tell()
      throw new LinkError(text, { cause: e })
    } finally {
      this.#opening = undefined
    }
  }
  async #bus(way: CanWay, signal: AbortSignal): Promise<{ bus: CanBus; close: Open['close']; filter?: (ids: number[]) => void }> {
    const lost = (why: string) => void this.disconnect(false, why)
    switch (way.kind) {
      case 'mavlink': {
        const [link, v] = this.#ctx.at(way.vehicle)
        if (!link.isOpen || link.playback || link.readOnly) throw new LinkError('Connect to the vehicle first')
        const bus = new MavlinkBus(link, v, way.bus, this.#filter ?? [])
        try {
          await bus.open(signal)
        } catch (e) {
          bus.close()
          throw e
        }
        const off = link.onClosed(() => lost('The vehicle was disconnected'))
        return { bus, filter: (ids) => bus.setFilter(ids), close: () => {
          off()
          bus.close()
        } }
      }
      case 'slcan': {
        const id = way.transport.kind === 'serial' ? `serial:${way.transport.path}` : ''
        if (id && this.#ctx.links().some((l) => l.isOpen && l.transport?.id === id)) throw new LinkError(`${id.slice(7)} is a vehicle's connection`)
        const t = createTransport(way.transport)
        await t.open()
        const bus = new SlcanBus(t)
        const close = async (exit: boolean) => {
          off()
          await bus.close(exit)
          await t.close()
        }
        const off = t.onState((s) => typeof s === 'object' && lost(s.error))
        try {
          await bus.open(signal)
          if (!bus.answered) throw new Error(`Nothing on ${t.label} answers as an SLCAN adapter does. An autopilot's port has to be set up for SLCAN, and wait 2 seconds after MAVLink.`)
        } catch (e) {
          await close(true)
          throw e
        }
        return { bus, close }
      }
      case 'multicast': {
        const bus = new MulticastBus(way.bus, (e) => this.#state === 'open' && lost(e.message))
        try {
          await bus.open(way.adapter)
        } catch (e) {
          bus.close()
          throw e
        }
        return { bus, close: () => bus.close() }
      }
    }
  }
  async disconnect(exit: boolean, why = ''): Promise<void> {
    this.#opening?.abort()
    const open = this.#open
    if (!open) return
    this.#open = undefined
    clearInterval(this.#timer)
    this.gpsStop()
    this.#state = 'closed'
    this.#text = why
    this.#log?.end()
    this.#log = undefined
    this.#tell()
    await open.close(exit)
  }
  setFilter(ids: number[] | null): void {
    this.#filter = ids
    this.#open?.filter?.(ids ?? [])
    this.#tell()
  }

  async #startLog(dir: string | undefined): Promise<void> {
    this.#logFile = ''
    if (!dir) return
    await mkdir(dir, { recursive: true })
    const d = new Date(), two = (n: number) => String(n).padStart(2, '0')
    const name = join(dir, `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`)
    let file = `${name}.can`
    for (let i = 1; existsSync(file); i++) file = `${name}-${i}.can`
    const log = createWriteStream(file, { flags: 'wx' })
    await new Promise<void>((ok, no) => void log.once('open', () => ok()).once('error', no))
    log.on('error', () => {
      if (this.#log === log) this.#log = undefined
    })
    this.#log = log
    this.#logFile = file
  }
  /** as SLCAN has it, which TP's .can files hold */
  #record(f: CanFrame): void {
    this.#log?.write(`${frameLine(f)}\r`)
  }
  #heard(m: Received): void {
    for (const i of this.#inspectors) i(m)
    if (m.kind !== 'message') return
    if (m.type === LOG_MESSAGE) {
      const l = m.data as LogMessage
      this.#ctx.emit('dronecanLog', { at: Date.now(), node: m.source, level: l.level.value, source: textOf(l.source), text: textOf(l.text) })
    } else if (m.type === CAN_STATS || m.type === TRANSFER_STATS) {
      let s = this.#stats.get(m.source)
      if (!s) this.#stats.set(m.source, (s = { can: {}, transfers: null }))
      if (m.type === CAN_STATS) s.can[Number(m.data['interface'])] = numbers(m.data)
      else s.transfers = numbers(m.data)
    } else if (m.type === NODE_STATUS && this.#state === 'open' && this.#open?.can.nodes.get(m.source)?.info === undefined) this.#tell()
  }

  // ---- a GPS over TCP ----

  async gps(o: { port: number; node: number | null; baud: number; lock: boolean }): Promise<void> {
    const can = o.node === null ? this.can() : this.node(o.node)
    this.gpsStop()
    const protocol = typeOf('uavcan.tunnel.Protocol').constants.get('GPS_GENERIC')!
    // TP leaves the lock out of the first messages only, and the next one locks the port after all
    const options = o.lock ? typeOf(TARGETTED).constants.get('OPTION_LOCK_PORT')! : 0
    const tunnel = (data: Uint8Array, baudrate: number) =>
      can.broadcast(TARGETTED, { protocol: { protocol }, target_node: o.node!, serial_id: -1, baudrate, options, buffer: data })
    let last = 0
    const send = (data: Buffer) => {
      last = performance.now()
      const size = o.node === null ? 128 : 120
      for (let i = 0; i < data.length; i += size) {
        const part = Uint8Array.from(data.subarray(i, i + size))
        if (o.node === null) can.broadcast(RTCM_STREAM, { protocol_id: 3, data: part })
        else tunnel(part, o.baud)
      }
    }
    const server = createServer((s) => {
      // one program at a time
      if (gps.client) return void s.destroy()
      gps.client = s
      s.setNoDelay(true)
      s.on('data', send)
      s.on('error', () => undefined)
      s.on('close', () => {
        gps.client = undefined
        this.#tell()
      })
      this.#tell()
    })
    const off = can.onMessage((m) => {
      const to = gps.client
      if (!to || m.kind !== 'message') return
      if (o.node === null ? m.source !== can.id && (m.type === RTCM_STREAM || m.type === MOVING_BASELINE) : m.source === o.node && m.type === TARGETTED && (m.data as Targetted).target_node === can.id)
        to.write((o.node === null ? m.data['data'] : m.data['buffer']) as Uint8Array)
    })
    // the node lets go of its GPS when nothing comes
    const alive = setInterval(() => {
      if (o.node !== null && gps.client && performance.now() - last >= 500) send2()
    }, 250)
    const send2 = () => {
      last = performance.now()
      tunnel(new Uint8Array(), o.baud)
    }
    const gps: Gps = { node: o.node, port: o.port, server, client: undefined, stop: () => {
      off()
      clearInterval(alive)
      gps.client?.destroy()
      server.close()
    } }
    try {
      // only programs on this computer; TP lets the whole network in
      await new Promise<void>((ok, no) => void server.once('error', no).listen(o.port, '127.0.0.1', ok))
    } catch (e) {
      gps.stop()
      throw new LinkError(`TCP port ${o.port} can't be used: ${(e as Error).message}`)
    }
    this.#gps = gps
    if (o.node !== null) {
      // it may run at any speed: at each it is told the one wanted
      for (const baud of [9600, 38400, 57600, 115200, 230400, 460800]) {
        const speed = [0, 8, 16, 24].map((s) => (o.baud >>> s) & 255)
        tunnel(Uint8Array.from([0x55, 0x55, ...ubx(0x06, 0x00, [1, 0, 0, 0, 0xd0, 8, 0, 0, ...speed, 0x23, 0, 0x23, 0, 0, 0, 0, 0])]), baud)
        await new Promise((r) => setTimeout(r, 100))
      }
    }
    this.#tell()
  }
  gpsStop(): void {
    this.#gps?.stop()
    if (!this.#gps) return
    this.#gps = undefined
    this.#tell()
  }

  inspect(signal: AbortSignal, progress: (m: CanMessage[]) => void): Promise<void> {
    const all = new Map<string, CanMessage & { times: number[] }>()
    const add = (m: Received) => {
      const key = `${m.source} ${m.type} ${m.kind}`
      const now = performance.now()
      let e = all.get(key)
      if (!e) all.set(key, (e = { node: m.source, type: m.type, kind: m.kind, count: 0, rate: 0, size: 0, data: undefined, times: [] }))
      e.count++
      e.size = m.size
      e.data = m.data
      e.times.push(now)
      if (e.times.length > 200) e.times.shift()
    }
    this.#inspectors.add(add)
    const timer = setInterval(() => {
      const now = performance.now()
      progress([...all.values()].map(({ times, data, ...e }) => {
        while (times.length && now - times[0]! > 5000) times.shift()
        return { ...e, rate: times.length < 2 ? 0 : ((times.length - 1) * 1000) / (times.at(-1)! - times[0]!), data: plain(data) }
      }))
    }, 333)
    return new Promise((resolve) => signal.addEventListener('abort', () => {
      clearInterval(timer)
      this.#inspectors.delete(add)
      resolve()
    }, { once: true }))
  }
}

/** TP startslcan. */
async function prepareSlcan(ctx: HostContext, vehicle: string, bus: number): Promise<{ transport: TransportSpec | null }> {
  const [link, v] = ctx.at(vehicle)
  const was = v.params.value('CAN_SLCAN_CPORT')
  if (was === undefined) throw new LinkError("This autopilot has no SLCAN: its parameter CAN_SLCAN_CPORT isn't there.")
  const transport = link.transport && specOf(link.transport.id, link.transport.baud)
  if (!transport) throw new LinkError("SLCAN can't be used over this kind of connection")
  await writeParam(link, v, 'CAN_SLCAN_CPORT', bus, true)
  if (was === 0) return { transport: null }
  await writeParam(link, v, 'CAN_SLCAN_TIMOUT', 2, true)
  await writeParam(link, v, `CAN_P${bus}_DRIVER`, 1)
  // 0 is USB. It may stop answering as it takes it, so it isn't waited for
  const type = v.params.get('CAN_SLCAN_SERNUM')?.type
  for (let i = 0; i < 2; i++) link.send('PARAM_SET', { target_system: v.sysid, target_component: v.compid, param_id: 'CAN_SLCAN_SERNUM', param_value: 0, param_type: type ?? 2 }, v)
  return { transport }
}

export const dronecan: FeatureFactory<typeof dronecanMethods> = (ctx) => {
  const c = new Can(ctx)
  const part = (done: number, total: number, text: string) => ({ percent: total ? (done / total) * 100 : -1, text })
  return {
    handlers: {
      'dronecan.status': () => c.status,
      'dronecan.adapters': () => Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? []).filter((a) => a.family === 'IPv4').map((a) => ({ name, address: a.address }))),
      'dronecan.prepareSlcan': (p) => prepareSlcan(ctx, p.vehicle, p.bus),
      'dronecan.connect': (p, { signal }) => c.connect(p.way, p.logDir, signal),
      'dronecan.disconnect': ({ exit }) => c.disconnect(exit),
      'dronecan.filter': ({ ids }) => c.setFilter(ids),
      'dronecan.params': ({ node }, { signal, progress }) => getParams(c.node(node), node, signal, (n, name) => progress(part(0, 0, `${n} parameters, ${name}`))),
      'dronecan.setParam': (p, { signal }) => setParam(c.node(p.node), p.node, p.name, p.type, p.value, signal),
      'dronecan.saveParams': ({ node }) => c.node(node).saveConfig(node),
      'dronecan.restart': ({ node }) => c.node(node).restart(node),
      'dronecan.update': ({ node, image }, { signal, progress }) => {
        const can = c.node(node)
        progress(part(0, 0, `Asking node ${node} to take it`))
        return flashing(ctx, () => updateFirmware(can, node, image, { signal, onProgress: (p) => progress(part(p, 1, `Sending the firmware to node ${node}`)) }))
      },
      'dronecan.files': ({ node, directory }, { signal }) => listFiles(c.node(node), node, directory, signal),
      'dronecan.readFile': async ({ node, path, to }, { signal, progress }) => {
        const data = await readNodeFile(c.node(node), node, path, signal, (n) => progress(part(0, 0, `${n} bytes`)))
        await writeFile(to, data)
        return { size: data.length }
      },
      'dronecan.writeFile': async ({ node, path, from }, { signal, progress }) => {
        const data = new Uint8Array(await readFile(from))
        await writeNodeFile(c.node(node), node, path, data, signal, (n) => progress(part(n, data.length, `${n} of ${data.length} bytes`)))
      },
      'dronecan.gps': (p) => c.gps(p),
      'dronecan.gpsStop': () => c.gpsStop(),
      'dronecan.inspect': (_, { signal, progress }) => {
        c.can()
        return c.inspect(signal, progress)
      },
    },
    stop: () => c.disconnect(false),
  }
}
