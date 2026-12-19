/** One connection and the vehicles on it. Ports the packet handling of TP MAVLinkInterface.cs. */
import { qualityOf } from './recent-loss.ts'
import type { LinkInfo, LinkState, Progress, StatusMessage } from '../api/link.ts'
import {
  encodeV1, encodeV2, FrameParser, GCS_COMPONENT, Signer, STX2, type MavFrame,
} from '../mavlink/frame.ts'
import {
  LOCATION_COMMANDS, MAV_AUTOPILOT, MAV_CMD, MAV_COMPONENT, MAV_DATA_STREAM, MAV_TYPE,
} from '../mavlink/generated/enums.ts'
import { MSG_ID, type MavMessageName, type MavMessages } from '../mavlink/generated/messages.ts'
import { messageByName } from '../mavlink/payload.ts'
import type { MissionItem, MissionType } from '../mission/item.ts'
import { paramFromWire } from '../params/param.ts'
import { Emitter } from '../util/event.ts'
import { defaultLinkConfig, type LinkConfig } from './config.ts'
import type { Transport } from './transport.ts'
import { Vehicle } from './vehicle.ts'

export class LinkError extends Error {
  override name = 'LinkError'
}
export class TimeoutError extends Error {
  override name = 'TimeoutError'
}
export class CancelledError extends Error {
  override name = 'AbortError'
  constructor() {
    super('Cancelled')
  }
}

export type OnProgress = (p: Progress) => void
export interface SendOptions { forceV2?: boolean; forceSigning?: boolean }

/** TP generatePacket: what a read-only link may still send. */
const READ_ONLY_ALLOWED: ReadonlySet<MavMessageName> = new Set([
  'MISSION_REQUEST_LIST', 'MISSION_REQUEST_PARTIAL_LIST', 'MISSION_REQUEST', 'MISSION_REQUEST_INT',
  'PARAM_REQUEST_LIST', 'PARAM_REQUEST_READ', 'RALLY_FETCH_POINT', 'FENCE_FETCH_POINT',
])

type Listener = (frame: MavFrame, vehicle: Vehicle) => void

export interface LinkOptions {
  id: string
  label: string
  kind: string
  transport?: Transport | undefined
  config?: LinkConfig
  readOnly?: boolean
  /** wall clock, replaceable in tests */
  clock?: () => number
}

export class Link {
  readonly id: string
  label: string
  readonly kind: string
  readonly config: LinkConfig
  readonly readOnly: boolean
  readonly transport: Transport | undefined
  readonly vehicles = new Map<string, Vehicle>()
  readonly parser = new FrameParser()
  readonly signLinkId = Math.floor(Math.random() * 256)
  readonly clock: () => number
  state: LinkState = 'closed'
  error: string | undefined
  /** which vehicle status text from other components is copied to; TP sysidcurrent/compidcurrent */
  selected: Vehicle | undefined
  /** text a board prints, newest first; TP plaintxtlinebuffer */
  readonly textLines: string[] = []
  readonly playback: boolean
  /** the log's time, in playback */
  logTime = 0
  connectedAt = 0
  packetsIn = 0
  packetsLost = 0
  packetsOut = 0
  bytesOut = 0
  bytesIn = 0
  longestGap = 0
  #lastPacket = 0

  readonly #frame = new Emitter<{ frame: MavFrame; vehicle: Vehicle }>()
  readonly #sent = new Emitter<Uint8Array>()
  readonly #vehicle = new Emitter<Vehicle>()
  readonly #closed = new Emitter<string | undefined>()
  readonly #param = new Emitter<{ vehicle: Vehicle; name: string }>()
  readonly #mission = new Emitter<{ vehicle: Vehicle; type: MissionType }>()
  readonly #raw = new Emitter<Uint8Array>()
  readonly #message = new Emitter<StatusMessage>()
  /** every valid packet, after the vehicle's state has it */
  readonly onFrame = this.#frame.event
  /** every packet written, for the tlog and the inspector */
  readonly onSent = this.#sent.event
  /** a vehicle appeared or its identity changed */
  readonly onVehicle = this.#vehicle.event
  readonly onClosed = this.#closed.event
  readonly onParam = this.#param.event
  readonly onMission = this.#mission.event
  readonly onMessage = this.#message.event
  /** every packet received whole, including those meant for another station; TP's SaveToTlog and mirrors */
  readonly onRaw = this.#raw.event

  readonly #listeners = new Map<number, Set<{ sysid: number; compid: number; cb: Listener }>>()
  readonly #locks = new Map<string, Promise<unknown>>()
  readonly #offs: (() => void)[] = []
  #seq = 0
  #text = ''
  #timer: TimerHandle | undefined
  #lastHeartbeat = -Infinity
  #lastParamSet = -Infinity
  readonly #paramSetOn = new Set<Vehicle>()
  #connecting = false
  #closing = false

  constructor(o: LinkOptions) {
    this.id = o.id
    this.label = o.label
    this.kind = o.kind
    this.transport = o.transport
    this.config = o.config ?? defaultLinkConfig()
    this.readOnly = o.readOnly ?? false
    this.clock = o.clock ?? Date.now
    this.playback = o.transport === undefined
    this.parser.onSkipped = (b) => this.#plainText(b)
    this.parser.onUnknown = (b) => this.#raw.emit(b)
  }

  now(): number {
    return this.playback ? this.logTime : this.clock()
  }
  get isOpen(): boolean {
    return this.state === 'open' || this.state === 'connecting' || this.state === 'playback'
  }
  get info(): LinkInfo {
    return {
      id: this.id, label: this.label, kind: this.kind, state: this.state, error: this.error, readOnly: this.readOnly,
      vehicles: this.visibleVehicles.map((v) => v.key), bytesIn: this.bytesIn, bytesOut: this.bytesOut,
      bytesInPerSecond: 0, bytesOutPerSecond: 0, packetsIn: this.packetsIn, packetsOut: this.packetsOut, packetsLost: this.packetsLost, badCrc: this.parser.stats.badCrc,
      longestGap: this.longestGap, quality: this.#quality(), mavlink2: this.visibleVehicles.some((v) => v.mavlinkv2), signing: this.visibleVehicles.some((v) => v.signing),
    }
  }
  /** what its vehicles sent over the last two seconds, of what they sent (RecentLoss); undefined before any is heard */
  #quality(): number | undefined {
    const all = this.visibleVehicles
    if (all.length === 0) return undefined
    return qualityOf(all.reduce((n, v) => n + v.packetsNotLost, 0), all.reduce((n, v) => n + v.packetsLost, 0))
  }
  get visibleVehicles(): Vehicle[] {
    return this.parked ? [] : [...this.vehicles.values()].filter((v) => v.visible)
  }
  /**
   * A log that is stopped while a live link has an aircraft: its vehicles are not shown, so the live one is. TP plays a log
   * on its one connection (FlightData.BUT_playlog_Click), so stopping it hands the vehicle back to the live link.
   */
  parked = false

  // ---- opening and closing

  /**
   * Opens the transport and waits for a vehicle as TP's OpenBg: two heartbeats from compid 1, or four from any other.
   */
  async connect(signal?: AbortSignal, onProgress?: OnProgress): Promise<Vehicle> {
    const t = this.transport
    if (!t) throw new LinkError('This link has no transport')
    this.state = 'connecting'
    this.#connecting = true
    this.error = undefined
    onProgress?.({ percent: -1, text: 'Connecting' })
    this.#offs.push(
      t.onData((d) => this.receive(d)),
      t.onState((s) => {
        if (typeof s === 'object') void this.close(s.error)
        else if (s === 'closed') void this.close('The port closed')
      }),
    )
    const seen = new Map<string, { n: number; v: Vehicle }>()
    let off: (() => void) | undefined
    let timer: TimerHandle | undefined
    try {
      const found = new Promise<Vehicle>((resolve, reject) => {
        off = this.onFrame(({ frame, vehicle }) => {
          const type = frame.is('HEARTBEAT') ? frame.data.type : frame.is('HIGH_LATENCY2') ? frame.data.type : undefined
          if (type === undefined || type === MAV_TYPE.GCS || vehicle.compid === 0) return
          const s = seen.get(vehicle.key) ?? { n: 0, v: vehicle }
          s.n++
          seen.set(vehicle.key, s)
          // a TitanLRS radio opens the link only when nothing else is there, as on the bench: an aircraft heard is
          // waited for, though the radios start first (spec/docs/11-decisions-needed.md, F-29)
          if (vehicle.radio && [...seen.values()].some((o) => !o.v.radio)) return
          if ((s.n >= 2 && vehicle.compid === 1) || s.n >= 4) resolve(vehicle)
        })
        const deadline = this.clock() + this.config.connectTimeout * 1000
        signal?.addEventListener('abort', () => reject(new CancelledError()), { once: true })
        const closedOff = this.onClosed((why) => reject(new LinkError(why ?? 'Disconnected')))
        this.#offs.push(closedOff)
        timer = setInterval(() => {
          const left = deadline - this.clock()
          onProgress?.({ percent: -1, text: `Trying to connect. Timeout in ${Math.max(0, Math.round(left / 1000))}` })
          // a SLCAN adapter answers in "T..." lines
          if (this.textLines.some((l) => /^T[0-9A-Z]{9,32}$/.test(l)))
            return reject(new LinkError('This appears to be a CAN port, please use the DroneCAN screen'))
          if (left <= 0) {
            const text = this.textLines.length ? `\n${this.textLines.join('\n')}` : ''
            reject(new TimeoutError(seen.size
              ? `Only one heartbeat was read from this port.${text}`
              : `No heartbeat packets received. Check the baud rate and setup. Two valid heartbeats are needed to connect.${text}`))
          } else this.#heartbeat()
        }, 1000)
      })
      found.catch(() => {}) // the transport may fail first
      if (signal?.aborted) throw new CancelledError()
      await Promise.race([t.open(), found.then(() => undefined)])
      if (signal?.aborted) throw new CancelledError()
      this.#heartbeat()
      const v = await found
      this.selected = v
      this.state = 'open'
      this.connectedAt = this.clock()
      v.resetLoss()
      v.syncLost = 0
      this.#hello(v)
      this.#timer = setInterval(() => this.#tick(), 250)
      return v
    } catch (e) {
      await this.close(e instanceof Error ? e.message : String(e))
      throw e
    } finally {
      this.#connecting = false
      off?.()
      clearInterval(timer)
    }
  }

  /** TP introduces itself three ways, so that a signing vehicle hears one of them, then asks who it is talking to. */
  #hello(v: Vehicle): void {
    const text = `${this.config.appName}`.slice(0, 49)
    this.send('STATUSTEXT', { severity: 6, text }, v)
    this.send('STATUSTEXT', { severity: 6, text }, v, { forceV2: true })
    this.send('STATUSTEXT', { severity: 6, text }, v, { forceV2: true, forceSigning: true })
    this.#heartbeat()
    this.requestVersion(v)
    this.command(v, MAV_CMD.DO_SEND_BANNER)
  }

  /** TP getVersion: all three ways of asking for AUTOPILOT_VERSION. */
  requestVersion(v: Vehicle): void {
    this.command(v, MAV_CMD.REQUEST_MESSAGE, [MSG_ID.AUTOPILOT_VERSION])
    this.command(v, MAV_CMD.REQUEST_AUTOPILOT_CAPABILITIES)
    this.send('AUTOPILOT_VERSION_REQUEST', { target_system: v.sysid, target_component: v.compid }, v)
  }

  async close(error?: string): Promise<void> {
    if (this.#closing) return
    this.#closing = true
    const was = this.state
    for (const v of this.vehicles.values()) v.state.endFlight('disconnected')
    this.state = 'closed'
    if (was === 'open' || was === 'connecting') this.error = error
    clearInterval(this.#timer)
    this.#closed.emit(error)
    for (const off of this.#offs.splice(0)) off()
    try {
      await this.transport?.close()
    } catch {
      // it is going away whatever it says
    }
    this.#closing = false
  }

  // ---- sending

  /** Sends to a vehicle. Returns false when the link is closed or read only. TP generatePacket. */
  send<N extends MavMessageName>(name: N, values: Partial<MavMessages[N]>, to: Vehicle, o: SendOptions = {}): boolean {
    const t = this.transport
    if (!t || !this.isOpen) return false
    if (this.readOnly && !READ_ONLY_ALLOWED.has(name)) return false
    const def = messageByName(name)!
    const gcs = this.config.gcsSysid
    const seq = this.#seq++ & 0xff
    let bytes: Uint8Array
    if (!to.mavlinkv2 && def.id < 256 && !o.forceV2 && to.sysid <= 255 && gcs <= 255) bytes = encodeV1(name, values, { sysid: gcs, seq })
    else {
      const sign = to.signing || o.forceSigning
      bytes = encodeV2(name, values, {
        sysid: gcs, seq,
        // an address over 255 needs the header; below that the payload's own target stands, 0 (everyone) included
        ...(def.targetSystem && to.sysid > 255 ? { targetSystem: to.sysid, targetComponent: to.compid } : {}),
        signer: sign ? (to.signer ?? new Signer(new Uint8Array(32), this.signLinkId)) : undefined,
      })
    }
    this.#write(bytes)
    return true
  }
  /** Writes a packet that is already framed, such as a mirror's. */
  sendRaw(bytes: Uint8Array): void {
    if (this.transport && this.isOpen && !this.readOnly) this.#write(bytes)
  }
  #write(bytes: Uint8Array): void {
    this.bytesOut += bytes.length
    this.packetsOut++
    this.transport!.write(bytes).catch((e: unknown) => void this.close(e instanceof Error ? e.message : String(e)))
    this.#sent.emit(bytes)
  }
  /** A COMMAND_LONG nobody waits for. */
  command(v: Vehicle, command: number, p: readonly number[] = [], confirmation = 0): boolean {
    return this.send('COMMAND_LONG', {
      target_system: v.sysid, target_component: v.compid, command, confirmation,
      param1: p[0] ?? 0, param2: p[1] ?? 0, param3: p[2] ?? 0, param4: p[3] ?? 0, param5: p[4] ?? 0, param6: p[5] ?? 0, param7: p[6] ?? 0,
    }, v)
  }

  // ---- waiting for answers

  /** Calls back for one message type from one vehicle. TP SubscribeToPacketType. */
  subscribe<N extends MavMessageName>(name: N, v: Vehicle, cb: (data: MavMessages[N], frame: MavFrame) => void): () => void {
    const id = MSG_ID[name]
    const set = this.#listeners.get(id) ?? new Set()
    this.#listeners.set(id, set)
    const item = { sysid: v.sysid, compid: v.compid, cb: (f: MavFrame) => cb(f.data as never, f) }
    set.add(item)
    return () => set.delete(item)
  }

  /**
   * Sends, and sends again every `timeout` ms until `expect` settles it, `retries` times. `expect` calls `done` with the
   * answer, or `again` to restart the clock (and `again(true)` to send at once).
   */
  request<T>(o: {
    what: string
    send: (attempt: number) => void
    expect: (done: (value: T) => void, again: (resend?: boolean, retries?: number) => void, fail: (e: Error) => void) => (() => void)[]
    timeout: number
    retries: number
    /** wait on until this long after the start before giving up */
    giveUp?: number
    signal?: AbortSignal | undefined
  }): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.isOpen || this.playback) return reject(new LinkError('Not connected'))
      const started = this.clock()
      let left = o.retries
      let attempt = 0
      let timer: TimerHandle | undefined
      const offs: (() => void)[] = []
      let over = false
      const finish = (f: () => void) => {
        if (over) return
        over = true
        clearTimeout(timer)
        for (const off of offs) off()
        o.signal?.removeEventListener('abort', cancel)
        f()
      }
      const fail = (e: Error) => finish(() => reject(e))
      const cancel = () => fail(new CancelledError())
      const arm = () => {
        clearTimeout(timer)
        timer = setTimeout(expired, o.timeout)
      }
      const expired = () => {
        if (left > 0) {
          left--
          o.send(++attempt)
          return arm()
        }
        const rest = o.giveUp === undefined ? 0 : started + o.giveUp - this.clock()
        if (rest > 0) timer = setTimeout(expired, rest)
        else fail(new TimeoutError(`No answer from the vehicle: ${o.what}`))
      }
      if (o.signal?.aborted) return cancel()
      o.signal?.addEventListener('abort', cancel, { once: true })
      offs.push(
        this.onClosed(() => fail(new LinkError('The link closed'))),
        ...o.expect((v) => finish(() => resolve(v)), (resend, retries) => {
          if (over) return
          if (retries !== undefined) left = retries
          if (resend) o.send(++attempt)
          arm()
        }, fail),
      )
      o.send(0)
      if (!over) arm()
    })
  }

  /** Runs one at a time per key, so that two requests can't take each other's answers. */
  async exclusive<T>(key: string, f: () => Promise<T>): Promise<T> {
    const before = this.#locks.get(key) ?? Promise.resolve()
    const run = before.then(f, f)
    const quiet = run.catch(() => {})
    this.#locks.set(key, quiet)
    void quiet.then(() => {
      if (this.#locks.get(key) === quiet) this.#locks.delete(key)
    })
    return run
  }

  // ---- receiving

  receive(data: Uint8Array): void {
    this.bytesIn += data.length
    for (const f of this.parser.push(data, this.clock())) this.handle(f)
  }

  vehicle(sysid: number, compid: number, seq = 0): Vehicle {
    const key = `${sysid}/${compid}`
    let v = this.vehicles.get(key)
    if (!v) {
      const made = v = new Vehicle(this, sysid, compid, seq)
      this.vehicles.set(key, v)
      v.state.onStatusText(({ severity, text }) => this.#statusText(made, severity, text))
    }
    return v
  }

  /** Tells whoever lists vehicles. */
  vehicleChanged(v: Vehicle): void {
    this.#vehicle.emit(v)
  }

  handle(frame: MavFrame): void {
    const v = this.vehicle(frame.sysid, frame.compid, frame.seq)
    if (frame.bytes[0] === STX2) v.mavlinkv2 = true
    if (frame.signature && !this.playback && !this.#checkSignature(frame, v)) return
    this.#raw.emit(frame.bytes)
    const gcs = this.config.gcsSysid
    if (!this.playback && frame.targetSystem !== undefined && !frame.isTargetedTo(gcs, GCS_COMPONENT)) return

    this.#track(frame, v)
    // in a log, our own packets are only of interest for the missions and parameters they carry
    if (this.playback && (frame.sysid === gcs || frame.sysid === 253)) return

    const wall = this.clock()
    if (this.#lastPacket) this.longestGap = Math.max(this.longestGap, wall - this.#lastPacket)
    this.#lastPacket = wall
    this.packetsIn++
    this.packetsLost += v.countPacket(frame, wall)

    if (frame.is('HEARTBEAT')) this.#identify(v, frame.data.type, frame.data.autopilot, false, frame.data.custom_mode)
    else if (frame.is('HIGH_LATENCY2')) this.#identify(v, frame.data.type, frame.data.autopilot, true, 0)
    else if (frame.is('UAVCAN_NODE_STATUS') && !v.visible) {
      v.canNode = true
      this.#identify(v, MAV_TYPE.ONBOARD_CONTROLLER, MAV_AUTOPILOT.INVALID, false, 0)
      this.command(v, MAV_CMD.UAVCAN_GET_NODE_INFO)
    } else if (frame.is('UAVCAN_NODE_INFO')) {
      v.versionString = frame.data.name
      v.softwareVersions = `${frame.data.sw_version_major}.${frame.data.sw_version_minor}`
      this.#vehicle.emit(v)
    }

    for (const l of [...(this.#listeners.get(frame.msgid) ?? [])])
      if (l.sysid === frame.sysid && l.compid === frame.compid) l.cb(frame, v)

    // every one of them: a radio's status counts for all the vehicles on its link, and the state leaves out what isn't for it
    for (const o of this.vehicles.values()) {
      if (!o.visible && o !== v) continue
      o.state.options.severity = this.config.severity
      o.state.options.norcreceiver = this.config.noRcReceiver
      o.state.options.selected = o === this.selected
      o.state.handle(frame)
    }
    v.lastValidPacket = this.playback ? this.logTime : wall
    this.#frame.emit({ frame, vehicle: v })
  }

  /** TP ProcessStatusText: another component's messages also show on the vehicle that is selected, with its compid. */
  #statusText(v: Vehicle, severity: number, text: string): void {
    const put = (to: Vehicle, s: string) => {
      const list = to.messages
      const m = { vehicle: to.key, time: this.now(), severity, text: s }
      list.push(m)
      if (list.length > 1000) list.splice(0, list.length - 1000)
      this.#message.emit(m)
    }
    put(v, text)
    const s = this.selected
    if (s && s !== v && s.sysid === v.sysid) {
      s.state.addComponentText(v.compid, severity, text)
      put(s, `${v.compid} : ${text}`)
    }
  }

  /** `customMode`: the heartbeat's, kept as TP's fork keeps it (SetupMavConnect), for TitanLRS's marker */
  #identify(v: Vehicle, type: number, autopilot: number, highLatency: boolean, customMode: number): void {
    if (v.visible && v.aptype === type && v.apname === autopilot) return
    // TP takes the type from the first heartbeat only, or again while it is connecting
    if (v.visible && !this.#connecting) return
    v.aptype = type
    v.apname = autopilot
    v.apcustommode = customMode
    v.highLatency = highLatency
    v.updateFirmware()
    v.visible = true
    // a TitanLRS radio is chosen only by a person, or by the connect when it is all there is
    if (!this.selected && type !== MAV_TYPE.GCS && !v.radio) this.selected = v
    this.#vehicle.emit(v)
  }

  /** What TP's processInfoFromStream keeps from packets in either direction. */
  #track(frame: MavFrame, v: Vehicle): void {
    const gcs = this.config.gcsSysid
    const target = (): Vehicle => {
      const s = frame.targetSystem ?? v.sysid
      return s === gcs || s === 0 ? v : this.vehicle(s, frame.targetComponent ?? v.compid)
    }
    if (frame.is('PARAM_VALUE')) {
      const d = frame.data
      v.paramTypes.set(d.param_id, d.param_type)
      const bytes = !(v.apname === MAV_AUTOPILOT.ARDUPILOTMEGA && frame.compid !== MAV_COMPONENT.MAV_COMP_ID_UDP_BRIDGE)
      v.params.set({ name: d.param_id, value: paramFromWire(d.param_value, d.param_type, bytes), type: d.param_type })
      if (d.param_count !== 0xffff) v.params.totalReported = d.param_count
      this.#param.emit({ vehicle: v, name: d.param_id })
    } else if (frame.is('MISSION_COUNT')) {
      const t = target()
      const type = frame.data.mission_type
      if (type <= 2) {
        t.items(type as MissionType).clear()
        this.#mission.emit({ vehicle: t, type: type as MissionType })
      }
    } else if (frame.is('MISSION_ITEM') || frame.is('MISSION_ITEM_INT')) {
      const d = frame.data
      const item = itemFromWire(d, frame.name === 'MISSION_ITEM_INT')
      const t = target()
      if (d.current === 2) {
        if (d.mission_type === 0) t.guided = item
      } else if (d.mission_type <= 2) {
        t.items(d.mission_type as MissionType).set(d.seq, item)
        this.#mission.emit({ vehicle: t, type: d.mission_type as MissionType })
      }
    } else if (frame.is('SET_POSITION_TARGET_GLOBAL_INT')) {
      const d = frame.data
      target().guided = { command: MAV_CMD.WAYPOINT, frame: d.coordinate_frame, p1: 0, p2: 0, p3: 0, p4: 0, lat: d.lat_int / 1e7, lng: d.lon_int / 1e7, alt: d.alt }
    } else if (frame.is('RALLY_POINT')) {
      const d = frame.data
      target().rally.set(d.idx, { command: MAV_CMD.RALLY_POINT, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat: d.lat / 1e7, lng: d.lng / 1e7, alt: d.alt })
    } else if (frame.is('FENCE_POINT')) {
      const d = frame.data
      target().fence.set(d.idx, {
        command: d.idx === 0 ? MAV_CMD.FENCE_RETURN_POINT : MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, frame: 3,
        p1: d.count - 1, p2: 0, p3: 0, p4: 0, lat: d.lat, lng: d.lng, alt: 0,
      })
    } else if (frame.is('TIMESYNC')) {
      const nowNs = BigInt(Math.round(this.clock())) * 1_000_000n
      const { tc1, ts1 } = frame.data
      if (tc1 === 0n) {
        if (!this.playback) this.send('TIMESYNC', { tc1: nowNs, ts1 }, v)
      } else if (tc1 > 0n) {
        const offset = Number((ts1 + nowNs - tc1 * 2n) / 2n)
        v.timeOffsetNs = Math.abs(v.timeOffsetNs - offset) > 10_000_000 ? offset : 0.6 * offset + 0.4 * v.timeOffsetNs
      }
    }
  }

  #checkSignature(frame: MavFrame, v: Vehicle): boolean {
    if (v.signingKey && frame.verify(v.signingKey)) {
      v.signer?.heard(frame.signature!.timestamp)
      return true
    }
    for (const key of this.config.authKeys)
      if (frame.verify(key)) {
        v.setSigningKey(key)
        return true
      }
    return false
  }

  #plainText(b: number): void {
    if (b === 10 || b === 13) {
      if (this.#text.length > 3) {
        this.textLines.unshift(this.#text)
        this.textLines.length = Math.min(this.textLines.length, 51)
      }
      this.#text = ''
    } else if (b >= 0x20 && b <= 127) this.#text = (this.#text + String.fromCharCode(b)).slice(-200)
  }

  // ---- the once-a-second jobs of TP's SerialReader

  noteParamSet(v: Vehicle): void {
    this.#paramSetOn.add(v)
    this.#lastParamSet = this.clock()
  }

  #tick(): void {
    const now = this.clock()
    if (now - this.#lastHeartbeat >= 1000) {
      this.#heartbeat()
      for (const v of this.visibleVehicles) {
        // TP: no capabilities and no version (cs.version < 0.1) yet
        const { major, minor } = v.state.version
        if (v.capabilities === 0 && major === 0 && minor === 0 && Math.floor(now / 1000) % 20 === 0 && v.aptype !== MAV_TYPE.GCS) this.requestVersion(v)
      }
      const s = this.selected
      if (s && !s.state.armed && now > this.connectedAt + 60_000) for (let i = 0; i < 2; i++) this.#pollMissingParam(s)
    }
    for (const v of this.visibleVehicles) if (v.aptype !== MAV_TYPE.GCS) this.requestStreams(v)
    // TP: ten seconds after the last write, have the vehicle store its parameters
    if (this.#lastParamSet + 10_000 < now && Number.isFinite(this.#lastParamSet)) {
      this.#lastParamSet = -Infinity
      // the ones written to; TP has the selected one do it, which may be another by now
      if (this.config.autoParamCommit) for (const v of this.#paramSetOn) this.command(v, MAV_CMD.PREFLIGHT_STORAGE, [1])
      this.#paramSetOn.clear()
    }
  }

  #pollMissingParam(v: Vehicle): void {
    if (v.params.size >= v.params.totalReported) return
    this.send('PARAM_REQUEST_READ', {
      target_system: v.sysid, target_component: v.compid, param_index: v.paramPoll++ % v.params.totalReported, param_id: '',
    }, v)
  }

  /** One heartbeat for each way of talking there is on this link: MAVLink 1, 2 and signed. */
  #heartbeat(): void {
    this.#lastHeartbeat = this.clock()
    const sent = new Set<string>()
    const all = this.visibleVehicles
    const to = all.length ? all : [new Vehicle(this, this.config.gcsSysid, GCS_COMPONENT, 0)]
    for (const v of to) {
      const how = v.mavlinkv2 ? (v.signing ? 'signed' : 'v2') : 'v1'
      if (sent.has(how)) continue
      sent.add(how)
      this.send('HEARTBEAT', { type: MAV_TYPE.GCS, autopilot: MAV_AUTOPILOT.INVALID, mavlink_version: 3 }, v)
    }
  }

  /** TP UpdateCurrentSettings and requestDatastream: every 38 s, the streams whose rate is off. */
  requestStreams(v: Vehicle, force = false): void {
    const now = this.clock()
    if (!force && now - v.streamsAsked < 38_000) return
    v.streamsAsked = now
    const r = this.config.rates
    const streams: [number, number, number][] = [
      [MAV_DATA_STREAM.EXTENDED_STATUS, MSG_ID.SYS_STATUS, r.status],
      [MAV_DATA_STREAM.POSITION, MSG_ID.GLOBAL_POSITION_INT, r.position],
      [MAV_DATA_STREAM.EXTRA1, MSG_ID.ATTITUDE, r.attitude],
      [MAV_DATA_STREAM.EXTRA2, MSG_ID.VFR_HUD, r.attitude],
      [MAV_DATA_STREAM.EXTRA3, MSG_ID.AHRS, r.sensors],
      [MAV_DATA_STREAM.RAW_SENSORS, MSG_ID.RAW_IMU, r.sensors],
      [MAV_DATA_STREAM.RC_CHANNELS, MSG_ID.RC_CHANNELS_RAW, r.rc],
    ]
    for (const [stream, msgid, hz] of streams) {
      if (hz === -1) continue
      const seen = v.rates.get(msgid)
      const pps = seen && now - seen.last < 2000 ? seen.hz : 0
      if ((hz === 0 && pps === 0) || (seen && pps > hz - 1 && pps < hz + 0.1 && now - seen.last < 2000)) continue
      for (let i = 0; i < 2; i++)
        this.send('REQUEST_DATA_STREAM', {
          target_system: v.sysid, target_component: v.compid, req_message_rate: hz, start_stop: 1, req_stream_id: stream,
        }, v)
    }
  }
}

/** TP Locationwp's conversions from MISSION_ITEM and MISSION_ITEM_INT. */
export function itemFromWire(d: MavMessages['MISSION_ITEM'] | MavMessages['MISSION_ITEM_INT'], int: boolean): MissionItem {
  const k = int && LOCATION_COMMANDS.has(d.command) ? 1e7 : 1
  return {
    command: d.command, frame: d.frame, p1: d.param1, p2: d.param2, p3: d.param3, p4: d.param4, lat: d.x / k, lng: d.y / k, alt: d.z,
  }
}
