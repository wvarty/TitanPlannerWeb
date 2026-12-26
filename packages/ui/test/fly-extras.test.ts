import { describe, expect, it } from 'vitest'
import { messageByName } from '@tgcs/core/mavlink/payload.ts'
import { displayUnits, SI_UNITS } from '@tgcs/core/util/units.ts'
import type { FlightEnded } from '@tgcs/core/api/fly-extras.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { angleOf, arrange, climbScale, speedScale, turn } from '../src/fly/gauges/model.ts'
import { clock, factsOf, modeTotals, titleOf } from '../src/fly/summary/facts.ts'
import { flightIdText, isFlightId, nacpText, nicText, parseSquawk, presetOf, squawkText, stepSquawk } from '../src/fly/transponder/model.ts'
import { Recorder } from '../src/plots/recorder.ts'
import { keyOf, offers, pick, searchOffers, sourceOf, textOf } from '../src/windows/multiplot/source.ts'

describe('the recorder of Status values', () => {
  it('a value followed later has a gap before it, and one let go is gone', () => {
    const r = new Recorder(100)
    const off = r.follow('roll')
    r.add(1, () => 5)
    r.follow('pitch')
    r.add(2, (n) => (n === 'roll' ? 6 : 7))
    expect(r.last(['roll', 'pitch'], 10)).toEqual([{ time: 1, values: [5, NaN] }, { time: 2, values: [6, 7] }])
    expect(r.last(['pitch'], 10)).toEqual([{ time: 2, values: [7] }])
    off()
    expect(r.names).toEqual(['pitch'])
  })
  it('followed twice it stays until both let go', () => {
    const r = new Recorder(100), a = r.follow('roll'), b = r.follow('roll')
    a()
    a()
    expect(r.names).toEqual(['roll'])
    b()
    expect(r.names).toEqual([])
  })
  it('keeps about as many as it is to, and gives the last', () => {
    const r = new Recorder(100)
    r.follow('roll')
    for (let i = 0; i < 1000; i++) r.add(i, () => i)
    expect(r.times.length).toBeLessThanOrEqual(110)
    expect(r.last(['roll'], 3).map((s) => s.time)).toEqual([997, 998, 999])
  })
  it('keeps nothing while nothing can be read', () => {
    const r = new Recorder(100)
    r.follow('roll')
    r.add(1, () => NaN)
    expect(r.times).toEqual([])
  })
})

describe('Multi Plot', () => {
  const att = messageByName('ATTITUDE')!
  const info = (linkId: string, sysid: number) => ({ key: `${linkId}/${sysid}/1`, linkId, sysid, compid: 1 }) as VehicleInfo
  const roll = { sysid: 2, compid: 1, msgid: att.id, field: 'roll', derivative: false }
  it('finds the vehicle of a field on the selected one\'s link first', () => {
    const list = [info('a', 2), info('b', 2)]
    expect(keyOf(roll, list, info('b', 1))?.vehicle).toBe('b/2/1')
    expect(keyOf(roll, list, undefined)?.vehicle).toBe('a/2/1')
    expect(keyOf(roll, [info('a', 1)], undefined)).toBeUndefined()
  })
  it('says the system when it is another one', () => {
    expect(textOf(roll, SI_UNITS, new Map(), info('a', 1)).title).toBe('ATTITUDE.roll  (System 2)')
    expect(textOf(roll, SI_UNITS, new Map(), info('a', 2)).title).toBe('ATTITUDE.roll')
    const status = textOf({ status: 'alt', derivative: false }, displayUnits({ altunits: 'Feet' }), new Map(), undefined)
    expect(status).toMatchObject({ title: 'alt', units: 'ft' })
  })
  it('has no readings of a vehicle that is not there', () => expect(sourceOf(roll, { title: '', tip: '', units: '' }, undefined).samples(10)).toEqual([]))
  it('offers Status values, then each field heard once', () => {
    const list = offers([{ vehicle: info('a', 1), msgids: [att.id, 99999] }, { vehicle: info('b', 1), msgids: [att.id] }], new Map([['customfield3', 'Fuel']]))
    expect(list.some((o) => o.text.startsWith('Status: alt'))).toBe(true)
    expect(list.filter((o) => o.text.startsWith('Status: customfield')).map((o) => o.text)).toEqual(['Status: customfield3  (Fuel)'])
    const fields = list.filter((o) => !o.text.startsWith('Status: '))
    expect(fields.filter((o) => o.text.includes('rollspeed'))).toHaveLength(1)
    expect(list.indexOf(fields[0]!)).toBe(list.length - fields.length)
    expect(searchOffers(list, 'ATTITUDE speed roll').map((o) => 'field' in o.plot && o.plot.field)).toEqual(['rollspeed'])
    expect(searchOffers(list, ' ')).toBe(list)
  })
  it('chooses as a list does', () => {
    expect([...pick(new Set([1]), 4, 1, { toggle: false, range: false })]).toEqual([4])
    expect([...pick(new Set([1]), 4, 1, { toggle: true, range: false })]).toEqual([1, 4])
    expect([...pick(new Set([1, 4]), 4, 1, { toggle: true, range: false })]).toEqual([1])
    expect([...pick(new Set([4]), 2, 4, { toggle: false, range: true })]).toEqual([2, 3, 4])
  })
})

describe('Gauges', () => {
  it('a hand stops at the end of its scale', () => {
    const s = speedScale(60)
    expect([angleOf(s, 0), angleOf(s, 30), angleOf(s, 60), angleOf(s, 500), angleOf(s, NaN)]).toEqual([225, 360, 495, 495, 225])
    expect(s.major).toBe(10)
  })
  it('zero climb is on the left, whatever the unit', () => {
    for (const m of [1, 2.2369363, 196.85]) {
      const s = climbScale(m)
      expect(s.max).toBeGreaterThanOrEqual(10 * m)
      expect(angleOf(s, 0)).toBe(270)
    }
  })
  it('turns', () => expect([turn(-10, 360), turn(370, 360), turn(12.5, 10)]).toEqual([350, 10, 2.5]))
  it('is laid out as TP: tabPage1_Resize', () => {
    expect(arrange(600, 450)).toEqual({ columns: 2, climb: true })
    expect(arrange(900, 300)).toEqual({ columns: 4, climb: true })
    expect(arrange(450, 200)).toEqual({ columns: 3, climb: false })
  })
})

describe('Transponder', () => {
  it('steps a code in octal', () => {
    expect([stepSquawk(1200, 1), stepSquawk(1207, 1), stepSquawk(1200, -1), stepSquawk(7777, 1), stepSquawk(0, -1)]).toEqual([1201, 1210, 1177, 7777, 0])
    expect(squawkText(21)).toBe('0021')
  })
  it('takes octal digits only', () => {
    expect([parseSquawk('1200'), parseSquawk('21'), parseSquawk('1280'), parseSquawk(''), parseSquawk('12000')]).toEqual([1200, 21, undefined, undefined, undefined])
  })
  it('knows the buttons\' modes', () => {
    expect(presetOf({ modeA: false, modeC: false, modeS: false, es1090: false })).toBe('STBY')
    expect(presetOf({ modeA: true, modeC: false, modeS: true, es1090: true })).toBe('ON')
    expect(presetOf({ modeA: true, modeC: true, modeS: true, es1090: true })).toBe('ALT')
    expect(presetOf({ modeA: true, modeC: true, modeS: false, es1090: true })).toBeUndefined()
  })
  it('has text for every accuracy there can be: TP throws over 11', () => {
    expect([nicText(8), nacpText(10), nicText(15), nacpText(12)]).toEqual(['<0.1NM', '<10m', 'Reserved (15)', 'Reserved (12)'])
  })
  it('reads a flight ID without what fills it up', () => {
    expect([flightIdText('TITAN1\0\0'), flightIdText('AB      '), flightIdText(undefined)]).toEqual(['TITAN1', 'AB', ''])
    expect([isFlightId('TITAN 12'), isFlightId('123456789'), isFlightId('é')]).toEqual([true, false, false])
  })
})

describe('the flight summary', () => {
  const e = {
    vehicle: 'a', sysid: 2, kind: 'Plane', version: 'ArduPlane V4.6.0', several: true, start: 0, end: 0, reason: 'disarmed', worthShowing: true, modes: [], alerts: [], path: [],
    summary: { armed_time_s: 1450, time_in_air_s: 1272, distance_m: 31400, max_altitude_m: 142, max_ground_speed_mps: 31, battery_start_v: 25.1, battery_end_v: 21.4, battery_end_pct: 14, mah_per_km: 142 },
  } as FlightEnded
  it('has TP\'s facts, and only those that are known', () => {
    expect(titleOf(e)).toContain('(Vehicle 2)')
    const facts = factsOf(e, SI_UNITS, 'en-US')
    expect(facts.map((f) => [f.label, f.value])).toEqual(expect.arrayContaining([['Distance', '31.40 km'], ['Highest above home', '142 m'], ['Battery, start to end', '25.10 to 21.40 V'], ['Efficiency', '142 mAh/km']]))
    expect(facts.find((f) => f.label === 'Battery at the end')).toMatchObject({ low: true })
    expect(facts.some((f) => f.label === 'Deepest' || f.label === 'Lowest voltage')).toBe(false)
  })
  it('in the units shown', () => {
    const facts = factsOf(e, displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' }), 'en-US')
    expect(facts.map((f) => f.value)).toEqual(expect.arrayContaining(['19.51 mi', '466 ft']))
  })
  it('adds up the modes', () => {
    expect(modeTotals([{ mode: 'Auto', seconds: 10 }, { mode: 'RTL', seconds: 5 }, { mode: 'Auto', seconds: 50 }])).toEqual([{ mode: 'Auto', seconds: 60 }, { mode: 'RTL', seconds: 5 }])
    expect([clock(62), clock(59.7), clock(888)]).toEqual(['1:02', '1:00', '14:48'])
  })
})
