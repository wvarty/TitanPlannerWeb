/** The plugin's side: its host, its life and its loop. TP PluginLoader.cs and MainV2.cs PluginThread. */
import type { Control, MapMenuItem, MenuItem, Message, Off, Panel, Plugin, PluginHost, VehicleRef } from './api.ts'
import type { Callback, FromPlugin, Kind, ToPlugin } from './protocol.ts'

export interface Surroundings {
  post(m: FromPlugin, transfer?: Transferable[]): void
  /** the plugin's module */
  load(main: string): Promise<{ default?: Plugin }>
  /** nothing where there is none to draw on, as in the tests */
  canvas?(width: number, height: number): OffscreenCanvas
}
const textOf = (e: unknown): string => (e instanceof Error ? e.stack?.includes(e.message) ? e.stack : `${e.name}: ${e.message}` : String(e))

export function startRuntime({ post, load, canvas }: Surroundings): (m: ToPlugin) => void {
  let next = 1
  const callbacks = new Map<number, (...a: never[]) => unknown>()
  const owned = new Map<string, number[]>()
  const calls = new Map<number, { resolve(v: never): void; reject(e: Error): void }>()
  const subscriptions = new Set<{ names: ReadonlySet<string>; cb: (m: Message) => void }>()
  const vehicleListeners = new Set<(v: VehicleRef | undefined) => void>()
  const painters = new Set<Parameters<PluginHost['hud']['onPaint']>[0]>()
  const cs: Record<string, unknown> = {}
  let vehicle: VehicleRef | undefined
  let vehicles: VehicleRef[] = []
  let plugin: Plugin | undefined
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  let wanted = false
  const want = () => {
    if (wanted) return
    wanted = true
    post({ t: 'cs' })
  }
  const fail = (e: unknown, fatal = false) => { post({ t: 'error', text: textOf(e), fatal }) }
  /** Runs a function of the plugin; what goes wrong in it is told, and the plugin goes on, as in TP. */
  const guard = async (f: () => unknown): Promise<void> => {
    try {
      await f()
    } catch (e) {
      fail(e)
    }
  }
  const call = <T>(method: string, ...args: unknown[]): Promise<T> => new Promise<T>((resolve, reject) => {
    const id = next++
    calls.set(id, { resolve, reject })
    post({ t: 'call', call: id, method, args })
  })
  /** Puts something into the interface. Its functions stay here, under numbers. */
  const set = (kind: Kind, key: string, value: unknown): void => {
    const at = `${kind}:${key}`
    const old = owned.get(at) ?? []
    const mine: number[] = []
    const strip = (v: unknown): unknown => {
      if (typeof v === 'function') {
        const id = next++
        callbacks.set(id, v as () => void)
        mine.push(id)
        return { $cb: id } satisfies Callback
      }
      if (Array.isArray(v)) return v.map(strip)
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, strip(x)]))
      return v
    }
    const sent = strip(value)
    if (value === undefined) owned.delete(at)
    else owned.set(at, mine)
    post({ t: 'set', kind, key, value: sent })
    // a press that is on its way still finds the function it was meant for
    if (old.length) setTimeout(() => { for (const id of old) callbacks.delete(id) }, 1000)
  }
  const add = (kind: Kind, key: string, value: unknown): Off => {
    set(kind, key, value)
    return () => { set(kind, key, undefined) }
  }
  const panel = (kind: 'tab' | 'page', id: string, value: unknown): Panel => {
    set(kind, id, value)
    return {
      set: (controls: Control[]) => { set('panel', `${kind}:${id}`, controls) },
      remove: () => {
        set('panel', `${kind}:${id}`, undefined)
        set(kind, id, undefined)
      },
    }
  }
  const watch = () => { post({ t: 'watch', names: [...new Set([...subscriptions].flatMap((s) => [...s.names]))] }) }
  const menu = (kind: Kind) => (item: MenuItem | MapMenuItem): Off => add(kind, item.label, item)

  const host: PluginHost = {
    // TP's plugins read MainV2.comPort.MAV.cs when they want it: one that never does is not sent every change
    cs: new Proxy(cs, { get: (o, k) => { want(); return Reflect.get(o, k) }, has: (o, k) => { want(); return Reflect.has(o, k) }, ownKeys: (o) => { want(); return Reflect.ownKeys(o) } }),
    get vehicle() { return vehicle },
    get vehicles() { return vehicles },
    onVehicle(cb) {
      vehicleListeners.add(cb)
      return () => { vehicleListeners.delete(cb) }
    },
    mavlink: {
      subscribe(names, cb) {
        const s = { names: new Set(names), cb }
        subscriptions.add(s)
        watch()
        return () => { if (subscriptions.delete(s)) watch() }
      },
      send: (name, fields, v) => call('send', name, fields, v?.key),
      command: (command, params = [], v) => call('command', command, params, v?.key),
      setMode: (mode, v) => call('setMode', mode, v?.key),
      arm: (on, o = {}) => call('arm', on, o.force === true, o.vehicle?.key),
      flyTo: (at, alt, v) => call('flyTo', at, alt, v?.key),
    },
    params: { get: (name) => call('getParam', name), set: (name, value) => call('setParam', name, value) },
    plan: { items: () => call('planItems'), add: (items, at) => call('planAdd', items, at) },
    settings: { get: (key) => call('getSetting', key), set: (key, value) => call('setSetting', key, value) },
    ui: {
      addAction: (label, run) => add('action', label, { label, onSelect: run }),
      addMapMenu: menu('mapMenu'), addHudMenu: menu('hudMenu'), addPlanMenu: menu('planMenu'),
      addTab: (id, title) => panel('tab', id, { title }),
      addPage: (screen, id, title, needs = 'vehicle') => panel('page', id, { screen, title, needs }),
      addShortcut: (keys, description, run) => add('shortcut', keys, { keys, description, onSelect: run }),
      message: (title, text) => call('message', title, text),
      confirm: (title, text, action) => call('confirm', title, text, action),
      prompt: (title, label, value) => call('prompt', title, label, value),
      toast: (title, text, tone) => { void call('toast', title, text, tone) },
      speak: (text) => { void call('speak', text) },
    },
    map: { setLayer: (id, data) => { set('layer', id, data) }, setMarkers: (id, markers) => { set('markers', id, markers.length ? markers : undefined) } },
    hud: {
      onPaint(draw) {
        painters.add(draw)
        set('paint', 'hud', true)
        return () => {
          painters.delete(draw)
          if (!painters.size) set('paint', 'hud', undefined)
        }
      },
      hide: (parts) => { set('hide', 'hud', parts.length ? parts : undefined) },
      setIcon: (slot, icon) => { set('icon', slot, icon) },
    },
    log: (...what) => { post({ t: 'log', text: what.map((w) => (typeof w === 'string' ? w : w instanceof Error ? textOf(w) : JSON.stringify(w, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)))).join(' ') }) },
  }

  const loop = async () => {
    const started = Date.now()
    const p = plugin!
    await guard(() => p.loop!(host))
    const rate = Math.min(100, p.loopRateHz ?? 0)
    if (!stopped && rate > 0) timer = setTimeout(() => void loop(), Math.max(0, 1000 / rate - (Date.now() - started)))
  }
  const start = async (main: string) => {
    try {
      plugin = (await load(main)).default
      if (!plugin || typeof plugin !== 'object') throw new Error(`${main} has no default export that is a plugin`)
      if (await plugin.init?.(host) === false || await plugin.loaded?.(host) === false) return void post({ t: 'declined' })
    } catch (e) {
      return fail(e, true)
    }
    post({ t: 'running' })
    if (plugin.loop && (plugin.loopRateHz ?? 0) > 0 && !stopped) void loop()
  }
  const paint = async ({ width, height, dpr }: { width: number; height: number; dpr: number }) => {
    if (!canvas || !painters.size) return
    const c = canvas(Math.max(1, Math.round(width * dpr)), Math.max(1, Math.round(height * dpr)))
    const ctx = c.getContext('2d')!
    for (const draw of painters) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.save()
      await guard(() => draw(ctx, width, height))
      ctx.restore()
    }
    const picture = c.transferToImageBitmap()
    post({ t: 'painted', picture }, [picture])
  }

  return (m) => {
    switch (m.t) {
      case 'start': return void start(m.main)
      case 'event': return void guard(() => callbacks.get(m.cb)?.(...(m.args as never[])))
      case 'cs':
        if (m.whole) for (const k of Object.keys(cs)) delete cs[k]
        Object.assign(cs, m.values)
        return
      case 'vehicles': {
        const changed = vehicle?.key !== m.selected?.key
        vehicle = m.selected
        vehicles = m.all
        if (changed) for (const cb of vehicleListeners) void guard(() => { cb(vehicle) })
        return
      }
      case 'message': for (const s of subscriptions) if (s.names.has(m.name)) void guard(() => { s.cb({ name: m.name, vehicle: m.vehicle, time: m.time, data: m.data }) })
        return
      case 'reply': {
        const c = calls.get(m.call)
        calls.delete(m.call)
        if (m.error === undefined) c?.resolve(m.value as never)
        else c?.reject(new Error(m.error))
        return
      }
      case 'paint': return void paint(m)
      case 'ping': return post({ t: 'pong' })
      case 'stop':
        stopped = true
        clearTimeout(timer)
        return void guard(() => plugin?.exit?.(host)).then(() => { post({ t: 'stopped' }) })
    }
  }
}
