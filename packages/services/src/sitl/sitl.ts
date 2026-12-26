/** Runs ArduPilot's simulator. TP GCSViews/SITL.cs StartSITL, StartSwarmChain and StartSwarmSeperate. */
import type { SitlStatus } from '@tgcs/core/api/services.ts'
import { cameraDefaults, type CameraAtStart } from '@tgcs/core/api/services-camera.ts'
import type { RadioOptions } from '@tgcs/core/propagation/radio-link.ts'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { delimiter, join } from 'node:path'
import type { Fetch } from '../http.ts'
import { Camera } from './camera.ts'
import { copyAircraft, defaultParams, programFor, simulatorImage, type ImageOptions, type Release, type Vehicle } from './images.ts'
import { SimulatedRadio } from './radio.ts'

export interface Wind { speed: number; direction: number; turbulence: number }
export interface Conditions { wind: Wind; logging: boolean }
type Report = (p: { percent: number; text: string }) => void
export interface SitlStart extends Conditions {
  camera?: CameraAtStart | undefined
  vehicle: Vehicle; model: string; lat: number; lng: number; alt: number; heading: number
  /** a name for a folder of its own, where what it saves is apart from the model's */
  folder?: string | undefined
  speedup: number; wipe: boolean; extra: string; release?: Release | undefined; radio?: RadioOptions | undefined
}
export interface SwarmStart extends Conditions { camera?: CameraAtStart | undefined; vehicle: Vehicle; count: number; spacing: number; oneLink: boolean; lat: number; lng: number; heading: number; release?: Release | undefined }

const HOST = '127.0.0.1'
const FIRST_PORT = 5760
/** the latest lines kept of what each prints: TP SITL.Layout.cs MostLines */
const MOST_LINES = 3000
const READY_MS = 30_000
const KILL_MS = 2000
const STATUS_MS = 200

/** TP's cmb_model */
export const MODELS = ['', 'quadplane', 'xplane', 'xplane-heli', 'firefly', '+', 'quad', 'copter', 'x', 'hexa', 'octa', 'tri', 'y6', 'heli', 'heli-dual',
  'heli-compound', 'singlecopter', 'coaxcopter', 'rover', 'crrcsim', 'jsbsim', 'flightaxis', 'gazebo', 'last_letter', 'tracker', 'balloon', 'plane',
  'calibration', 'plane-jet', 'sailboat', 'motorboat', 'morse-rover', 'rover-skid', 'plane-3d']
export const HOME = { name: 'Apollo XI Field', lat: 34.174424, lng: -118.480992, heading: 324 }
/** What TP's four pictures start; vectored is ArduSub's own default. */
const DEFAULT_MODEL: Record<Vehicle, string> = { copter: '+', plane: 'plane', rover: 'rover', sub: 'vectored' }

/** A point some meters along a heading. TP PointLatLngAlt.newpos. */
export function newPos(lat: number, lng: number, bearing: number, distance: number): { lat: number; lng: number } {
  const rad = Math.PI / 180
  const [a, b, d] = [lat * rad, bearing * rad, distance / 6_378_100]
  const to = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(b))
  const east = Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(to))
  return { lat: to / rad, lng: lng + east / rad }
}

/** Words as a shell splits them, with quotes; nothing is expanded. */
export function splitArgs(text: string): string[] {
  return [...text.matchAll(/(?:[^\s"']|"[^"]*"|'[^']*')+/g)].map((m) => m[0].replace(/"([^"]*)"|'([^']*)'/g, (_, a?: string, b?: string) => a ?? b ?? ''))
}

/** TP BuildHomeLocation: the altitude to two decimals at most. */
const homeText = (lat: number, lng: number, alt: number, heading: number): string => `${lat},${lng},${Math.round(alt * 100) / 100},${Math.trunc(heading)}`

/** The defaults files' names and texts, in order: the vehicle's, the wind, and one that has it write no logs. TP SITL.Layout.cs Defaults. */
export const defaultFiles = (vehicle: string, { wind, logging }: Conditions): [name: string, text: string][] => [
  ...(vehicle ? [['defaults.parm', vehicle]] as [string, string][] : []),
  ['wind.parm', `SIM_WIND_SPD ${wind.speed}\nSIM_WIND_DIR ${wind.direction}\nSIM_WIND_TURB ${wind.turbulence}\n`],
  ...(logging ? [] : [['nolog.parm', 'LOG_BACKEND_TYPE 0\n']] as [string, string][]),
]
/** TP's arguments for one vehicle. `defaults`: the files' names. */
export function sitlArgs(o: Omit<SitlStart, keyof Conditions | 'camera' | 'radio'>, instance: number, defaults: readonly string[]): string[] {
  return [`-M${o.model}`, `-O${homeText(o.lat, o.lng, o.alt, o.heading)}`, `-s${o.speedup}`, ...(instance ? ['--instance', String(instance)] : []),
    '--serial0', 'tcp:0', ...(defaults.length ? ['--defaults', defaults.join(',')] : []), ...splitArgs(o.extra), ...(o.wipe ? ['--wipe'] : [])]
}
/** TP's arguments for vehicle `index` of a swarm. The last one is the end of the chain. */
export function swarmArgs(o: Pick<SwarmStart, 'vehicle' | 'count' | 'oneLink'>, index: number, first: number, home: string, defaults: readonly string[]): string[] {
  const instance = first + index
  return ['--defaults', [...defaults, 'identity.parm'].join(','), `-M${DEFAULT_MODEL[o.vehicle]}`, '-s1', '--home', home,
    '--instance', String(instance), '--serial0', 'tcp:0',
    // the next vehicle's SERIAL1
    ...(o.oneLink && index < o.count - 1 ? ['--serial2', `tcpclient:${HOST}:${FIRST_PORT + 12 + 10 * instance}`] : [])]
}
export const identity = (sysid: number): string => `SERIAL0_PROTOCOL=2
SERIAL1_PROTOCOL=2
SYSID_THISMAV=${sysid}
MAV_SYSID=${sysid}
SIM_TERRAIN=0
TERRAIN_ENABLE=0
SCHED_LOOP_RATE=50
SIM_RATE_HZ=400
SIM_DRIFT_SPEED=0
SIM_DRIFT_TIME=0
`

/** `untold`: how many of the last lines no event has told yet */
interface Printed { lines: string[]; untold: number }
interface Vehicle1 { instance: number; sysid: number; child: ChildProcess; ready: boolean; exited: Promise<void>; printed: Printed; camera: Camera; radio?: SimulatedRadio }

const isFree = (port: number, host: string): Promise<boolean> => new Promise((resolve) => {
  const s = createServer()
  s.once('error', () => resolve(false))
  s.listen(port, host, () => s.close(() => resolve(true)))
})
/** Both ways something else can hold a port: for this computer only, or for all its addresses. */
const portFree = async (port: number): Promise<boolean> => (await isFree(port, '0.0.0.0')) && (await isFree(port, HOST))

/**
 * Has it say where the vehicle is on every step, for its camera (flightgear.ts): it costs nothing that can be measured. Builds
 * from before that was an option say so always, and won't start with an option they don't know.
 */
const fgview = async (image: string): Promise<string[]> => ((await readFile(image).catch(() => Buffer.alloc(0))).includes('enable-fgview') ? ['--enable-fgview'] : [])

export class Sitl {
  ownDir: string | undefined
  offline = false
  readonly #dir: string
  readonly #fetch: Fetch
  readonly #emit: (s: SitlStatus) => void
  readonly #altitude: (lat: number, lng: number) => Promise<number>
  readonly #bundled: string | undefined
  #running: Vehicle1[] = []
  #what: { vehicle: Vehicle; model: string } | undefined
  /** another with each start and stop */
  #run = 0
  /** by the vehicle's number in a swarm, 0 for one alone */
  readonly #printed = new Map<number, Printed>()
  #told = true
  #starting: AbortController | undefined
  /** One start or stop at a time: a second one waits for the first to leave nothing half done. */
  #queue: Promise<unknown> = Promise.resolve()
  readonly #onExit = () => this.#running.forEach((v) => v.child.kill('SIGKILL'))

  constructor(dir: string, fetch: Fetch, altitude: (lat: number, lng: number) => Promise<number>, emit: (s: SitlStatus) => void, bundled?: string) {
    this.#dir = dir
    this.#fetch = fetch
    this.#altitude = altitude
    this.#emit = emit
    this.#bundled = bundled
  }

  /** With all that is kept of what they printed. The lines no event has told are told first, so that none is told after this. */
  status(): SitlStatus {
    this.#tell()
    return this.#status(({ lines }) => [...lines])
  }
  #tell(): void {
    this.#emit(this.#status(({ lines, untold }) => lines.slice(lines.length - Math.min(untold, lines.length))))
    for (const p of this.#printed.values()) p.untold = 0
  }
  #status(linesOf: (p: Printed) => string[]): SitlStatus {
    return {
      run: this.#run, running: this.#running.length > 0, ...this.#what,
      printed: [...this.#printed].map(([vehicle, p]) => ({ vehicle, lines: linesOf(p) })).filter((p) => p.lines.length > 0),
      instances: this.#running.map((v) => ({ instance: v.instance, port: FIRST_PORT + 10 * v.instance, sysid: v.sysid, running: v.ready, camera: v.camera.status })),
    }
  }

  start(o: SitlStart, signal: AbortSignal, report: Report): Promise<{ host: string; port: number; radio?: number }> {
    // the model names a folder
    if (!/^[\w+.:-]*$/.test(o.model) || o.model.startsWith('.')) return Promise.reject(new Error(`Invalid model ${o.model}`))
    const run = { ...o, model: o.model || DEFAULT_MODEL[o.vehicle] }
    return this.#exclusive(signal, async (abort) => {
      const { image, defaults, options } = await this.#prepare(run.vehicle, run.model, run.release ?? 'DEV', abort, report)
      const instance = await this.#freeInstances(1)
      const cwd = join(this.#dir, run.folder ?? run.model.replaceAll(':', '_'))
      await mkdir(cwd, { recursive: true })
      const files = defaultFiles(defaults, run)
      for (const [name, text] of files) await writeFile(join(cwd, name), text)
      const args = sitlArgs(run, instance, files.map(([name]) => name))
      if (run.model.startsWith('jsbsim') && !args.includes('--autotest-dir') && (await copyAircraft(run.model, cwd, options))) args.push('--autotest-dir', '.')
      this.#what = { vehicle: run.vehicle, model: run.model }
      report({ percent: -1, text: 'Starting the simulator' })
      args.push(...await fgview(image))
      const v = this.#spawn(image, args, cwd, instance, 1, 0, run, run)
      await Promise.all([this.#ready(v, abort), this.#film(v, run.camera)])
      const port = FIRST_PORT + 10 * instance
      if (run.radio) v.radio = await SimulatedRadio.open(port, run, run.radio)
      // whoever started it knows of its camera before the answer
      this.#tell()
      return { host: HOST, port, ...(v.radio && { radio: v.radio.port }) }
    })
  }

  startSwarm(o: SwarmStart, signal: AbortSignal, report: Report): Promise<{ host: string; ports: number[] }> {
    const model = DEFAULT_MODEL[o.vehicle]
    return this.#exclusive(signal, async (abort) => {
      const { image, defaults } = await this.#prepare(o.vehicle, model, o.release ?? 'DEV', abort, report)
      const first = await this.#freeInstances(o.count)
      this.#what = { vehicle: o.vehicle, model }
      const files = defaultFiles(defaults, o), names = files.map(([name]) => name), view = await fgview(image)
      // from the far end of the chain, so that each finds the next one listening
      for (let i = o.count - 1; i >= 0; i--) {
        abort.throwIfAborted()
        report({ percent: ((o.count - 1 - i) * 100) / o.count, text: `Starting vehicle ${i + 1}` })
        const at = newPos(o.lat, o.lng, o.heading, i * o.spacing)
        const cwd = join(this.#dir, `${model}${i + 1}`)
        await mkdir(cwd, { recursive: true })
        for (const [name, text] of files) await writeFile(join(cwd, name), text)
        await writeFile(join(cwd, 'identity.parm'), identity(i + 1))
        const alt = await this.#altitude(at.lat, at.lng), home = homeText(at.lat, at.lng, alt, o.heading)
        const camera = { ...(o.camera ?? { on: false, ...cameraDefaults }) }
        camera.port = Math.min(camera.port + i, 65_535)
        const v = this.#spawn(image, [...swarmArgs(o, i, first, home, names), ...view], cwd, first + i, i + 1, i + 1, { ...at, alt, heading: o.heading }, { wind: o.wind, camera })
        await Promise.all([this.#ready(v, abort), this.#film(v, camera)])
      }
      const ports = this.#running.map((v) => FIRST_PORT + 10 * v.instance).sort((a, b) => a - b)
      return { host: HOST, ports: o.oneLink ? ports.slice(0, 1) : ports }
    })
  }

  /** The camera of a vehicle that runs. */
  camera(instance: number): Camera {
    const v = this.#running.find((r) => r.instance === instance)
    if (!v) throw new Error('That simulator has ended')
    return v.camera
  }
  /** Its camera, where it is on from the start. The vehicle flies without one that won't: its status says why. */
  async #film(v: Vehicle1, camera: CameraAtStart | undefined): Promise<void> {
    if (camera?.on) await v.camera.set({ on: true }).catch(() => undefined)
  }

  stop(): Promise<void> {
    this.#starting?.abort(new Error('SITL was stopped'))
    const run = this.#queue.then(async () => {
      await this.#kill()
      this.#clear()
    })
    this.#queue = run.catch(() => undefined)
    return run
  }

  #exclusive<T>(signal: AbortSignal, work: (abort: AbortSignal) => Promise<T>): Promise<T> {
    const run = this.#queue.then(async () => {
      const starting = new AbortController()
      this.#starting = starting
      const abort = AbortSignal.any([signal, starting.signal])
      try {
        abort.throwIfAborted()
        await this.#kill()
        this.#clear()
        return await work(abort)
      } catch (e) {
        await this.#kill()
        // what one that would not start printed stays to be read
        if (abort.aborted) this.#clear()
        throw e
      } finally {
        this.#starting = undefined
      }
    })
    this.#queue = run.catch(() => undefined)
    return run
  }

  async #prepare(vehicle: Vehicle, model: string, release: Release, signal: AbortSignal, progress: Report): Promise<{ image: string; defaults: string; options: ImageOptions }> {
    const o: ImageOptions = {
      fetch: this.#fetch, dir: this.#dir, own: this.ownDir || process.env['TGCS_SITL_DIR'] || undefined, bundled: this.#bundled, offline: this.offline,
      platform: process.platform, arch: process.arch, signal, progress,
    }
    const kind = await programFor(vehicle, model, o)
    const image = await simulatorImage(kind, release, o)
    return { image, defaults: await defaultParams(kind, model, o, image), options: o }
  }

  /** The first of `count` instances in a row whose ports nothing else has: someone may be running their own SITL. */
  async #freeInstances(count: number): Promise<number> {
    let run = 0
    for (let i = 0; i < 200; i++) {
      const port = FIRST_PORT + 10 * i
      const free = (await portFree(port)) && (await portFree(port + 2)) && (await portFree(port + 3))
      run = free ? run + 1 : 0
      if (run === count) return i - count + 1
    }
    throw new Error('No free ports for SITL')
  }

  #spawn(image: string, args: string[], cwd: string, instance: number, sysid: number, vehicle: number,
    home: { lat: number; lng: number; alt: number; heading: number }, { wind, camera }: Pick<SitlStart, 'wind' | 'camera'>): Vehicle1 {
    const path = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
    const child = spawn(image, args, {
      cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      env: { ...process.env, [path]: [this.#dir, cwd, process.env[path]].filter(Boolean).join(delimiter), HOME: cwd },
    })
    const printed: Printed = { lines: [], untold: 0 }
    this.#printed.set(vehicle, printed)
    this.#print(printed, `${image} ${args.join(' ')}`)
    const { on: _, ...options } = camera ?? { on: false, ...cameraDefaults }
    const v: Vehicle1 = {
      instance, sysid, child, ready: false, printed,
      camera: new Camera(instance, options, { home: { lat: home.lat, lng: home.lng, alt: home.alt, heading: home.heading }, wind }, portFree, () => this.#changed()),
      exited: new Promise((resolve) => {
        child.once('error', (e) => {
          this.#print(printed, e.message)
          resolve()
        })
        child.once('close', (code, sig) => {
          this.#print(printed, `Exited, ${sig ?? `code ${code}`}`)
          resolve()
        })
      }),
    }
    if (!this.#running.length) process.on('exit', this.#onExit)
    this.#running.push(v)
    void v.exited.then(() => {
      this.#running = this.#running.filter((r) => r !== v)
      if (!this.#running.length) process.off('exit', this.#onExit)
      void v.camera.close()
      void v.radio?.close()
      this.#changed()
    })
    for (const stream of [child.stdout!, child.stderr!]) {
      let part = ''
      stream.setEncoding('utf8').on('data', (text: string) => {
        const lines = (part + text).split(/\r?\n/)
        part = lines.pop()!.slice(-4096)
        for (const line of lines) {
          this.#print(printed, line)
          if (/SERIAL0 on TCP port/i.test(line)) v.ready = true
        }
      })
    }
    this.#changed()
    return v
  }

  /** Waits until a vehicle takes connections. TP waits two seconds and tries. */
  async #ready(v: Vehicle1, signal: AbortSignal): Promise<void> {
    let gone = false
    void v.exited.then(() => (gone = true))
    const until = Date.now() + READY_MS
    for (let i = 1; !v.ready; i++) {
      signal.throwIfAborted()
      if (gone) throw new Error(`SITL did not start: ${v.printed.lines.slice(-4, -1).join(' ') || 'it ended at once'}`)
      if (Date.now() > until) throw new Error('SITL did not start in 30 seconds')
      await new Promise((r) => setTimeout(r, 50))
      // builds that don't say so; looking doesn't use up the one connection it takes
      if (i % 20 === 0 && !(await portFree(FIRST_PORT + 10 * v.instance))) v.ready = true
    }
    this.#tell()
  }

  async #kill(): Promise<void> {
    await Promise.all(this.#running.map(async (v) => {
      v.child.kill()
      const force = setTimeout(() => v.child.kill('SIGKILL'), KILL_MS)
      await v.exited
      clearTimeout(force)
    }))
  }

  #print(to: Printed, line: string): void {
    to.lines.push(line)
    to.untold++
    if (to.lines.length > MOST_LINES) to.lines.splice(0, to.lines.length - MOST_LINES)
    this.#changed()
  }
  #clear(): void {
    this.#run++
    this.#printed.clear()
    this.#changed()
  }
  #changed(): void {
    if (!this.#told) return
    this.#told = false
    setTimeout(() => {
      this.#told = true
      this.#tell()
    }, STATUS_MS).unref()
  }
}
