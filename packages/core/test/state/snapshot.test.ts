import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CurrentState, snapshot } from '../../src/state/current-state.ts'
import { fieldInfo, itemList, nameAndUnit } from '../../src/state/field-info.ts'
import { displayUnits, fromAltDisplayUnit, SI_UNITS, toAltDisplayUnit, toDistDisplayUnit, toSpeedDisplayUnit } from '../../src/util/units.ts'
import { Rig } from './vehicle.ts'

/** TP CurrentState's public members: type, kind (auto, prop or field), group, display text */
const members = JSON.parse(readFileSync(new URL('./fixtures/currentstate-members.json', import.meta.url), 'utf8')) as Record<
  string, [string, 'auto' | 'prop' | 'field', string, string]
>
/** `parent` is the vehicle, and messages are too many to copy 10 times a second */
const LEFT_OUT = ['messages', 'parent']

describe('snapshot', () => {
  const snap = snapshot(new Rig().cs)
  it('has every public member of TP by its name, and no other', () => {
    expect(Object.keys(members).length).toBeGreaterThan(500)
    const want = Object.keys(members).filter((n) => !LEFT_OUT.includes(n))
    expect(want.filter((n) => !(n in snap))).toEqual([])
    // and those of the MLRS_RADIO_LINK_* messages, which TP doesn't read
    expect(Object.keys(snap).filter((n) => !(n in members) && !n.startsWith('mlrs_'))).toEqual([])
  })
  it('has the types of TP', () => {
    const kinds: Record<string, string> = { bool: 'boolean', string: 'string', ulong: 'string', PointLatLngAlt: 'object', Version: 'object', Mavlink_Sensors: 'object', Firmwares: 'string', VehicleClass: 'string', 'byte[]': 'string' }
    const wrong = Object.entries(snap).filter(([name]) => name in members).filter(([name, value]) => typeof value !== (kinds[members[name]![0]] ?? 'number')).map(([n, v]) => `${n}: ${typeof v}`)
    expect(wrong.filter((w) => !w.startsWith('gen_status'))).toEqual([])
  })
  it('can be cloned, and leaves the state alone', () => {
    const rig = new Rig()
    rig.read('SYS_STATUS', { onboard_control_sensors_enabled: 1 })
    rig.read('AUTOPILOT_VERSION', { uid: 12345678901234567890n })
    const s = snapshot(rig.cs)
    expect(structuredClone(s)).toEqual(s)
    expect(s.uid).toBe('12345678901234567890')
    expect(s.sensors_enabled).toMatchObject({ gyro: true, gps: false, Value: 1 })
    expect(rig.cs.messages).toEqual([])
    expect(rig.cs).toBeInstanceOf(CurrentState)
  })
})

describe('fieldInfo', () => {
  it('has the group and text of every property', () => {
    for (const [name, [, kind, group, text]] of Object.entries(members)) {
      if (kind === 'field' || LEFT_OUT.includes(name)) continue
      const info = fieldInfo[name]
      expect(info, name).toBeDefined()
      expect(info!.group, name).toBe(group)
      if (text) expect(text.replace(/\s+/g, ' ').trim(), name).toContain(info!.text)
    }
  })
  it('names a field with its unit (GetNameandUnit)', () => {
    const feet = displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' })
    expect(nameAndUnit('alt', SI_UNITS)).toBe('Altitude (m)')
    expect(nameAndUnit('alt', feet)).toBe('Altitude (ft)')
    expect(nameAndUnit('airspeed', feet)).toBe('AirSpeed (kts)')
    expect(nameAndUnit('customfield2', feet, new Map([['customfield2', 'MAV_FLOW']]))).toBe('MAV_FLOW')
    expect(nameAndUnit('nothing', feet)).toBe('nothing')
  })
  it('sorts by the numbers in the names (GetItemList)', () => {
    const list = itemList(true, true)
    expect(list.indexOf('ch2in')).toBeLessThan(list.indexOf('ch10in'))
    expect(list.indexOf('esc9_rpm')).toBeLessThan(list.indexOf('esc10_rpm'))
    expect(list).not.toContain('mode')
    expect(itemList()).toContain('mode')
  })
})

describe('units (TP MainV2.ChangeUnits)', () => {
  it('converts from SI', () => {
    const u = displayUnits({ distunits: 'Feet', altunits: 'Meters', speedunits: 'mph' })
    expect(toDistDisplayUnit(u, 100)).toBeCloseTo(328.08399, 9)
    expect(toAltDisplayUnit(u, 100)).toBe(100)
    expect(toSpeedDisplayUnit(u, 10)).toBeCloseTo(22.3693629, 9)
    expect(fromAltDisplayUnit(displayUnits({ altunits: 'Feet' }), 328.08399)).toBeCloseTo(100, 9)
  })
  it('is metric until set, and for a setting it does not know', () => {
    expect(displayUnits()).toEqual(SI_UNITS)
    expect(displayUnits({ distunits: 'Furlongs', speedunits: null })).toEqual(SI_UNITS)
    expect(Object.values(SI_UNITS).map((x: { name: string }) => x.name)).toEqual(['m', 'm', 'm/s'])
  })
})
