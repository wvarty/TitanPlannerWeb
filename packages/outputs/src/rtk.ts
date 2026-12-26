/** RTK/GPS Inject: takes corrections in and sends them to every vehicle. TP GCSViews/ConfigurationView/ConfigSerialInjectGPS.cs. */
import { createWriteStream, existsSync, type WriteStream } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { SerialPort, type SerialPortMock } from 'serialport'
import type { RtkReceiver, rtkMethods, RtkSource, RtkStatus } from '@tgcs/core/api/rtk.ts'
import type { FeatureFactory, HostContext } from '@tgcs/core/host/feature.ts'
import { LinkError } from '@tgcs/core/link/index.ts'
import type { Transport } from '@tgcs/core/link/transport.ts'
import { CorrectionStream, rtcmFragments, type Correction } from '@tgcs/core/rtcm/corrections.ts'
import { liveFix, type GgaFix } from '@tgcs/core/rtcm/ntrip.ts'
import { formatPositions, parsePositions } from '@tgcs/core/rtcm/positions.ts'
import {
  SEPTENTRIO_ANSWER, SEPTENTRIO_PING, SEPTENTRIO_PORTS, septentrioBase, septentrioBauds, septentrioCorrections, septentrioPort, septentrioPosition, septentrioSerial, UNICORE_BAUD,
  unicoreBase, SEPTENTRIO_BAUD,
} from '@tgcs/core/rtcm/receivers.ts'
import { observations, partOf, stationPosition, type LatLngAlt, type Part } from '@tgcs/core/rtcm/rtcm3.ts'
import { messageEvery, poll, readPvt, readSurveyIn, readTimeMode, timeModes, UBLOX_BAUD, ubloxForget, ubloxPosition, ubloxSetup, type Step, type UbxFrame } from '@tgcs/core/rtcm/ubx.ts'
import { createTransport, SerialTransport, type SerialOptions } from '@tgcs/transports/index.ts'
import { NtripTransport } from './ntrip.ts'

/** A port or a TCP connection that has been silent this long is opened again. */
const SILENT = 10_000
/** A base's own position from its RTCM is taken over its receiver's until it is missed. */
const BASE_MISSED = 20_000

export interface RtkOptions {
  /** replaceable in tests */
  createPort?: SerialOptions['create']
  silent?: number
  reconnectEvery?: number
}
type Port = SerialPort | SerialPortMock
const positionsFile = 'baseposlist.xml'

const nothing = (): Omit<RtkStatus, 'heard'> => ({
  state: 'stopped', source: '', text: '', received: 0, sent: 0, tooLong: 0, messages: [], satellites: {}, base: null, survey: null, mode: '', file: '',
})

class Rtk {
  readonly #ctx: HostContext
  readonly #o: RtkOptions
  #now = nothing()
  #counts = new Map<string, number>()
  #heard = new Map<Part, number>()
  #epochs = new Map<string, number>()
  /** each link's own message numbers */
  readonly #sequence = new WeakMap<object, number>()
  #received = 0
  #sent = 0
  #transport: Transport | undefined
  #receiver: RtkReceiver | null = null
  #septentrioPort = SEPTENTRIO_PORTS
  #port: Port | undefined
  #baud = 0
  #stream = new CorrectionStream()
  #log: WriteStream | undefined
  #run: AbortController | undefined
  /** what is told to the receiver goes one after the other */
  #telling: Promise<unknown> = Promise.resolve()
  #timer: NodeJS.Timeout | undefined
  #lastData = 0
  #reopening = false
  #polled = 0
  /** the settings a u-blox receiver said it took */
  #taken = 0
  /** what it said, while something listens to it */
  #text: ((s: string) => void) | undefined

  constructor(ctx: HostContext, o: RtkOptions) {
    this.#ctx = ctx
    this.#o = o
  }

  get status(): RtkStatus {
    const now = performance.now()
    return {
      ...this.#now, messages: [...this.#counts].map(([name, count]) => ({ name, count })).sort((a, b) => (a.name < b.name ? -1 : 1)),
      heard: Object.fromEntries([...this.#heard].map(([k, at]) => [k, Math.round(now - at)])),
    }
  }
  #change(c: Partial<RtkStatus>): void {
    Object.assign(this.#now, c)
    this.#ctx.emit('rtk', this.status)
  }

  // ---- the source

  async start(source: RtkSource, receiver: RtkReceiver | null, logDir: string | undefined, signal: AbortSignal): Promise<void> {
    if (this.#run) throw new LinkError('Corrections are coming in already. Disconnect first.')
    const run = (this.#run = new AbortController())
    const stopped = AbortSignal.any([signal, run.signal])
    // an NTRIP service has no receiver here to set up
    this.#receiver = source.kind === 'ntrip' ? null : receiver
    this.#stream = new CorrectionStream()
    this.#counts.clear()
    this.#heard.clear()
    this.#received = this.#sent = 0
    this.#baud = source.kind === 'serial' ? source.baud : 0
    this.#now = nothing()
    const cancel = () => void this.stop()
    signal.addEventListener('abort', cancel, { once: true })
    try {
      if (source.kind === 'serial' && this.#ctx.links().some((l) => l.isOpen && l.transport?.id === `serial:${source.path}`))
        throw new LinkError(`${source.path} is a vehicle's connection. Choose the base station's port.`)
      this.#transport = this.#make(source)
      this.#change({ state: 'connecting', source: this.#transport.label, text: source.kind === 'udp' ? `Waiting for something on UDP port ${source.port}` : `Opening ${this.#transport.label}` })
      await this.#transport.open()
      stopped.throwIfAborted()
      if (source.kind === 'serial') {
        // for a CAN adapter; nothing else listens to it
        for (const [text, wait] of [['\r\r\r', 50], ['S8\r', 50], ['O\r', 0]] as const) {
          this.#write(Buffer.from(text))
          await delay(wait, undefined, { signal: stopped })
        }
      }
      const problem = await this.#openLog(logDir)
      let said = ''
      if (this.#receiver) {
        this.#change({ state: 'setup', text: 'Setting up the receiver' })
        said = await this.#tell(() => this.#setUp(this.#receiver!, stopped))
      }
      stopped.throwIfAborted()
      // unless it went meanwhile, which is told already
      if (this.#now.state !== 'reconnecting') this.#change({ state: 'connected', text: [said, problem].filter(Boolean).join(' ') })
    } catch (e) {
      const asked = stopped.aborted
      if (this.#run === run) await this.stop()
      throw asked ? new LinkError('Canceled') : e
    } finally {
      signal.removeEventListener('abort', cancel)
    }
    this.#lastData = performance.now()
    let last = this.#lastData
    this.#timer = setInterval(() => {
      const now = performance.now(), s = (now - last) / 1000
      last = now
      const rates = { received: Math.round(this.#received / s), sent: Math.round(this.#sent / s) }
      this.#received = this.#sent = 0
      this.#change(rates)
      const reopens = source.kind === 'serial' || source.kind === 'tcp'
      if (reopens && now - this.#lastData > (this.#o.silent ?? SILENT)) void this.#reopen(source)
    }, 1000)
  }

  #make(source: RtkSource): Transport {
    let t: Transport
    if (source.kind === 'ntrip') {
      const home: GgaFix | undefined = source.home && (source.home.lat !== 0 || source.home.lng !== 0) ? { ...source.home, quality: 1, sats: 10, hdop: 1 } : undefined
      t = new NtripTransport(source.url, {
        v1: source.v1, onTrouble: (text) => this.#change(text === undefined ? { state: 'connected', text: '' } : { state: 'reconnecting', text }),
        ...(this.#o.reconnectEvery !== undefined && { reconnectEvery: this.#o.reconnectEvery }),
        ...(source.position && {
          position: () => {
            const s = this.#ctx.selected()?.[1].state
            const planned = s?.PlannedHomeLocation
            return (s && liveFix(s)) ?? (planned && (planned.lat !== 0 || planned.lng !== 0) ? { ...planned, quality: 1, sats: 10, hdop: 1 } : home)
          },
        }),
      })
    } else if (source.kind === 'serial') {
      t = new SerialTransport(source.path, this.#baud, { settle: 0, create: (o) => (this.#port = (this.#o.createPort ?? ((p) => new SerialPort(p)))(o)) })
    } else t = createTransport(source)
    t.onData((d) => this.#take(t, d))
    t.onState((s) => {
      if (this.#transport !== t || typeof s !== 'object' || this.#reopening || this.#now.state === 'connecting') return
      // a port and TCP are tried again; a service that refused, or UDP that failed, is over
      if (source.kind === 'serial' || source.kind === 'tcp') this.#change({ state: 'reconnecting', text: s.error, received: 0, sent: 0 })
      else void this.stop(s.error)
    })
    return t
  }
  async #reopen(source: RtkSource): Promise<void> {
    if (this.#reopening) return
    this.#reopening = true
    const run = this.#run
    this.#lastData = performance.now()
    const was = this.#now.state
    const old = this.#transport
    await old?.close()
    if (this.#run !== run || !run) return
    const t = (this.#transport = this.#make(source))
    try {
      await t.open()
      if (this.#run === run) this.#change({ state: 'connected', text: was === 'reconnecting' ? '' : 'Nothing came in for 10 s, so it was opened again.' })
      else await t.close()
    } catch (e) {
      if (this.#run === run) this.#change({ state: 'reconnecting', text: (e as Error).message })
    } finally {
      if (this.#run === run) {
        this.#reopening = false
        this.#lastData = performance.now()
      }
    }
  }
  async stop(why = ''): Promise<void> {
    const run = this.#run
    if (!run) return
    this.#run = undefined
    run.abort()
    clearInterval(this.#timer)
    this.#reopening = false
    const t = this.#transport
    this.#transport = undefined
    this.#port = undefined
    this.#receiver = null
    this.#log?.end()
    this.#log = undefined
    this.#change({ state: 'stopped', text: why, received: 0, sent: 0, survey: null, mode: '' })
    await t?.close()
  }

  /** TP's .gpsbase file. Says what is wrong when there can't be one. */
  async #openLog(dir: string | undefined): Promise<string> {
    if (!dir) return ''
    const two = (n: number) => String(n).padStart(2, '0')
    const d = new Date()
    const name = join(dir, `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`)
    let file = `${name}.gpsbase`
    for (let n = 1; existsSync(file); n++) file = `${name}-${n}.gpsbase`
    try {
      await mkdir(dir, { recursive: true })
      const log = createWriteStream(file, { flags: 'wx' })
      await new Promise<void>((ok, no) => void log.once('open', () => ok()).once('error', no))
      log.on('error', (e) => {
        if (this.#log !== log) return
        this.#log = undefined
        this.#change({ file: '', text: `What comes in is no longer saved: ${e.message}` })
      })
      this.#log = log
      this.#now.file = file
      return ''
    } catch (e) {
      return `What comes in can't be saved: ${(e as Error).message}`
    }
  }
  #write(data: Uint8Array): void {
    this.#transport?.write(data).catch(() => {}) // a lost connection is told of as its state
  }

  // ---- what comes in

  #take(t: Transport, data: Uint8Array): void {
    if (this.#transport !== t) return
    this.#lastData = performance.now()
    this.#received += data.length
    this.#log?.write(Uint8Array.from(data))
    this.#text?.(Buffer.from(data).toString('latin1'))
    for (const c of this.#stream.read(data)) this.#one(c)
  }
  #one(c: Correction): void {
    if (c.kind !== 'raw') this.#counts.set(c.name, (this.#counts.get(c.name) ?? 0) + 1)
    switch (c.kind) {
      case 'raw':
        // while a receiver is being set up, what it says isn't for the vehicles
        if (this.#now.state !== 'setup') this.#inject(c.data)
        break
      case 'sbp':
        this.#inject(c.data)
        break
      case 'rtcm': {
        this.#inject(c.data)
        const part = partOf(c.type)
        if (part) this.#heard.set(part, performance.now())
        const o = observations(c.data)
        if (o?.satellites.length) {
          // a constellation's satellites may come in several messages of one epoch
          const more = this.#epochs.get(o.system) === o.epoch ? (this.#now.satellites[o.system] ?? []) : []
          this.#epochs.set(o.system, o.epoch)
          const all = new Map([...more, ...o.satellites].map((s) => [s.prn, s]))
          this.#now.satellites = { ...this.#now.satellites, [o.system]: [...all.values()].sort((a, b) => a.prn - b.prn) }
        }
        const base = stationPosition(c.data)
        if (base) this.#base(base)
        break
      }
      case 'ubx':
        this.#ubx(c.frame)
        break
    }
  }
  #base(at: LatLngAlt): void {
    this.#now.base = at
    for (const link of this.#ctx.links()) for (const v of link.visibleVehicles) v.state.Base = { ...at }
  }

  /** TP ProcessUBXMessage. */
  #ubx({ cls, id, payload }: UbxFrame): void {
    if (cls === 0x01 && id === 0x3b) this.#now.survey = readSurveyIn(payload) ?? null
    else if (cls === 0x01 && id === 0x07) {
      const at = readPvt(payload)
      // the last reading wanders by meters: not over the position the corrections are for
      if (at && performance.now() - (this.#heard.get('Base') ?? -Infinity) > BASE_MISSED) this.#base(at)
    } else if (cls === 0x05) {
      // it refuses some on purpose: an F9P doesn't have the M8P's RXM-RAW
      if (payload[0] === 0x06 && id === 1) this.#taken++
    } else if (cls === 0x06 && id === 0x71) {
      const mode = readTimeMode(payload)
      if (mode) this.#now.mode = timeModes[mode.flags] ?? String(mode.flags)
    } else if (!(cls === 0x0a && (id === 0x04 || id === 0x09)) && !(cls === 0x01 && id === 0x12) && cls !== 0x02 && cls !== 0xf5 && this.#now.state !== 'setup')
      this.#write(messageEvery(cls, id, 0)) // one it wasn't asked for
    const now = performance.now()
    if (this.#now.state === 'setup' || now < this.#polled) return
    this.#polled = now + 30_000
    this.#write(poll(0x06, 0x71))
    this.#write(poll(0x0a, 0x04))
  }

  /** TP sendData: once for a link, unless its vehicles speak different versions of MAVLink. */
  #inject(data: Uint8Array): void {
    let fits = true, sent = false
    for (const link of this.#ctx.links()) {
      if (!link.isOpen || link.playback || link.readOnly) continue
      const all = link.visibleVehicles
      for (const v of all.every((o) => o.mavlinkv2 === all[0]!.mavlinkv2) ? all.slice(0, 1) : all) {
        const sequence = this.#sequence.get(link) ?? 0
        const parts = rtcmFragments(data, sequence)
        if (!parts) {
          fits = false
          break
        }
        this.#sequence.set(link, sequence + 1)
        sent = true
        for (const p of parts) link.send('GPS_RTCM_DATA', { flags: p.flags, len: p.len, data: [...p.data] }, v)
      }
    }
    if (!fits) this.#now.tooLong++
    if (sent) this.#sent += data.length
  }

  // ---- the receiver

  #tell<T>(what: () => Promise<T>): Promise<T> {
    const p = this.#telling.then(what, what)
    this.#telling = p.catch(() => {})
    return p
  }
  async #speed(baud: number): Promise<void> {
    const port = this.#port
    if (!port?.isOpen || baud === this.#baud) return
    await new Promise<void>((ok, no) => void port.drain(() => port.update({ baudRate: baud }, (e) => (e ? no(e) : ok()))))
    this.#baud = baud
  }
  async #steps(steps: Step[], signal: AbortSignal): Promise<void> {
    for (const s of steps) {
      signal.throwIfAborted()
      if (s.baud !== undefined) await this.#speed(s.baud)
      if (s.data) this.#write(s.data)
      if (s.wait) await delay(s.wait, undefined, { signal })
    }
  }
  /** Sets it up as a base station; returns what there is to say about it. */
  async #setUp(r: RtkReceiver, signal: AbortSignal): Promise<string> {
    switch (r.type) {
      case 'ublox': {
        this.#taken = 0
        this.#now.mode = ''
        await this.#steps(ubloxSetup(this.#baud || UBLOX_BAUD, r.shorter), signal)
        if (r.position) await this.#steps([...ubloxForget(), ...ubloxPosition(r.position, 0, 0)], signal)
        await this.#steps([{ data: poll(0x06, 0x71), wait: 500 }], signal)
        // one that surveys already, or has a position of its own, is left at that
        if (!r.position && this.#now.mode === timeModes[0]) await this.#steps([...ubloxPosition(undefined, r.seconds, r.accuracy), { data: poll(0x06, 0x71), wait: 200 }], signal)
        return this.#taken ? '' : "The receiver didn't answer its setup. Check that it is a u-blox receiver and that this is its port."
      }
      case 'septentrio':
        try {
          await this.#septentrio(r, signal)
          return ''
        } catch (e) {
          signal.throwIfAborted()
          return `The Septentrio receiver isn't set up: ${(e as Error).message}`
        }
      case 'unicore':
        await this.#speed(UNICORE_BAUD)
        for (const c of unicoreBase) this.#write(Buffer.from(c))
        return ''
    }
  }
  async #septentrio(r: Extract<RtkReceiver, { type: 'septentrio' }>, signal: AbortSignal): Promise<void> {
    const serial = this.#port !== undefined
    let port: string | undefined
    for (const baud of serial ? septentrioBauds : [SEPTENTRIO_BAUD]) {
      await this.#speed(baud)
      const text = await this.#ask(SEPTENTRIO_PING, (t) => septentrioPort(t) !== undefined, signal)
      const found = text === undefined ? undefined : septentrioPort(text)
      if (!found) continue
      const speed = septentrioSerial(found)
      if (speed) {
        // it answers at the old speed or the new one, so the next command tells
        const said = await this.#ask(speed, (t) => t.includes(speed.trim()), signal)
        await this.#speed(SEPTENTRIO_BAUD)
        if (said === undefined && (await this.#ask(SEPTENTRIO_PING, (t) => septentrioPort(t) !== undefined, signal)) === undefined) continue
      }
      port = found
      break
    }
    if (!port) throw new Error("it didn't answer at any speed.")
    this.#septentrioPort = port
    await this.#commands([...septentrioBase(port), ...septentrioPosition(r.position ?? undefined), ...septentrioCorrections(port, r.corrections)], signal)
  }
  async #commands(list: string[], signal: AbortSignal): Promise<void> {
    for (const c of list) if ((await this.#ask(c, (t) => t.includes(c.trim()), signal)) === undefined) throw new Error(`it didn't take ${c.trim()}`)
  }
  /** What it says after a command, once that is enough; undefined when it isn't within a second. */
  async #ask(command: string, enough: (text: string) => boolean, signal: AbortSignal): Promise<string | undefined> {
    signal.throwIfAborted()
    let text = ''
    return new Promise((resolve, reject) => {
      const done = (r?: string) => {
        clearTimeout(late)
        signal.removeEventListener('abort', aborted)
        this.#text = undefined
        if (signal.aborted) reject(new Error('Canceled'))
        else resolve(r)
      }
      const aborted = () => done()
      const late = setTimeout(done, SEPTENTRIO_ANSWER)
      signal.addEventListener('abort', aborted)
      this.#text = (t) => {
        text = (text + t).slice(-4096)
        if (enough(text)) done(text)
      }
      this.#write(Buffer.from(command))
    })
  }
  #connected<T extends RtkReceiver['type']>(type: T, name: string): { receiver: Extract<RtkReceiver, { type: T }>; signal: AbortSignal } {
    if (!this.#run || this.#now.state !== 'connected' || this.#receiver?.type !== type) throw new LinkError(`No ${name} receiver is connected and set up`)
    return { receiver: this.#receiver as Extract<RtkReceiver, { type: T }>, signal: this.#run.signal }
  }

  /** TP but_restartsvin_Click. */
  async survey(p: { accuracy: number; seconds: number; shorter: boolean }, signal: AbortSignal): Promise<void> {
    const { signal: running } = this.#connected('ublox', 'u-blox')
    const both = AbortSignal.any([signal, running])
    this.#receiver = { type: 'ublox', ...p, position: null }
    this.#counts.clear()
    this.#heard.clear()
    this.#base({ lat: 0, lng: 0, alt: 0 })
    this.#change({ state: 'setup', text: 'Starting the survey again', survey: null, mode: '', base: null, satellites: {} })
    try {
      await this.#tell(() => this.#steps([...ubloxForget(), ...ubloxSetup(this.#baud || UBLOX_BAUD, p.shorter), ...ubloxPosition(undefined, p.seconds, p.accuracy)], both))
      this.#change({ state: 'connected', text: '' })
    } catch (e) {
      if (this.#run) this.#change({ state: 'connected', text: 'The survey was not started again.' })
      throw both.aborted ? new LinkError('Canceled') : e
    }
  }
  async usePosition(at: { lat: number; lng: number; alt: number; name: string }): Promise<void> {
    const { receiver, signal } = this.#connected('ublox', 'u-blox')
    this.#receiver = { ...receiver, position: at }
    await this.#tell(() => this.#steps([...ubloxPosition(at, 0, 0), { data: poll(0x06, 0x71), wait: 10 }], signal))
  }
  async septentrio(p: Partial<Pick<Extract<RtkReceiver, { type: 'septentrio' }>, 'position' | 'corrections'>>): Promise<void> {
    const { receiver, signal } = this.#connected('septentrio', 'Septentrio')
    const { position, corrections } = p
    await this.#tell(() => this.#commands([...(position === undefined ? [] : septentrioPosition(position ?? undefined)), ...(corrections ? septentrioCorrections(this.#septentrioPort, corrections) : [])], signal))
    this.#receiver = { ...receiver, ...(position !== undefined && { position }), ...(corrections && { corrections }) }
  }
  clearMessages(): void {
    this.#counts.clear()
    this.#change({ tooLong: 0 })
  }
}

export const makeRtk = (o: RtkOptions = {}): FeatureFactory<typeof rtkMethods> => (ctx) => {
  const rtk = new Rtk(ctx, o)
  return {
    handlers: {
      'rtk.status': () => rtk.status,
      'rtk.start': ({ source, receiver, logDir }, { signal }) => rtk.start(source, receiver, logDir, signal),
      'rtk.stop': () => rtk.stop(),
      'rtk.survey': (p, { signal }) => rtk.survey(p, signal),
      'rtk.usePosition': (p) => rtk.usePosition(p),
      'rtk.septentrio': (p) => rtk.septentrio(p as Parameters<Rtk['septentrio']>[0]),
      'rtk.clearMessages': () => rtk.clearMessages(),
      'rtk.positions': async ({ dataDir }) => {
        const text = await readFile(join(dataDir, positionsFile), 'utf8').catch((e: NodeJS.ErrnoException) => {
          if (e.code === 'ENOENT') return undefined
          throw e
        })
        return text === undefined ? [] : parsePositions(text.replace(/^\uFEFF/, ''))
      },
      'rtk.savePositions': async ({ dataDir, positions }) => {
        await mkdir(dataDir, { recursive: true })
        const file = join(dataDir, positionsFile)
        await writeFile(`${file}.new`, formatPositions(positions))
        await rename(`${file}.new`, file)
      },
    },
    stop: () => rtk.stop(),
  }
}
export const rtk = makeRtk()
