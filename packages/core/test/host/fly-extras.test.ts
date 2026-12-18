import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FlightEnded, FlyExtrasEvents, WarningColors } from '../../src/api/fly-extras.ts'
import type { HostContext, FeatureFactory } from '../../src/host/feature.ts'
import { flights, Path, worthShowing } from '../../src/host/flights.ts'
import { transponder } from '../../src/host/transponder.ts'
import { warnings } from '../../src/host/warnings.ts'
import { defaultLinkConfig } from '../../src/link/config.ts'
import type { Link, Vehicle } from '../../src/link/index.ts'
import { formatWarnings, newWarning, type Warning } from '../../src/warnings/warnings.ts'
import { openLink } from '../link/fake.ts'

let links: Link[], chosen: [Link, Vehicle] | undefined, events: [string, unknown][], stops: (() => void)[]
beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 })
  links = []
  chosen = undefined
  events = []
  stops = []
})
afterEach(() => {
  stops.forEach((f) => f())
  vi.useRealTimers()
})
function start<M extends Parameters<typeof make>[0]>(factory: M) { return make(factory) as ReturnType<M> & { add: ReturnType<typeof make>['add'] } }
function make(factory: FeatureFactory<never>) {
  const onLink: ((l: Link) => void | (() => void))[] = []
  const feature = factory({
    config: defaultLinkConfig(), platform: undefined as never, links: () => links, selected: () => chosen, ftp: () => undefined as never,
    at: (key: string) => links.flatMap((l) => [...l.vehicles.values()].map((v) => [l, v] as [Link, Vehicle])).find(([, v]) => v.key === key)!,
    emit: ((e: string, d: unknown) => void events.push([e, d])) as HostContext['emit'], onLink: (cb) => void onLink.push(cb),
  })
  stops.push(() => feature.stop?.())
  const add = (o: Parameters<typeof openLink>[0] = {}) => {
    const l = openLink(o)
    links.push(l.link)
    const offs = onLink.map((cb) => cb(l.link))
    l.heartbeat()
    chosen ??= [l.link, l.vehicle()]
    return { ...l, gone: () => offs.forEach((f) => f?.()) }
  }
  return { ...feature, add }
}
const of = <K extends keyof FlyExtrasEvents>(name: K) => events.filter(([e]) => e === name).map(([, d]) => d as FlyExtrasEvents[K])

describe('warnings', () => {
  const si = { distunits: 'Meters', altunits: 'Meters', speedunits: 'meters_per_second' }
  const warn = (w: Partial<Warning>) => ({ ...newWarning(), ...w })
  function begin(...list: Warning[]) {
    const f = make(warnings as never) as unknown as ReturnType<typeof make> & { handlers: Record<string, (a: unknown) => unknown> }
    f.handlers['warnings.configure']!({ xml: formatWarnings(list), ...si })
    return f
  }
  it('says one in the link host, and shows it on the HUD', () => {
    const f = begin(warn({ name: 'battery_voltage', condition: 'LT', limit: 10, type: 'SpeakAndText', text: 'low {value}', repeat: 10 }))
    const o = f.add(), said: string[] = []
    o.vehicle().state.options.speak = (t) => said.push(t)
    o.vehicle().state.battery_voltage = 9
    vi.advanceTimersByTime(1000)
    expect(said).toEqual(['low 9'])
    expect(o.vehicle().state.messageHigh).toBe('low 9')
    vi.advanceTimersByTime(10_000)
    expect(said).toHaveLength(2)
  })
  it('does nothing with no vehicle: TP warns of its zeros', () => {
    begin(warn({ name: 'alt', condition: 'LT', limit: 10, type: 'Coloring' }))
    vi.advanceTimersByTime(2000)
    expect(events).toEqual([])
  })
  it('tells a color once when it comes and once when it goes', () => {
    const f = begin(warn({ name: 'alt', condition: 'LT', limit: 10, type: 'Coloring', color: 'Red' }))
    const o = f.add()
    vi.advanceTimersByTime(2000)
    expect(of('warningColors')).toEqual<WarningColors[]>([{ key: o.vehicle().key, colors: { alt: 'Red' } }])
    o.vehicle().state.alt = 50
    vi.advanceTimersByTime(2000)
    expect(of('warningColors').at(-1)).toEqual({ key: o.vehicle().key, colors: {} })
    expect(f.handlers['warnings.colors']!({})).toEqual({ key: o.vehicle().key, colors: {} })
  })
  it('keeps its list when a new one can\'t be read', () => {
    const f = begin(warn({ name: 'alt', condition: 'LT', limit: 10, type: 'Coloring', color: 'Red' }))
    expect(() => f.handlers['warnings.configure']!({ xml: '<nonsense', ...si })).toThrow()
    f.add()
    vi.advanceTimersByTime(500)
    expect(of('warningColors')).toHaveLength(1)
  })
})

describe('flights', () => {
  it('a flight is worth a summary over a minute and 100 m', () => {
    expect(worthShowing({ armed_time_s: 61, distance_m: 101 })).toBe(true)
    expect(worthShowing({ armed_time_s: 59, distance_m: 5000 })).toBe(false)
    expect(worthShowing({ armed_time_s: 500, distance_m: 99 })).toBe(false)
  })
  it('a long path is thinned out, its start kept', () => {
    const p = new Path()
    for (let i = 0; i < 20_000; i++) p.add(1 + i * 1e-4, 2)
    expect(p.points.length).toBeLessThan(2000)
    expect(p.points[0]).toEqual({ lat: 1, lng: 2 })
    expect(p.points.at(-1)!.lat).toBeGreaterThan(2.9)
  })
  const ARMED = 81 | 128
  const beat = (o: ReturnType<typeof openLink>, armed: boolean, mode = 0) => o.say('HEARTBEAT', { type: 2, autopilot: 3, base_mode: armed ? ARMED : 81, custom_mode: mode, system_status: armed ? 4 : 3, mavlink_version: 3 })
  function fly(...all: ReturnType<typeof openLink>[]) {
    for (const o of all) beat(o, true)
    for (let i = 0; i < 90; i++) {
      for (const o of all) {
        o.say('GPS_RAW_INT', { fix_type: 3, lat: Math.round(-353632610 + i * 450), lon: 1491652300, alt: 600000, satellites_visible: 14, eph: 60 })
        o.say('GLOBAL_POSITION_INT', { lat: Math.round(-353632610 + i * 450), lon: 1491652300, alt: 620000, relative_alt: 20000, vx: 500 })
        beat(o, true, i < 45 ? 4 : 6)
      }
      vi.advanceTimersByTime(1000)
    }
    for (const o of all) beat(o, false, 6)
  }
  it('tells the end of one once, with its modes, its alerts and where it went', () => {
    const f = make(flights as never), o = f.add()
    beat(o, false)
    fly(o)
    const [e, ...more] = of('flightEnded') as FlightEnded[]
    expect(more).toEqual([])
    expect(e).toMatchObject({ sysid: 1, kind: 'Copter', reason: 'disarmed', several: false })
    expect(e!.path.length).toBeGreaterThan(50)
    expect(e!.modes.map((m) => m.mode)).toEqual(expect.arrayContaining(['Guided', 'RTL']))
    expect(e!.modes.reduce((n, m) => n + m.seconds, 0)).toBeCloseTo((e!.end - e!.start) / 1000, 0)
  })
  it('tells it once for a vehicle on two links, and never of a log played back', () => {
    const f = make(flights as never)
    fly(f.add({ id: 'a' }), f.add({ id: 'b' }))
    expect(of('flightEnded')).toHaveLength(1)
    events = []
    vi.advanceTimersByTime(60_000)
    const played = f.add({ id: 'c' })
    Object.assign(played.link, { playback: true })
    fly(played)
    expect(of('flightEnded')).toEqual([])
  })
})

describe('transponder', () => {
  const begin = () => {
    const f = start(transponder as never) as unknown as ReturnType<typeof make> & { handlers: Record<string, (a: unknown, call?: unknown) => unknown> }
    const o = f.add()
    return { f, o, key: o.vehicle().key }
  }
  it('sends everything it is to do at once', () => {
    const { f, o, key } = begin()
    f.handlers['transponder.control']!({ vehicle: key, modeA: true, modeC: true, modeS: false, es1090: true, ident: true, squawk: 1200, flightId: 'TITAN1' })
    expect(o.t.of('UAVIONIX_ADSB_OUT_CONTROL')).toMatchObject([{ state: 8 | 16 | 32 | 128, squawk: 1200, emergencyStatus: 0, baroAltMSL: 2147483647, x_bit: 0 }])
  })
  it('asks for the status, hears it, and notices when it stops', async () => {
    const { f, o, key } = begin()
    const controller = new AbortController()
    const asked = f.handlers['transponder.connect']!({ vehicle: key }, { signal: controller.signal }) as Promise<{ seen: boolean; answer: { outcome: string } }>
    await vi.advanceTimersByTimeAsync(10)
    expect(o.t.of('COMMAND_LONG')).toMatchObject([{ command: 511, param1: 10008, param2: 1_000_000 }])
    o.say('COMMAND_ACK', { command: 511, result: 0, target_system: 255, target_component: 190 })
    await vi.advanceTimersByTimeAsync(10)
    o.say('UAVIONIX_ADSB_OUT_STATUS', { state: 16, squawk: 7000, NIC_NACp: 0xa8, boardTemp: 41, fault: 0 })
    await vi.advanceTimersByTimeAsync(10)
    expect(await asked).toMatchObject({ seen: true, answer: { outcome: 'accepted' } })
    expect(o.vehicle().state).toMatchObject({ xpdr_status_pending: true, xpdr_mode_A_enabled: true, xpdr_mode_A_squawk_code: 7000 })
    await vi.advanceTimersByTimeAsync(6000)
    expect(o.vehicle().state.xpdr_status_pending).toBe(false)
  })
  it('sends nothing on a read-only link', () => {
    const { f, o, key } = begin()
    Object.assign(o.link, { readOnly: true })
    expect(() => f.handlers['transponder.control']!({ vehicle: key, modeA: false, modeC: false, modeS: false, es1090: false, ident: false, squawk: 1200, flightId: '' })).toThrow('read only')
    expect(o.t.of('UAVIONIX_ADSB_OUT_CONTROL')).toEqual([])
  })
})
