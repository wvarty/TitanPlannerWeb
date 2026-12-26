/** Serves core/src/api/link.ts: owns the links, publishes their state, and carries out what the interface asks. */
import { baseMethods, linkMethods, type CommandResult, type FastState, type LinkEvents, type PlaybackInfo, type Progress, type SerialPortInfo, type TransportSpec } from '../api/link.ts'
import {
  arm, CancelledError, clearMission, defaultLinkConfig, doCommand, doCommandInt, getHome, guidedTo, Link, LinkError, loadParams, readMission, readParam,
  ftpPort, recordTlog, setAlt, setMode, setWPCurrent, TlogFile, triggerCamera, TlogPlayer, writeMission, writeParam, type Transport, Vehicle,
} from '../link/index.ts'
import { MavFtp } from '../ftp/index.ts'
import { MAV_CMD, MAV_MISSION_RESULT } from '../mavlink/generated/enums.ts'
import { sentKey } from '../api/link-tools.ts'
import { FrameParser, GCS_COMPONENT, type MavFrame } from '../mavlink/frame.ts'
import { messageById } from '../mavlink/payload.ts'
import type { MissionType } from '../mission/item.ts'
import type { Param } from '../params/param.ts'
import { serve, type AnyMethods, type Handlers, type Port, type Server } from '../rpc/index.ts'
import { snapshot } from '../state/current-state.ts'
import { getVehicleModes } from '../state/modes.ts'
import type { Feature, FeatureFactory, HostContext } from './feature.ts'
import type { LogFiles } from './logs.ts'
import { features as builtIn } from './features.ts'

/** A .tlog and the .rlog beside it, which has the received bytes as they came. */
export interface LogWriter { path: string; write(b: Uint8Array): void; writeRaw(b: Uint8Array): void; close(): void }
/** What a host needs from the platform it runs on. */
export interface LinkPlatform {
  createTransport(spec: TransportSpec): Transport
  listSerialPorts(): Promise<SerialPortInfo[]>
  /** a new .tlog named as TP names them */
  createLog(dir: string | undefined): LogWriter | undefined
  readFile(path: string): Promise<Uint8Array>
  /** where logs downloaded from a vehicle go */
  logFiles?: LogFiles
}

interface Entry {
  link: Link
  /** this station, as the inspector shows what it sends */
  sent: Vehicle
  log?: LogWriter | undefined
  player?: TlogPlayer
  file?: string
  rate: { at: number; bytesIn: number; bytesOut: number; inPerSecond: number; outPerSecond: number }
  /** it is being taken away: a connect that is still under way was called off, and did not fail */
  leaving?: boolean
}

const STATE_MS = 200
const FAST_MS = 33
/** how long a link that is let go waits for what runs on its vehicles to end */
const LEAVE_MS = 2000
/** goes over the fast channel, so not in the state diffs at 5 Hz as well */
const same = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b))

export class LinkHost {
  readonly #platform: LinkPlatform
  readonly config = defaultLinkConfig()
  readonly #links = new Map<string, Entry>()
  readonly #servers = new Set<Server<LinkEvents>>()
  readonly #published = new Map<string, Record<string, unknown>>()
  readonly #fastAt = new Map<string, string>()
  readonly #paramDirty = new Map<Vehicle, Set<string> | 'all'>()
  readonly #missionDirty = new Map<string, { key: string; type: number }>()
  readonly #offs = new Map<string, () => void>()
  readonly #ftp = new WeakMap<Vehicle, MavFtp>()
  /** watcher -> what it watches */
  readonly #watches = new Map<string, { key: string; names: Set<string>; every: number; last: Map<string, number> }>()
  #nextId = 1
  /** An id is never used twice: a dialog that is still open after this process was started again must not reach another vehicle. */
  readonly #run = Date.now().toString(36)
  #logDir: string | undefined
  #timers: TimerHandle[] = []
  #selected: string | undefined
  readonly #features: Feature<AnyMethods>[]
  readonly #all: Handlers<typeof linkMethods>
  readonly #onLink: ((link: Link) => void | (() => void))[] = []

  /** `extra`: features that need the platform (Node sockets and the like) */
  constructor(platform: LinkPlatform, extra: Record<string, FeatureFactory<AnyMethods>> = {}) {
    this.#platform = platform
    const ctx: HostContext = {
      config: this.config, platform,
      logDir: () => this.#logDir,
      links: () => [...this.#links.values()].map((e) => e.link),
      at: (key) => this.#at(key),
      selected: () => {
        for (const { link } of this.#links.values()) for (const v of link.vehicles.values()) if (v.key === this.#selected) return [link, v]
        return undefined
      },
      ftp: (key) => this.#ftpOf(key),
      emit: (e, d) => this.#emit(e, d),
      onLink: (cb) => void this.#onLink.push(cb),
    }
    this.#features = Object.values({ ...builtIn, ...extra }).map((make) => make(ctx))
    this.#all = Object.assign({}, this.#handlers, ...this.#features.map((f) => f.handlers)) as Handlers<typeof linkMethods>
    this.#timers = [setInterval(() => this.#publishState(), STATE_MS), setInterval(() => this.#publishFast(), FAST_MS)]
  }

  attach(port: Port): () => void {
    const s = serve<typeof linkMethods, LinkEvents>(port, linkMethods, this.#all)
    this.#servers.add(s)
    return () => {
      this.#servers.delete(s)
      s.close()
    }
  }
  async stop(): Promise<void> {
    this.#timers.forEach(clearInterval)
    await Promise.all(this.#features.map((f) => f.stop?.()))
    for (const { link } of this.#links.values()) for (const v of link.vehicles.values()) v.state.endFlight('app_closed')
    await Promise.all([...this.#links.keys()].map((id) => this.#remove(id)))
  }

  #emit<K extends keyof LinkEvents & string>(e: K, d: LinkEvents[K]): void {
    for (const s of this.#servers) s.emit(e, d)
  }

  #vehicle(key: string): Vehicle {
    for (const { link, sent } of this.#links.values()) if (key === sentKey(link.id)) return sent
    for (const { link } of this.#links.values()) for (const v of link.vehicles.values()) if (v.key === key) return v
    throw new LinkError(`Vehicle ${key} is not connected`)
  }
  #at(key: string): [Link, Vehicle] {
    const v = this.#vehicle(key)
    return [v.link, v]
  }
  #ftpOf(key: string): MavFtp {
    const [link, v] = this.#at(key)
    let ftp = this.#ftp.get(v)
    if (!ftp) this.#ftp.set(v, (ftp = new MavFtp(ftpPort(link, v))))
    return ftp
  }
  #info(e: Entry) {
    return { ...e.link.info, bytesInPerSecond: e.rate.inPerSecond, bytesOutPerSecond: e.rate.outPerSecond, tlog: e.file ?? e.log?.path }
  }

  #add(link: Link, extra: Partial<Entry> = {}): Entry {
    const e: Entry = { link, sent: new Vehicle(link, this.config.gcsSysid, GCS_COMPONENT, 0), rate: { at: link.clock(), bytesIn: 0, bytesOut: 0, inPerSecond: 0, outPerSecond: 0 }, ...extra }
    this.#links.set(link.id, e)
    const own = new FrameParser()
    const watched = (frame: MavFrame, key: string, time: number) => {
      for (const w of this.#watches.values()) {
        if (w.key !== key || !w.names.has(frame.name)) continue
        const now = link.clock()
        if (now - (w.last.get(frame.name) ?? -Infinity) < w.every) continue
        w.last.set(frame.name, now)
        this.#emit('watched', { key, name: frame.name, time, data: frame.data as Record<string, unknown> })
        break
      }
    }
    const offs = [
      link.onSent((bytes) => {
        for (const frame of own.push(bytes)) {
          e.sent.countPacket(frame, link.clock())
          watched(frame, sentKey(link.id), link.clock())
        }
      }),
      link.onVehicle((v) => { if (!link.parked) this.#emit('vehicle', v.info) }),
      link.onMessage((m) => this.#emit('message', m)),
      link.onFrame(({ frame, vehicle }) => watched(frame, vehicle.key, vehicle.lastValidPacket)),
      link.onParam(({ vehicle, name }) => {
        const d = this.#paramDirty.get(vehicle)
        if (d === 'all') return
        if (d) d.add(name)
        else this.#paramDirty.set(vehicle, new Set([name]))
      }),
      link.onMission(({ vehicle, type }) => this.#missionDirty.set(`${vehicle.key}:${type}`, { key: vehicle.key, type })),
      link.onClosed(() => {
        // a link that was lost stays listed with its reason until it is dismissed or connected again
        if (link.state === 'closed') this.#emit('link', this.#info(e))
        e.log?.close()
        e.log = undefined
      }),
    ]
    for (const cb of this.#onLink) offs.push(cb(link) ?? (() => {}))
    this.#offs.set(link.id, () => offs.forEach((f) => f()))
    return e
  }

  async #loadParams(link: Link, v: Vehicle, signal: AbortSignal, onProgress: (p: Progress) => void): Promise<Param[]> {
    const since = link.clock()
    return loadParams(link, v, signal, onProgress, (by) => this.#emit('paramsLoaded', { key: v.key, count: v.params.size, ms: Math.round(link.clock() - since), by }))
  }

  #newId(): string {
    return `L${this.#run}-${this.#nextId++}`
  }
  async #remove(id: string): Promise<void> {
    const e = this.#links.get(id)
    if (!e) return
    e.leaving = true
    e.player?.stop()
    if (e.link.isOpen && !e.link.playback) {
      // not waited for for long: the vehicle may be out of reach
      let timer: TimerHandle | undefined
      const enough = new Promise<void>((done) => (timer = setTimeout(done, LEAVE_MS)))
      await Promise.race([Promise.allSettled(this.#features.map((f) => f.leave?.(e.link))), enough])
      clearTimeout(timer)
    }
    await e.link.close()
    this.#offs.get(id)?.()
    this.#offs.delete(id)
    this.#links.delete(id)
    for (const v of e.link.vehicles.values()) {
      this.#published.delete(v.key)
      this.#fastAt.delete(v.key)
      this.#paramDirty.delete(v)
      if (v.visible) this.#emit('vehicleRemoved', { key: v.key })
    }
    this.#emit('linkRemoved', { id })
  }

  // ---- publishing

  #publishFast(): void {
    for (const { link } of this.#links.values()) {
      // a link that was lost still has its vehicles' time pass: their link quality falls to 0, as in TP, whose
      // SerialReader goes on updating the state with the port closed
      if (!link.isOpen && link.state !== 'closed') continue
      for (const v of link.visibleVehicles) {
        const s = v.state
        s.update(link.now())
        const fast: FastState = {
          key: v.key, time: v.lastValidPacket, roll: s.roll, pitch: s.pitch, yaw: s.yaw, lat: s.lat, lng: s.lng, alt: s.alt, altasl: s.altasl,
          airspeed: s.airspeed, groundspeed: s.groundspeed, verticalspeed: s.verticalspeed, groundcourse: s.groundcourse,
          nav_roll: s.nav_roll, nav_pitch: s.nav_pitch, nav_bearing: s.nav_bearing, target_bearing: s.target_bearing,
        }
        const sum = Object.values(fast).slice(2).join()
        if (this.#fastAt.get(v.key) === sum) continue
        this.#fastAt.set(v.key, sum)
        this.#emit('fast', fast)
      }
    }
  }

  /** A stopped log gives way to a live link's aircraft, and is shown again when it plays or the live link goes (Link.parked). */
  #park(): void {
    const live = [...this.#links.values()].some(({ link: l, player }) => !player && l.isOpen && l.visibleVehicles.some((v) => !v.radio && !v.canNode))
    for (const e of this.#links.values()) {
      if (!e.player) continue
      const parked = live && !e.player.playing
      if (parked === e.link.parked) continue
      const was = e.link.visibleVehicles
      e.link.parked = parked
      for (const v of was) {
        this.#published.delete(v.key)
        this.#fastAt.delete(v.key)
        this.#emit('vehicleRemoved', { key: v.key })
      }
      for (const v of e.link.visibleVehicles) {
        this.#emit('vehicle', v.info)
        this.#paramDirty.set(v, 'all')
      }
      this.#emit('link', this.#info(e))
    }
  }

  #publishState(): void {
    this.#park()
    for (const e of this.#links.values()) {
      const { link, rate } = e
      const now = link.clock()
      if (now - rate.at >= 1000) {
        const s = (now - rate.at) / 1000
        rate.inPerSecond = Math.round((link.bytesIn - rate.bytesIn) / s)
        rate.outPerSecond = Math.round((link.bytesOut - rate.bytesOut) / s)
        Object.assign(rate, { at: now, bytesIn: link.bytesIn, bytesOut: link.bytesOut })
        this.#emit('link', this.#info(e))
        if (e.player) this.#emit('playback', this.#playback(e))
      }
      for (const v of link.visibleVehicles) {
        const full = snapshot(v.state)
        const old = this.#published.get(v.key)
        const changed: Record<string, unknown> = {}
        let any = false
        for (const k in full) {
          if (old && same(old[k], full[k])) continue
          changed[k] = full[k]
          any = true
        }
        this.#published.set(v.key, full)
        if (any) this.#emit('state', { key: v.key, changed })
      }
    }
    for (const [v, names] of this.#paramDirty) {
      const changed = names === 'all' ? 'all' : [...names].flatMap((n) => v.params.get(n) ?? [])
      this.#emit('params', { key: v.key, changed })
    }
    this.#paramDirty.clear()
    for (const m of this.#missionDirty.values()) this.#emit('mission', m)
    this.#missionDirty.clear()
  }

  #playback(e: Entry): PlaybackInfo {
    const p = e.player!
    return { linkId: e.link.id, file: e.file!, start: p.log.start, end: p.log.end, now: p.time, speed: p.speed, playing: p.playing }
  }

  // ---- the methods

  readonly #handlers: Handlers<typeof baseMethods> = {
    'ports.list': () => this.#platform.listSerialPorts(),

    'link.connect': async ({ transport: spec, getParams, readOnly }, ctx) => {
      const transport = this.#platform.createTransport(spec)
      for (const [id, e] of this.#links) {
        if (e.link.transport?.id !== transport.id) continue
        if (e.link.isOpen) throw new LinkError(`${transport.label} is already connected`)
        await this.#remove(id)
      }
      const link = new Link({ id: this.#newId(), label: transport.label, kind: transport.kind, transport, config: this.config, readOnly })
      const e = this.#add(link)
      const progress = (p: Progress) => ctx.progress({ ...p, linkId: link.id })
      try {
        e.log = this.#platform.createLog(this.#logDir)
        if (e.log) {
          recordTlog(link, (r) => e.log?.write(r))
          transport.onData((b) => e.log?.writeRaw(b))
        }
        const connecting = link.connect(ctx.signal, progress)
        this.#emit('link', this.#info(e))
        const v = await connecting
        this.#emit('link', this.#info(e))
        if (getParams) {
          await versionOf(link, v)
          try {
            await this.#loadParams(link, v, ctx.signal, progress)
          } catch (err) {
            // TP closes the link when the person cancels, and keeps it when only the parameters failed
            if (ctx.signal.aborted || e.leaving) throw err
            progress({ percent: -1, text: err instanceof Error ? err.message : String(err) })
          }
          this.#paramDirty.set(v, 'all')
        }
        this.#emit('vehicle', v.info)
        return v.info
      } catch (err) {
        const calledOff = e.leaving
        await this.#remove(link.id)
        throw calledOff ? new CancelledError() : err
      }
    },
    'link.disconnect': ({ linkId }) => this.#remove(linkId),
    'link.list': () => [...this.#links.values()].map((e) => this.#info(e)),
    'vehicle.list': () => [...this.#links.values()].flatMap((e) => e.link.visibleVehicles.map((v) => v.info)),
    'vehicle.state': ({ vehicle }) => snapshot(this.#vehicle(vehicle).state),
    'vehicle.messages': ({ vehicle }) => this.#vehicle(vehicle).messages,
    'vehicle.modes': ({ vehicle }) => [...(getVehicleModes(this.#vehicle(vehicle)) ?? [])],
    'vehicle.select': ({ vehicle }) => {
      const [link, v] = this.#at(vehicle)
      link.selected = v
      this.#selected = vehicle
    },
    'vehicle.command': ({ vehicle, command, params, requireAck }, ctx) =>
      doCommand(...this.#at(vehicle), command, params, { requireAck, signal: ctx.signal }),
    'vehicle.commandInt': ({ vehicle, ...c }, ctx) => doCommandInt(...this.#at(vehicle), c, ctx.signal),
    'vehicle.arm': ({ vehicle, arm: on, force }, ctx) => arm(...this.#at(vehicle), on, force, ctx.signal),
    'vehicle.setMode': ({ vehicle, mode }) => setMode(...this.#at(vehicle), mode),
    'vehicle.setWPCurrent': ({ vehicle, seq }) => setWPCurrent(...this.#at(vehicle), seq),
    'vehicle.guided': ({ vehicle, ...to }, ctx) => guidedTo(...this.#at(vehicle), to, ctx.signal),
    'vehicle.setAlt': ({ vehicle, alt }) => setAlt(...this.#at(vehicle), alt),
    'vehicle.reboot': ({ vehicle, bootloader }) => doCommand(...this.#at(vehicle), MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, [bootloader ? 3 : 1]),
    'vehicle.setOrigin': ({ vehicle, lat, lng, alt }) => {
      const [link, v] = this.#at(vehicle)
      if (!link.isOpen || link.playback) throw new LinkError('Not connected')
      if (link.readOnly) throw new LinkError('This link is read only')
      link.send('SET_GPS_GLOBAL_ORIGIN', { target_system: v.sysid, latitude: Math.trunc(lat * 1e7), longitude: Math.trunc(lng * 1e7), altitude: Math.trunc(alt) * 1000 }, v)
    },
    'vehicle.triggerCamera': ({ vehicle }) => triggerCamera(...this.#at(vehicle)),
    'vehicle.getHome': ({ vehicle }) => getHome(...this.#at(vehicle)),

    'ftp.list': async ({ vehicle, path }, ctx) => (await this.#ftpOf(vehicle).listDirectory(path, ftpOptions(ctx)))
      .map(({ name, fullPath, isDirectory, size, modified }) => ({ name, fullPath, isDirectory, size, modified })),
    'ftp.read': ({ vehicle, path }, ctx) => this.#ftpOf(vehicle).getFile(path, ftpOptions(ctx)),
    'ftp.write': ({ vehicle, path, data }, ctx) => this.#ftpOf(vehicle).uploadFile(path, data, ftpOptions(ctx)),
    'ftp.remove': ({ vehicle, path, directory }, ctx) =>
      directory ? this.#ftpOf(vehicle).removeDirectoryRecursive(path, ftpOptions(ctx)) : this.#ftpOf(vehicle).removeFile(path, ftpOptions(ctx)),
    'ftp.rename': ({ vehicle, from, to }) => this.#ftpOf(vehicle).rename(from, to),
    'ftp.createDirectory': ({ vehicle, path }) => this.#ftpOf(vehicle).createDirectory(path),

    'params.list': ({ vehicle }) => [...this.#vehicle(vehicle).params],
    'params.refresh': async ({ vehicle }, ctx) => {
      const [link, v] = this.#at(vehicle)
      // a connect that leaves the parameters to the background has not waited for it: without it they come one by one, not by MAVFTP
      await versionOf(link, v)
      const list = await this.#loadParams(link, v, ctx.signal, ctx.progress)
      this.#paramDirty.set(v, 'all')
      return list
    },
    'params.read': ({ vehicle, name }) => readParam(...this.#at(vehicle), name),
    'params.write': async ({ vehicle, values }, ctx) => {
      const [link, v] = this.#at(vehicle)
      const out: { name: string; ok: boolean; value?: number; error?: string }[] = []
      for (const [i, { name, value }] of values.entries()) {
        if (ctx.signal.aborted) break
        ctx.progress({ percent: Math.floor((i * 100) / values.length), text: `Writing ${name}` })
        try {
          const p: Param = await writeParam(link, v, name, value)
          out.push({ name, ok: true, value: p.value })
        } catch (err) {
          out.push({ name, ok: false, error: err instanceof Error ? err.message : String(err) })
          if (!link.isOpen) break
        }
      }
      return out
    },

    'mission.items': ({ vehicle, type }) => [...this.#vehicle(vehicle).items(type as MissionType)].map(([seq, item]) => ({ seq, item })).sort((a, b) => a.seq - b.seq),
    'mission.read': ({ vehicle, type }, ctx) => readMission(...this.#at(vehicle), type, ctx.signal, ctx.progress),
    'mission.write': async ({ vehicle, type, items }, ctx) => {
      const [link, v] = this.#at(vehicle)
      await writeMission(link, v, type, items, ctx.signal, ctx.progress)
      this.#emit('mission', { key: v.key, type })
    },
    'mission.clear': async ({ vehicle, type }): Promise<CommandResult> => {
      const [link, v] = this.#at(vehicle)
      const r = await clearMission(link, v, type as MissionType)
      this.#emit('mission', { key: v.key, type })
      return {
        outcome: r === 0 ? 'accepted' : 'rejected', result: r, text: Object.entries(MAV_MISSION_RESULT).find(([, x]) => x === r)?.[0] ?? `${r}`,
      }
    },

    'inspector.rates': ({ vehicle }) => {
      const v = this.#vehicle(vehicle)
      const now = v.link.clock()
      return [...v.rates].map(([msgid, r]) => {
        // one that has stopped comes down with time; TP leaves it at what it last was
        const age = now - r.last, hz = age * r.hz > 2000 ? 1000 / age : r.hz
        return { msgid, name: messageById(msgid)?.name ?? `UNKNOWN_${msgid}`, hz, bps: hz * (r.bytes / r.count), count: r.count }
      })
    },
    'inspector.watch': ({ vehicle, names, hz, watcher }) => {
      if (names.length) this.#watches.set(watcher, { key: vehicle, names: new Set(names), every: 1000 / hz - 1, last: new Map() })
      else this.#watches.delete(watcher)
    },
    'inspector.last': ({ vehicle, msgid }) => this.#vehicle(vehicle).lastFrames.get(msgid)?.data ?? null,

    'playback.open': async ({ file }) => {
      const log = new TlogFile(await this.#platform.readFile(file))
      if (!log.end) throw new LinkError('There are no MAVLink packets in this file')
      for (const [id, e] of this.#links) if (e.player) await this.#remove(id)
      const link = new Link({ id: this.#newId(), label: file.split(/[\\/]/).pop()!, kind: 'file', config: this.config })
      const e = this.#add(link, { file })
      e.player = new TlogPlayer(log, link, () => this.#emit('playback', this.#playback(e)))
      this.#emit('link', this.#info(e))
      return this.#playback(e)
    },
    'playback.set': ({ linkId, playing, speed, seek }) => {
      const e = this.#links.get(linkId)
      if (!e?.player) throw new LinkError('No log is open')
      if (speed !== undefined) e.player.setSpeed(speed)
      if (seek !== undefined) e.player.seek(seek)
      if (playing === true) e.player.play()
      if (playing === false) e.player.pause()
      return this.#playback(e)
    },

    'host.configure': (c) => {
      const k = this.config
      if (c.gcsSysid !== undefined) k.gcsSysid = c.gcsSysid
      if (c.logDir !== undefined) this.#logDir = c.logDir
      if (c.connectTimeout !== undefined) k.connectTimeout = c.connectTimeout
      if (c.useMavFtpParams !== undefined) k.useMavFtpParams = c.useMavFtpParams
      if (c.autoParamCommit !== undefined) k.autoParamCommit = c.autoParamCommit
      if (c.severity !== undefined) k.severity = c.severity
      if (c.noRcReceiver !== undefined) k.noRcReceiver = c.noRcReceiver
      if (c.rates) {
        for (const [n, hz] of Object.entries(c.rates)) if (hz !== undefined) k.rates[n as keyof typeof k.rates] = hz
        for (const { link } of this.#links.values()) if (link.state === 'open') for (const v of link.visibleVehicles) link.requestStreams(v, true)
      }
    },
  }
}

const ftpOptions = (ctx: { signal: AbortSignal; progress(p: { percent: number; text: string }): void }) =>
  ({ signal: ctx.signal, onProgress: (text: string, percent: number) => { ctx.progress({ percent, text }) } })

/** TP waits for AUTOPILOT_VERSION, half a second four times, so that it knows whether the vehicle has MAVFTP. */
async function versionOf(link: Link, v: Vehicle): Promise<void> {
  if (v.capabilities) return
  await link.request<void>({
    what: 'version', timeout: 500, retries: 3,
    send: (n) => void (n && link.send('AUTOPILOT_VERSION_REQUEST', { target_system: v.sysid, target_component: v.compid }, v)),
    expect: (done) => [link.subscribe('AUTOPILOT_VERSION', v, () => queueMicrotask(() => done()))],
  }).catch(() => {})
}
