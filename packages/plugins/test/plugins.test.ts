/** The host, the runtime and the plugins that come with the app, with a channel in place of the worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { manifest, type Plugin } from '../src/api.ts'
import { generatorPanel } from '../src/bundled/generator.ts'
import { readList, writeList } from '../src/bundled/hud-items.ts'
import { bundled } from '../src/bundled/index.ts'
import { Latency } from '../src/bundled/latency.ts'
import { rainbow } from '../src/bundled/leds.ts'
import { sources } from '../src/bundled/positions.ts'
import { PluginManager, type PluginFile } from '../src/host.ts'
import { startRuntime } from '../src/runtime.ts'
import type { FromPlugin, Kind } from '../src/protocol.ts'

const VEHICLE = { key: 'L1/1/1', sysid: 1, compid: 1, firmware: 'ArduCopter2' }, SECOND = { key: 'L1/2/1', sysid: 2, compid: 1, firmware: 'ArduCopter2' }
const tick = () => vi.advanceTimersByTimeAsync(20)
let calls: [string, string, unknown[]][], logs: string[], watched: Record<string, string[]>, answers: Record<string, unknown>, hung: Set<string>, ended: string[], signals: AbortSignal[]
let manager: PluginManager
const modules = new Map<string, Plugin>()
const file = (id: string, plugin: Plugin, permissions: string[] = []): PluginFile => {
  modules.set(id, plugin)
  return { id, main: id, manifest: manifest.parse({ name: id, permissions }) }
}
const own = (id: string): PluginFile => {
  const b = bundled.find((x) => x.id === id)!
  modules.set(id, b.plugin)
  return { id, main: id, manifest: b.manifest }
}
beforeEach(() => {
  vi.useFakeTimers()
  calls = []; logs = []; watched = {}; answers = { confirm: true }; hung = new Set(); ended = []; signals = []
  manager = new PluginManager({
    createWorker: (f) => {
      let out: (m: FromPlugin) => void = () => undefined
      let alive = true
      const take = startRuntime({ post: (m) => { if (!hung.has(f.id)) queueMicrotask(() => { if (alive) out(structuredClone(m)) }) }, load: (main) => modules.has(main) ? Promise.resolve({ default: modules.get(main)! }) : Promise.reject(new Error(`no ${main}`)) })
      return { post: (m) => { const c = structuredClone(m); queueMicrotask(() => { if (alive) take(c) }) }, onMessage: (cb) => { out = cb }, onError: () => undefined, terminate: () => { alive = false; ended.push(f.id) } }
    },
    call: (f, method, args, signal) => { calls.push([f.id, method, args]); signals.push(signal); const a = answers[method]; return typeof a === 'function' ? (a as (...x: unknown[]) => unknown)(...args) : a },
    watch: (id, names) => { watched[id] = names }, log: (_, t) => { logs.push(t) }, changed: () => undefined,
  })
  manager.setVehicles(VEHICLE, [VEHICLE, SECOND])
})
afterEach(() => {
  manager.close()
  vi.useRealTimers()
})
const added = (kind: Kind) => [...manager.contributions.values()].filter((c) => c.kind === kind)
interface Item { label: string; checked?: boolean; onSelect?: { $cb: number }; items?: Item[] }
async function choose(kind: Kind, path: string[], ...args: unknown[]): Promise<void> {
  const c = added(kind).find((x) => x.key === path[0])!
  let item = c.value as Item
  for (const p of path.slice(1)) item = item.items!.find((i) => i.label === p)!
  manager.press(c.plugin, item.onSelect, ...args)
  await tick()
}

describe('the life of a plugin (TP Plugin.cs)', () => {
  it('Init, Loaded, Loop at its rate, Exit', async () => {
    const seen: string[] = []
    const f = file('life', { init: () => void seen.push('init'), loaded: () => void seen.push('loaded'), loopRateHz: 10, loop: () => void seen.push('loop'), exit: () => void seen.push('exit') })
    manager.set([f], () => true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(seen.slice(0, 3)).toEqual(['init', 'loaded', 'loop'])
    expect(seen.filter((s) => s === 'loop').length).toBeGreaterThanOrEqual(9)
    expect(seen.filter((s) => s === 'loop').length).toBeLessThanOrEqual(11)
    expect(manager.status.get('life')!.state).toBe('running')
    manager.set([f], () => false)
    await tick()
    const n = seen.length
    expect(seen.at(-1)).toBe('exit')
    await vi.advanceTimersByTimeAsync(2000)
    expect(seen.length).toBe(n)
    expect(ended).toEqual(['life'])
    expect(manager.status.get('life')!.state).toBe('off')
  })
  it('one whose Init says false is not loaded', async () => {
    const loaded = vi.fn()
    manager.set([file('no', { init: () => false, loaded })], () => true)
    await tick()
    expect(manager.status.get('no')!.state).toBe('declined')
    expect(loaded).not.toHaveBeenCalled()
  })
  it('one that fails to load is told, and the others run', async () => {
    manager.set([{ id: 'gone', main: 'nowhere', manifest: manifest.parse({ name: 'gone' }) }, file('bad', { init: () => { throw new Error('oops') } }), file('good', {})], () => true)
    await tick()
    expect([...manager.status.values()].map((s) => [s.id, s.state])).toEqual([['gone', 'failed'], ['bad', 'failed'], ['good', 'running']])
    expect(manager.status.get('bad')!.errors[0]).toContain('oops')
  })
  it('an error in Loop is told and the loop goes on', async () => {
    let n = 0
    manager.set([file('loop', { loopRateHz: 10, loop: () => { if (++n === 2) throw new Error('second') } })], () => true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(n).toBeGreaterThan(5)
    expect(manager.status.get('loop')!.errors).toHaveLength(1)
  })
  it('one that hangs is stopped and what it added goes', async () => {
    manager.set([file('hang', { loaded: (h) => void h.ui.addAction('Do', () => undefined) }), file('other', { loaded: (h) => void h.ui.addAction('Other', () => undefined) })], () => true)
    await tick()
    expect(added('action')).toHaveLength(2)
    hung.add('hang')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(manager.status.get('hang')!.state).toBe('not answering')
    expect(added('action').map((c) => c.key)).toEqual(['Other'])
    expect(manager.status.get('other')!.state).toBe('running')
  })
})
it('what a plugin asked for is given up when it is turned off, or ended because it hangs', async () => {
  answers = { arm: () => new Promise(() => undefined) }
  const files = ['off', 'hang'].map((id) => file(id, { loaded: (h) => void h.mavlink.arm(true) }, ['vehicle.send']))
  manager.set(files, () => true)
  await tick()
  expect(signals.map((s) => s.aborted)).toEqual([false, false])
  manager.set(files, (f) => f.id !== 'off')
  expect(signals.map((s) => s.aborted)).toEqual([true, false])
  hung.add('hang')
  await vi.advanceTimersByTimeAsync(20_000)
  expect(signals.map((s) => s.aborted)).toEqual([true, true])
})
describe('permissions', () => {
  it('a call without its permission never reaches the app', async () => {
    const errors: string[] = []
    const tries: Plugin = { loaded: async (h) => {
      for (const f of [() => h.mavlink.arm(true), () => h.mavlink.command(400), () => h.mavlink.send('HEARTBEAT', {}), () => h.mavlink.setMode('RTL'), () => h.mavlink.flyTo({ lat: 1, lng: 1 }, 5), () => h.params.set('X', 1), () => h.plan.items(), () => h.plan.add([])]) await f().catch((e: Error) => errors.push(e.message))
      h.mavlink.subscribe(['HEARTBEAT'], () => undefined)
    } }
    manager.set([file('sneaky', tries)], () => true)
    await tick()
    expect(errors).toHaveLength(8)
    expect(errors.every((e) => e.includes('needs the permission'))).toBe(true)
    expect(calls).toEqual([])
    expect(watched['sneaky']).toBeUndefined()
    expect(manager.status.get('sneaky')!.errors[0]).toContain('vehicle.read')
  })
  it('plugin.json is checked', () => {
    expect(manifest.safeParse({ name: 'x', permissions: ['everything'] }).success).toBe(false)
    expect(manifest.safeParse({ name: 'x', main: '../../a.js' }).success).toBe(false)
    expect(manifest.safeParse({ name: 'x', main: '/a.js' }).success).toBe(false)
    expect(manifest.parse({ name: 'x' })).toMatchObject({ main: 'index.js', permissions: [], settings: [] })
  })
})
describe('the plugins that come with the app', () => {
  it('all load without an error, and send nothing by themselves, whatever comes from the vehicle', async () => {
    const files = bundled.map((b) => own(b.id))
    manager.set(files, () => true)
    await vi.advanceTimersByTimeAsync(3000)
    expect([...manager.status.values()].map((s) => [s.id, s.state, s.errors])).toEqual(files.map((f) => [f.id, 'running', []]))
    // a minute of what a flying vehicle says, to each that asked for it
    const said = { SYSTEM_TIME: { time_unix_usec: 1.7e15, time_boot_ms: 1000 }, GENERATOR_STATUS: { status: 0, rpm: 3000 }, GLOBAL_POSITION_INT: { lat: -353e6, lon: 1491e6, time_boot_ms: 1000 }, GPS_RAW_INT: { lat: -353e6, lon: 1491e6 }, AHRS2: { lat: -353e6, lng: 1491e6 }, HEARTBEAT: { base_mode: 209, custom_mode: 3 }, TIMESYNC: { tc1: 1, ts1: 2 } }
    for (let s = 0; s < 60; s++) {
      manager.setState({ alt: s, armed: true, mode: 'Auto' }, false)
      for (const [id, names] of Object.entries(watched)) for (const name of names) manager.message(id, { t: 'message', name, vehicle: VEHICLE, time: s * 1000, data: (said as Record<string, object>)[name] ?? {} })
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect(calls.filter(([, m]) => !['getSetting', 'getParam'].includes(m))).toEqual([])
  })
  it('on a fresh install those run that TP ships or has made its own; the ports of upstream\u2019s examples wait to be turned on', () => {
    expect(bundled.filter((b) => !b.optIn).map((b) => b.id)).toEqual(['generator', 'hud-items', 'shortcuts'])
    expect(bundled.filter((b) => b.optIn).map((b) => b.id)).toEqual(['watch-button', 'latency', 'leds', 'mass', 'positions', 'fix-mission'])
  })
  it('state goes only to those that read it', async () => {
    const posts: string[] = []
    const reader = file('reader', { loaded: (h) => void h.log(String(h.cs['alt'])) }), quiet = file('quiet', {})
    const m = new PluginManager({ createWorker: (f) => { const w = { post: (x: { t: string }) => { if (x.t === 'cs') posts.push(f.id) }, onMessage: (cb: (x: FromPlugin) => void) => { if (f.id === 'reader') queueMicrotask(() => cb({ t: 'cs' })) }, onError: () => undefined, terminate: () => undefined }; return w as never }, call: () => undefined, watch: () => undefined, log: () => undefined, changed: () => undefined })
    m.set([reader, quiet], () => true)
    await tick()
    posts.length = 0
    for (let i = 0; i < 5; i++) m.setState({ alt: i }, false)
    expect(posts).toEqual(Array(5).fill('reader'))
    m.close()
  })
  it('Mass asks first, reaches every vehicle, and tells each answer', async () => {
    manager.set([own('mass')], () => true)
    await tick()
    answers = { confirm: false }
    await choose('mapMenu', ['Mass', 'Arm'])
    expect(calls.map(([, m]) => m)).toEqual(['confirm'])
    calls = []
    answers = { confirm: true, flyTo: (_a: unknown, _b: unknown, v: string) => { if (v === SECOND.key) throw new Error('No GPS') } }
    await choose('mapMenu', ['Mass', 'Fly To'], { lat: -35.1, lng: 149.2 })
    expect(calls.filter(([, m]) => m === 'flyTo').map(([, , a]) => a)).toEqual([[{ lat: -35.1, lng: 149.2 }, 50, VEHICLE.key], [{ lat: -35.1, lng: 149.2 }, 50, SECOND.key]])
    expect(calls.at(-1)).toEqual(['mass', 'message', ['Fly To, 50 m above home', '1/1: sent\n2/1: No GPS']])
  })
  it('LED sends LED_CONTROL to the selected vehicle', async () => {
    manager.set([own('leds')], () => true)
    await tick()
    await choose('mapMenu', ['LED', 'Blue'])
    expect(calls[0]).toEqual(['leds', 'send', ['LED_CONTROL', { target_system: 1, target_component: 1, instance: 255, pattern: 0, custom_len: 3, custom_bytes: [0, 0, 255] }, undefined]])
    expect([rainbow(0), rainbow(0.25), rainbow(1)]).toEqual([[255, 0, 0], [128, 255, 0], [255, 0, 0]])
  })
  it('HUD Items hides what is unticked, in TP’s setting', async () => {
    let kept: string | undefined = 'GPS;X-Track'
    answers = { getSetting: () => kept, setSetting: (_: string, v: string) => { kept = v } }
    manager.set([own('hud-items')], () => true)
    await tick()
    expect(added('hide')[0]!.value).toEqual(['gps'])
    await choose('hudMenu', ['HUD Items', 'WP Distance'])
    expect(kept).toBe('GPS;X-Track;WP+Distance')
    await choose('hudMenu', ['HUD Items', 'GPS'])
    expect(kept).toBe('X-Track;WP+Distance')
    expect(readList('Roll%2fPitch;WP+Distance')).toEqual(['Roll/Pitch', 'WP Distance'])
    expect(writeList([])).toBeNull()
  })
  it('positions: each message’s own degrees', () => {
    expect(sources['AHRS2']!.at({ lat: -353632610, lng: 1491652300 })).toEqual({ lat: -35.363261, lng: 149.16523 })
    expect(sources['SIM_STATE']!.at({ lat: 1.5, lon: 2.5, lat_int: 0, lon_int: 0 })).toEqual({ lat: 1.5, lng: 2.5 })
    expect(sources['SIM_STATE']!.at({ lat: 1.5, lon: 2.5, lat_int: 15000001, lon_int: 25000001 })).toEqual({ lat: 1.5000001, lng: 2.5000001 })
  })
  it('positions: markers come and go with the messages', async () => {
    manager.set([own('positions')], () => true)
    await tick()
    expect(watched['positions']).toBeUndefined()
    await choose('mapMenu', ['Setup other positions'])
    expect(watched['positions']).toContain('AHRS2')
    manager.message('positions', { t: 'message', name: 'AHRS2', vehicle: VEHICLE, time: 0, data: { lat: 10_000_000, lng: 20_000_000 } })
    await vi.advanceTimersByTimeAsync(600)
    expect(added('markers')[0]!.value).toMatchObject([{ at: { lat: 1, lng: 2 }, label: '1 AHRS2' }])
    await vi.advanceTimersByTimeAsync(12_000)
    expect(added('markers')).toEqual([])
  })
  it('generator: its tab comes with the first GENERATOR_STATUS', async () => {
    manager.set([own('generator')], () => true)
    await tick()
    expect(added('tab')).toEqual([])
    manager.message('generator', { t: 'message', name: 'GENERATOR_STATUS', vehicle: VEHICLE, time: 0, data: { status: 4n | 64n, generator_speed: 7500, load_current: 10, bus_voltage: 48, runtime: 3720, time_until_maintenance: 36000 } })
    await tick()
    expect(added('tab')[0]!.value).toEqual({ title: 'Generator' })
    expect((added('panel')[0]!.value as { value: unknown }[]).map((c) => c.value)).toEqual([7.5, 'generating, overtemp warning', '48.0 V', '480 W', '1:02', '10 h'])
    expect(generatorPanel({ status: 0n, generator_speed: 65535, load_current: NaN, bus_voltage: NaN, runtime: 0xffffffff, time_until_maintenance: 0x7fffffff }).slice(1).map((c) => 'value' in c && c.value)).toEqual(['---', '---', '---', '---', '---'])
  })
  it('Shortcuts: one press, one command, and its answer', async () => {
    answers = { setMode: { outcome: 'rejected', text: 'DENIED' } }
    manager.set([own('shortcuts')], () => true)
    await tick()
    await choose('shortcut', ['Alt+S'])
    expect(calls).toEqual([['shortcuts', 'setMode', ['Stabilize', undefined]], ['shortcuts', 'toast', ['Change the mode to Stabilize', 'DENIED', 'bad']]])
  })
  it('Fix mission adds at both ends and takes nothing away', async () => {
    answers = { prompt: '45' }
    manager.set([own('fix-mission')], () => true)
    await tick()
    await choose('planMenu', ['Fix mission top/bottom'])
    const adds = calls.filter(([, m]) => m === 'planAdd').map(([, , a]) => [(a[0] as { p1: number; p2: number }[]).map((i) => [i.p1, i.p2]), a[1]])
    expect(adds).toEqual([[[[9, 45], [10, 1000]], 0], [[[9, 1000], [10, 1000]], undefined]])
  })
  it('latency by the vehicle’s clock', () => {
    const l = new Latency()
    expect(l.at(0)).toBeUndefined()
    l.systemTime(1_000_000, 5_000)
    l.boot(6_000)
    expect(l.at(1_001_250)).toBeCloseTo(0.25)
  })
})
