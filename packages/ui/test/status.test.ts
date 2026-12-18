import { expect, it } from 'vitest'
import { ParamList } from '@tpn/core/params/param.ts'
import { CurrentState, snapshot } from '@tpn/core/state/current-state.ts'
import type { VehicleContext } from '@tpn/core/state/context.ts'
import { fieldInfo } from '@tpn/core/state/field-info.ts'
import { MIN_DATE } from '@tpn/core/state/fields.ts'
import { SI_UNITS, displayUnits } from '@tpn/core/util/units.ts'
import { names, search, valueText } from '../src/fly/status/values.ts'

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
