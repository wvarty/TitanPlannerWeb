import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SpeechConfig } from '../../src/api/speech.ts'
import type { SpeechEvents } from '../../src/api/speech.ts'
import { spoken, speech, trafficCallout } from '../../src/host/speech.ts'
import type { HostContext } from '../../src/host/feature.ts'
import { defaultLinkConfig } from '../../src/link/config.ts'
import type { Link, Vehicle } from '../../src/link/index.ts'
import { openLink } from '../link/fake.ts'

describe('spoken: TP Speech.cs SpeakAsync', () => {
  it.each([
    ['PreArm: Check fence', 'Pre Arm: Check fence'],
    ['NAV dist 30m, 100ft', 'Navigation distance 30 meters, 100 feet'],
    ['57600 baud, 115200baud', '57600 baudrate, 115200 baudrate'],
    ['Mode changed to QLOITER', 'Mode changed to q LOITER'],
    ['Quad quick', 'Quad quick'],
  ])('%s', (text, said) => expect(spoken(text)).toBe(said))
})

describe('trafficCallout: TP MainV2.cs ADSBRunner', () => {
  const us = { lat: -35.363, lng: 149.165, alt: 600, yaw: 90 }
  const east = (m: number) => us.lng + m / (111_320 * Math.cos((us.lat * Math.PI) / 180))
  it.each([
    ['ahead, far', { lat: us.lat, lng: east(8000), alt: 800 }, 'Traffic; 12 O\'Clock high;'],
    ['behind, close', { lat: us.lat, lng: east(-3000), alt: 500 }, 'Traffic Close! 6 O\'Clock low; climb;'],
    ['to the left, very close', { lat: us.lat + 500 / 111_320, lng: us.lng, alt: 700 }, 'descend NOW! descend NOW! Traffic 9 O\'Clock high'],
    ['too far', { lat: us.lat, lng: east(11_000), alt: 600 }, undefined],
    ['too high', { lat: us.lat, lng: east(3000), alt: 1700 }, undefined],
  ])('%s', (_, plane, text) => expect(trafficCallout(us, [{ lat: us.lat, lng: east(9900), alt: 600 }, plane].slice(text === undefined ? 1 : 0))).toBe(text))
})

describe('the call-outs', () => {
  let links: Link[], chosen: [Link, Vehicle] | undefined, heard: SpeechEvents['say'][], hushed: number
  let feature: ReturnType<typeof speech>
  const texts = () => heard.map((h) => h.text)
  const configure = (c: Partial<SpeechConfig>) => feature.handlers['speech.configure'](c, undefined as never)
  function start() {
    const onLink: ((l: Link) => void | (() => void))[] = []
    feature = speech({
      config: defaultLinkConfig(), platform: undefined as never, links: () => links, at: () => undefined as never, selected: () => chosen, ftp: () => undefined as never,
      emit: ((e: string, d: SpeechEvents['say']) => { if (e === 'say') heard.push(d); else hushed++ }) as HostContext['emit'],
      onLink: (cb) => void onLink.push(cb),
    })
    const add = (id: string) => {
      const o = openLink({ id })
      links.push(o.link)
      const off = onLink.map((cb) => cb(o.link))
      o.heartbeat()
      chosen ??= [o.link, o.vehicle()]
      return { ...o, gone: () => off.forEach((f) => f?.()) }
    }
    return add
  }
  const armed = (o: ReturnType<typeof openLink>, on: boolean, custom_mode = 0) => o.say('HEARTBEAT', { type: 2, autopilot: 3, base_mode: on ? 209 : 81, custom_mode, system_status: 3, mavlink_version: 3 })
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_700_000_000_000 })
    links = []
    heard = []
    hushed = 0
    chosen = undefined
  })
  afterEach(async () => {
    await feature.stop?.()
    vi.useRealTimers()
  })
  /** time goes by with the vehicle alive */
  const fly = (ms: number, beat: () => void) => {
    for (let t = 0; t < ms; t += 500) {
      beat()
      vi.advanceTimersByTime(500)
    }
  }

  it('says nothing while speech is off, whatever is ticked', () => {
    const o = start()('a')
    void configure({ speecharmenabled: true, speechmodeenabled: true, speechcustomenabled: true })
    fly(40_000, () => armed(o, true, 5))
    o.say('STATUSTEXT', { severity: 2, text: 'Crash: Disarming' })
    expect(heard).toEqual([])
  })

  it('arming and disarming, the disarming also with "only when armed", and not what it was when first seen', () => {
    const o = start()('a')
    armed(o, true)
    void configure({ speechenable: true, speech_armed_only: true, speecharmenabled: true, speecharm: 'Armed in {mode}', speechdisarm: 'Disarmed' })
    fly(1000, () => armed(o, true))
    expect(heard).toEqual([])
    fly(500, () => armed(o, false))
    fly(500, () => armed(o, true))
    expect(texts()).toEqual(['Disarmed', 'Armed in Stabilize'])
  })

  it('a change of the selected vehicle is not its arming', () => {
    const add = start()
    const a = add('a'), b = add('b')
    void configure({ speechenable: true, speecharmenabled: true })
    fly(1000, () => { armed(a, false); armed(b, false) })
    fly(1000, () => { armed(a, false); armed(b, true) })
    chosen = [b.link, b.vehicle()]
    fly(1000, () => { armed(a, false); armed(b, true) })
    expect(heard).toEqual([])
  })

  it('mode changes, of the vehicle shown only', () => {
    const add = start()
    const a = add('a'), b = add('b')
    void configure({ speechenable: true, speechmodeenabled: true, speechmode: 'Mode changed to {mode}' })
    vi.advanceTimersByTime(200)
    armed(b, false, 5)
    armed(a, false, 5)
    expect(texts()).toEqual(['Mode changed to Loiter'])
  })

  it('status texts of the severity once, but no PreArm, and the HUD\'s own warnings once', () => {
    const o = start()('a')
    void configure({ speechenable: true })
    vi.advanceTimersByTime(200)
    o.say('STATUSTEXT', { severity: 6, text: 'EKF3 is using GPS' })
    o.say('STATUSTEXT', { severity: 2, text: 'PreArm: Compass not calibrated' })
    vi.advanceTimersByTime(1000)
    o.say('STATUSTEXT', { severity: 2, text: 'EKF variance' })
    vi.advanceTimersByTime(1000)
    o.vehicle().state.messageHigh = 'No GPS lock'
    vi.advanceTimersByTime(1000)
    expect(texts()).toEqual(['EKF variance', 'No GPS lock'])
  })

  it('the battery: by volts or by percent, every 30 seconds, and not a board on USB', () => {
    const o = start()('a')
    void configure({ speechenable: true, speechbatteryenabled: true, speechbattery: '{batv} Volt, {batp} percent', speechbatteryvolt: 14, speechbatterypercent: 20 })
    const battery = (volts: number, percent: number) => () => {
      armed(o, true)
      o.say('BATTERY_STATUS', { id: 0, voltages: [volts * 1000, ...Array<number>(9).fill(0xffff)], battery_remaining: percent, temperature: 0x7fff })
    }
    fly(40_000, battery(4.9, 10))
    expect(heard).toEqual([])
    fly(500, battery(15, 50))
    expect(heard).toEqual([])
    fly(61_000, battery(13.5, 50))
    expect(texts()).toEqual(['13.50 Volt, 50 percent', '13.50 Volt, 50 percent', '13.50 Volt, 50 percent'])
    heard = []
    fly(30_000, battery(15, 19))
    expect(texts()).toEqual(['15.00 Volt, 19 percent'])
  })

  it('low altitude once it has been higher, not on the way up', () => {
    const o = start()('a')
    void configure({ speechenable: true, speechaltenabled: true, speechalt: 'low {alt}', speechaltheight: 10 })
    const at = (alt: number) => () => {
      armed(o, true)
      o.say('GLOBAL_POSITION_INT', { lat: -353630000, lon: 1491650000, relative_alt: alt * 1000, alt: 600_000 })
    }
    fly(3000, at(5))
    fly(3000, at(20))
    expect(heard).toEqual([])
    fly(3000, at(6))
    expect(heard.length).toBeGreaterThanOrEqual(2)
    expect(new Set(texts())).toEqual(new Set(['low 6']))
    expect(heard[0]!.key).toBe('altitude') // only the newest waits its turn
  })

  it('low altitude above home, also while the height above sea level is shown', () => {
    const o = start()('a')
    void configure({ speechenable: true, speechaltenabled: true, speechalt: 'low', speechaltheight: 10 })
    const at = (alt: number) => () => {
      armed(o, true)
      o.say('GLOBAL_POSITION_INT', { lat: -353630000, lon: 1491650000, relative_alt: alt * 1000, alt: 600_000 + alt * 1000 })
      o.vehicle().state.altoffsethome = -600
    }
    fly(3000, at(20))
    expect(heard).toEqual([])
    fly(3000, at(6))
    expect(new Set(texts())).toEqual(new Set(['low']))
  })

  it('low speed every 10 seconds while armed, air before ground', () => {
    const o = start()('a')
    void configure({ speechenable: true, speechlowspeedenabled: true, speechlowairspeedtrigger: 12, speechlowgroundspeedtrigger: 5, speechlowairspeed: 'air {asp}', speechlowgroundspeed: 'ground {gsp}' })
    const speed = (on: boolean, airspeed: number, groundspeed: number) => () => {
      armed(o, on)
      o.say('VFR_HUD', { airspeed, groundspeed })
    }
    fly(15_000, speed(false, 1, 1))
    expect(heard).toEqual([])
    fly(21_000, speed(true, 8, 1))
    expect(texts()).toEqual(['air 8', 'air 8'])
    heard = []
    fly(10_500, speed(true, 20, 3))
    expect(texts()).toEqual(['ground 3'])
  })

  it('no data: after 3 seconds of silence, every 5, while armed and not in the first 30', () => {
    const o = start()('a')
    o.link.connectedAt = Date.now()
    void configure({ speechenable: true })
    armed(o, true)
    vi.advanceTimersByTime(10_000)
    expect(heard).toEqual([])
    fly(21_000, () => armed(o, true))
    vi.advanceTimersByTime(9000)
    expect(texts()).toEqual(['WARNING No Data for 3 Seconds', 'WARNING No Data for 8 Seconds'])
    expect(o.vehicle().state.messageHigh).toBe('WARNING No Data for 8 Seconds')
  })

  it('a text of one\'s own every 30 seconds, in the display\'s units', () => {
    const o = start()('a')
    void configure({ speechenable: true, speechcustomenabled: true, speechcustom: 'altitude {alt}', altunits: 'Feet' })
    fly(61_000, () => {
      armed(o, false)
      o.say('GLOBAL_POSITION_INT', { lat: 1, lon: 1, relative_alt: 100_000, alt: 600_000 })
    })
    expect(texts()).toEqual(['altitude 328', 'altitude 328'])
    expect(feature.handlers['speech.preview']({ text: 'at {alt}' }, undefined as never)).toBe('at 328')
  })

  it('traffic from the vehicle\'s receiver and from elsewhere, at most every 5 seconds', () => {
    const o = start()('a')
    void configure({ speechenable: true, speechadsbenabled: true })
    const fix = () => o.say('GLOBAL_POSITION_INT', { lat: -353630000, lon: 1491650000, relative_alt: 100_000, alt: 600_000, hdg: 0 })
    fix()
    o.say('ADSB_VEHICLE', { ICAO_address: 0x7c1234, lat: -353200000, lon: 1491650000, altitude: 900_000 })
    fly(4000, fix)
    expect(texts()).toEqual(['Traffic Close! 12 O\'Clock high; descend;'])
    void feature.handlers['speech.traffic']({ aircraft: [{ id: 'A', lat: -35.3631, lng: 149.165, alt: 500 }] }, undefined as never)
    fly(3000, fix)
    expect(texts()).toHaveLength(2)
    expect(texts()[1]).toBe('climb NOW! climb NOW! Traffic 6 O\'Clock low')
    fly(40_000, fix) // both are forgotten after 30 seconds
    const n = heard.length
    fly(10_000, fix)
    expect(heard).toHaveLength(n)
  })

  it('a link that goes, and switching speech off, silence what waits', () => {
    const o = start()('a')
    void configure({ speechenable: false })
    o.gone()
    expect(hushed).toBe(2)
  })
})
