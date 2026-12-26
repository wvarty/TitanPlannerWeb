import { describe, expect, it } from 'vitest'
import { ParamList } from '@tgcs/core/params/param.ts'
import { CurrentState, snapshot } from '@tgcs/core/state/current-state.ts'
import type { VehicleContext } from '@tgcs/core/state/context.ts'
import { fieldInfo } from '@tgcs/core/state/field-info.ts'
import { MIN_DATE } from '@tgcs/core/state/fields.ts'
import { SI_UNITS, displayUnits } from '@tgcs/core/util/units.ts'
import { grouped, lines, unitOf } from '../src/fly/status/groups.ts'
import { isNothing, names, search, shownText, valueText } from '../src/fly/status/values.ts'

const feet = displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' })

it('lists every field once, in TP’s order', () => {
  expect([...names].sort()).toEqual(Object.keys(fieldInfo).sort())
  const at = (n: string) => names.indexOf(n)
  expect(at('ch2in')).toBeLessThan(at('ch10in'))
  expect(at('DistToHome')).toBeGreaterThan(at('current'))
  expect(at('DistToHome')).toBeLessThan(at('ekfstatus'))
})
it('finds by name and by description', () => {
  expect(search(' BATTERY_VOLT ', SI_UNITS)[0]).toBe('battery_voltage')
  expect(search('heading', SI_UNITS)).toContain('yaw')
  expect(search('', SI_UNITS)).toBe(names)
  expect(search('no such thing', SI_UNITS)).toEqual([])
})
it('writes values as TP does, in the chosen units', () => {
  expect(valueText('alt', 100, feet)).toBe('328.084')
  expect(valueText('airspeed', 10, feet)).toBe('19.43844')
  expect(valueText('roll', Math.fround(0.1), SI_UNITS)).toBe('0.1')
  expect(valueText('lat', -27.7641821, SI_UNITS)).toBe('-27.7641821')
  expect(valueText('ahrs2_lng', 153.3509437, SI_UNITS)).toBe('153.3509437')
  expect([valueText('armed', true, SI_UNITS), valueText('armed', undefined, SI_UNITS), valueText('mode', 'Auto', SI_UNITS)]).toEqual(['True', '', 'Auto'])
  expect(valueText('gpstime', MIN_DATE, SI_UNITS)).toBe('')
  expect(valueText('gpstime', new Date(2026, 1, 3, 4, 5, 6).getTime(), SI_UNITS)).toBe('2026-02-03 04:05:06')
  expect(valueText('HomeLocation', { lat: 1.5, lng: -2, alt: 10 }, feet)).toBe('1.5, -2, 32.808399')
  expect(valueText('version', { major: 4, minor: 6, build: 0, revision: -1 }, SI_UNITS)).toBe('4.6.0')
})
it('has a text for every field of a new vehicle', () => {
  const vehicle: VehicleContext = {
    sysid: 1, compid: 1, aptype: 2, apname: 3, firmware: 'ArduCopter2', params: new ParamList(), fence: new Map(), lastValidPacket: 0, packetsLost: 0, packetsNotLost: 0,
    playback: false, connected: true, now: () => Date.UTC(2026, 0, 1),
  }
  const state = snapshot(new CurrentState(vehicle))
  for (const n of names) expect(valueText(n, state[n], SI_UNITS), n).not.toMatch(/undefined|\[object/)
  expect(names.filter((n) => !(n in state))).toEqual([])
})

describe('the groups of the status values', () => {
  it('has each value once, under a heading', () => {
    const all = grouped(names)
    expect(all.flatMap((g) => g.names).length).toBe(names.length)
    expect(new Set(all.flatMap((g) => g.names)).size).toBe(names.length)
    const of = (name: string) => all.find((g) => g.names.includes(name))?.title
    expect(['mode', 'yaw', 'battery_cell12', 'current', 'satcount2', 'vibex', 'vx', 'gx2', 'ch12out', 'ch3percent', 'esc16_rpm', 'pidSRateYaw', 'nav_roll', 'xpdr_nic', 'altasl2'].map(of)).toEqual(['Flight', 'Attitude', 'Battery', 'Battery', 'GPS', 'EKF and Vibration', 'Position', 'Accelerometers, Gyros and Compasses', 'Servo Outputs', 'RC Inputs', 'ESCs and RPM', 'PID Tuning', 'Navigation', 'Transponder', 'Position'])
    // what has a place of its own is not left over
    expect(all.at(-1)).toEqual({ title: 'Other', names: ['datetime', 'message', 'messageHigh', 'messageHighSeverity', 'speedup'] })
  })
  it('lays them out in rows under their headings, none for a group without any', () => {
    expect(lines(['roll', 'pitch', 'yaw', 'watts'], 2)).toEqual([{ title: 'Attitude', count: 3 }, { title: 'Attitude', names: ['roll', 'pitch'] }, { title: 'Attitude', names: ['yaw'] }, { title: 'Battery', count: 1 }, { title: 'Battery', names: ['watts'] }])
  })
  it('writes the units one way', () => {
    expect(['alt', 'battery_voltage', 'current', 'yaw', 'lat', 'vx', 'mode', 'battery_usedmah', 'timeInAir'].map((n) => unitOf(n, SI_UNITS))).toEqual(['m', 'V', 'A', '°', '', 'm/s', '', 'mAh', 's'])
  })
  it('shortens long fractions and nothing else', () => {
    const shown = (name: string, value: unknown) => shownText(name, value, SI_UNITS)
    expect([shown('roll', 12.3456789), shown('roll', -0.00012345), shown('roll', 12.5), shown('roll', 1234567), shown('lat', -27.7654321), shown('armed', false), shown('mode', 'Auto 1.23456')]).toEqual(['12.346', '-0.00012', '12.5', '1234567', '-27.7654321', 'False', 'Auto 1.23456'])
    expect(['', '0', 'False', '0.001', 'Auto'].map(isNothing)).toEqual([true, true, true, false, false])
  })
})
