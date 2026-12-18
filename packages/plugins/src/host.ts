/** The window's side: the plugins, their workers, what they may do and what they added. TP PluginLoader.cs. */
import type { Manifest, Permission, VehicleRef } from './api.ts'
import type { FromPlugin, Kind, ToPlugin } from './protocol.ts'

export interface PluginWorker {
  post(m: ToPlugin): void
  onMessage(cb: (m: FromPlugin) => void): void
  onError(cb: (text: string) => void): void
  terminate(): void
}
export interface PluginFile {
  /** its folder's name, or the bundled one's id */
  id: string
  /** what the worker imports */
  main: string
  manifest: Manifest
}
export type PluginState = 'off' | 'starting' | 'running' | 'declined' | 'failed' | 'not answering'
export interface PluginStatus extends PluginFile { state: PluginState; errors: string[] }
export interface Contribution { plugin: string; kind: Kind; key: string; value: unknown }

/** What each call needs. A name that is not here is no call. */
export const CALLS: Readonly<Record<string, Permission | null>> = {
  send: 'vehicle.send', command: 'vehicle.send', setMode: 'vehicle.send', arm: 'vehicle.send', flyTo: 'vehicle.send',
  getParam: null, setParam: 'params.write', planItems: 'plan', planAdd: 'plan', getSetting: null, setSetting: null,
  message: null, confirm: null, prompt: null, toast: null, speak: null,
}
export interface Services {
  createWorker(file: PluginFile): PluginWorker
  /** `signal`: the plugin was turned off or ended, and what it asked for is not tried again */
  call(plugin: PluginFile, method: string, args: unknown[], signal: AbortSignal): unknown
  /** the messages a plugin wants now; none when it is gone */
  watch(plugin: string, names: string[]): void
  log(plugin: string, text: string): void
  changed(): void
}
const PING = 3000
/** pings in a row without an answer, after which it is stopped */
const PATIENCE = 4
const ERRORS = 50

interface Running { file: PluginFile; worker: PluginWorker; unanswered: number; painting: boolean; over: AbortController; readsCs: boolean; stopped?: () => void }
export class PluginManager {
  readonly status = new Map<string, PluginStatus>()
  readonly contributions = new Map<string, Contribution>()
  readonly pictures = new Map<string, ImageBitmap>()
  readonly #running = new Map<string, Running>()
  readonly #s: Services
  readonly #timer: ReturnType<typeof setInterval>
  #world: { cs: Record<string, unknown>; selected: VehicleRef | undefined; all: VehicleRef[] } = { cs: {}, selected: undefined, all: [] }

  constructor(services: Services) {
    this.#s = services
    this.#timer = setInterval(() => { this.#ping() }, PING)
  }
  /** Starts those that should run and are not, and stops the others. */
  set(files: readonly PluginFile[], on: (f: PluginFile) => boolean): void {
    for (const id of this.status.keys()) {
      if (files.some((f) => f.id === id)) continue
      this.#end(id)
      this.status.delete(id)
    }
    for (const f of files) {
      const s = this.status.get(f.id)
      if (!s) this.status.set(f.id, { ...f, state: 'off', errors: [] })
      if (!on(f)) {
        if (this.#running.has(f.id)) this.stop(f.id)
        else if (s && s.state !== 'off') this.#state(f.id, 'off')
      } else if (!s || s.state === 'off') this.#start(f)
    }
    this.#s.changed()
  }
  #start(file: PluginFile): void {
    let worker: PluginWorker
    try {
      worker = this.#s.createWorker(file)
    } catch (e) {
      this.#error(file.id, String(e))
      return this.#state(file.id, 'failed')
    }
    const r: Running = { file, worker, unanswered: 0, painting: false, over: new AbortController(), readsCs: false }
    this.#running.set(file.id, r)
    this.#state(file.id, 'starting')
    worker.onMessage((m) => { if (this.#running.get(file.id) === r || m.t === 'stopped') this.#take(r, m) })
    worker.onError((text) => {
      if (this.#running.get(file.id) !== r) return
      this.#error(file.id, text)
      this.#end(file.id)
      this.#state(file.id, 'failed')
    })
    worker.post({ t: 'vehicles', selected: this.#world.selected, all: this.#world.all })
    worker.post({ t: 'cs', whole: true, values: this.#world.cs })
    worker.post({ t: 'start', main: file.main, manifest: file.manifest })
  }
  /** TP's Exit, for which it has a second. */
  stop(id: string): void {
    const r = this.#running.get(id)
    this.#forget(id)
    this.#state(id, 'off')
    if (!r) return
    const end = () => {
      clearTimeout(late)
      r.worker.terminate()
    }
    const late = setTimeout(end, 1000)
    r.stopped = end
    r.worker.post({ t: 'stop' })
  }
  #forget(id: string): void {
    this.#running.get(id)?.over.abort()
    this.#running.delete(id)
    for (const [k, c] of this.contributions) if (c.plugin === id) this.contributions.delete(k)
    this.pictures.get(id)?.close()
    this.pictures.delete(id)
    this.#s.watch(id, [])
  }
  #end(id: string): void {
    this.#running.get(id)?.worker.terminate()
    this.#forget(id)
  }
  #state(id: string, state: PluginState): void {
    const s = this.status.get(id)
    if (s) this.status.set(id, { ...s, state })
    this.#s.changed()
  }
  #error(id: string, text: string): void {
    const s = this.status.get(id)
    if (s) this.status.set(id, { ...s, errors: [...s.errors, text].slice(-ERRORS) })
    this.#s.log(id, text)
    this.#s.changed()
  }
  #ping(): void {
    for (const [id, r] of this.#running) {
      if (r.unanswered >= PATIENCE) {
        this.#end(id)
        this.#error(id, `It did not answer for ${(PING * PATIENCE) / 1000} seconds and was stopped.`)
        this.#state(id, 'not answering')
        continue
      }
      r.unanswered++
      r.worker.post({ t: 'ping' })
    }
  }
  #take(r: Running, m: FromPlugin): void {
    const { id } = r.file
    switch (m.t) {
      case 'pong': r.unanswered = 0
        return
      case 'cs':
        r.readsCs = true
        return r.worker.post({ t: 'cs', whole: true, values: this.#world.cs })
      case 'running': return this.#state(id, 'running')
      case 'declined':
        this.#end(id)
        return this.#state(id, 'declined')
      case 'error':
        this.#error(id, m.text)
        if (m.fatal) {
          this.#end(id)
          this.#state(id, 'failed')
        }
        return
      case 'log': return this.#s.log(id, m.text)
      case 'stopped': return r.stopped?.()
      case 'watch':
        if (m.names.length && !r.file.manifest.permissions.includes('vehicle.read')) return this.#error(id, 'Reading messages needs the permission vehicle.read in plugin.json')
        return this.#s.watch(id, m.names)
      case 'painted':
        r.painting = false
        this.pictures.get(id)?.close()
        this.pictures.set(id, m.picture)
        return
      case 'set': {
        const key = `${id}:${m.kind}:${m.key}`
        if (m.value === undefined) this.contributions.delete(key)
        else this.contributions.set(key, { plugin: id, kind: m.kind, key: m.key, value: m.value })
        return this.#s.changed()
      }
      case 'call': {
        const needs = Object.hasOwn(CALLS, m.method) ? CALLS[m.method] : undefined
        const reply = (value: unknown, error?: string) => { if (this.#running.get(id) === r) r.worker.post({ t: 'reply', call: m.call, value, ...(error !== undefined && { error }) }) }
        if (needs === undefined) return reply(undefined, `There is no call ${m.method}`)
        if (needs && !r.file.manifest.permissions.includes(needs)) return reply(undefined, `${m.method} needs the permission ${needs} in plugin.json`)
        void (async () => this.#s.call(r.file, m.method, m.args, r.over.signal))().then((v) => { reply(v) }, (e: unknown) => { reply(undefined, e instanceof Error ? e.message : String(e)) })
      }
    }
  }
  // ---- from the app

  setVehicles(selected: VehicleRef | undefined, all: VehicleRef[]): void {
    this.#world = { ...this.#world, selected, all }
    for (const r of this.#running.values()) r.worker.post({ t: 'vehicles', selected, all })
  }
  /** `values`: those that changed, unless `whole`. Only to those that read it: each message is a copy for its worker. */
  setState(values: Record<string, unknown>, whole: boolean): void {
    this.#world = { ...this.#world, cs: whole ? values : { ...this.#world.cs, ...values } }
    for (const r of this.#running.values()) if (r.readsCs) r.worker.post({ t: 'cs', whole, values })
  }
  message(plugin: string, m: Extract<ToPlugin, { t: 'message' }>): void { this.#running.get(plugin)?.worker.post(m) }
  /** A press on something the plugin added. */
  press(plugin: string, cb: { $cb: number } | undefined, ...args: unknown[]): void {
    if (cb) this.#running.get(plugin)?.worker.post({ t: 'event', cb: cb.$cb, args })
  }
  /** Asks those that draw on the HUD for the next picture. One that is slow is not asked again before it is done. */
  paint(width: number, height: number, dpr: number): void {
    for (const c of this.contributions.values()) {
      const r = c.kind === 'paint' ? this.#running.get(c.plugin) : undefined
      if (!r || r.painting) continue
      r.painting = true
      r.worker.post({ t: 'paint', width, height, dpr })
    }
  }
  close(): void {
    clearInterval(this.#timer)
    for (const id of [...this.#running.keys()]) this.#end(id)
  }
}
