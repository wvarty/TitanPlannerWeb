import { describe, expect, it } from 'vitest'
import { formatModeName, getModesList, getVehicleModes, parseModeValues } from '../../src/state/modes.ts'
import { FakeVehicle } from './vehicle.ts'

const names = (list: ReturnType<typeof getModesList>) => Object.fromEntries((list ?? []).map((m) => [m.id, m.name]))

describe('getModesList', () => {
  it('names the modes as TP does', () => {
    expect(formatModeName('POSITION_HOLD')).toBe('Position Hold')
    expect(formatModeName('qrtl')).toBe('QRTL')
    expect(formatModeName('Loiter to QLand')).toBe('Loiter To QLAND')
    expect(formatModeName('AltHold')).toBe('Althold')
  })
  it('has the modes of each firmware', () => {
    expect(names(getModesList('ArduPlane'))).toMatchObject({ 0: 'Manual', 5: 'FBWA', 11: 'RTL', 16: 'Initialising', 21: 'QRTL', 26: 'Autoland' })
    expect(names(getModesList('ArduCopter2'))).toMatchObject({ 0: 'Stabilize', 2: 'Althold', 5: 'Loiter', 21: 'Smart RTL', 28: 'Turtle' })
    expect(names(getModesList('ArduRover'))).toMatchObject({ 4: 'Hold', 8: 'Dock', 9: 'Circle', 10: 'Auto', 15: 'Guided' })
    expect(names(getModesList('ArduTracker'))).toEqual({ 0: 'Manual', 1: 'Stop', 2: 'Scan', 3: 'Servo Test', 10: 'Auto', 16: 'Initialising' })
    expect(names(getModesList('PX4'))).toMatchObject({ 65536: 'Manual', 196608: 'Position Control' })
    expect(names(getModesList('ArduSub'))).toMatchObject({ 2: 'Depth Hold', 19: 'Manual', 20: 'Motor Detection' })
    for (const none of ['Gimbal', 'Other'] as const) expect(getModesList(none)).toBeNull()
  })
  it('in the order of their names', () => {
    const list = getModesList('ArduCopter2')!.map((m) => m.name)
    expect(list.slice(0, 4)).toEqual(['Acro', 'Althold', 'Auto', 'Auto RTL'])
    expect(list.at(-1)).toBe('Zigzag')
  })
  it('takes the values of newer metadata', () => {
    expect(parseModeValues('0:Manual, 5 : FBWA,x:Bad,-1:None')).toEqual([{ id: 0, name: 'Manual' }, { id: 5, name: 'FBWA' }, { id: -1, name: 'None' }])
    expect(names(getModesList('ArduCopter2', '0:Stabilize,28:Turtle'))).toEqual({ 0: 'Stabilize', 28: 'Turtle' })
  })
  it("leaves a plane's VTOL modes to a quadplane", () => {
    const plane = new FakeVehicle()
    Object.assign(plane, { firmware: 'ArduPlane', aptype: 1 })
    const has = () => getVehicleModes(plane)!.some((m) => m.name === 'QLOITER' || m.name === 'Loiter To QLAND')
    expect(has()).toBe(false)
    expect(names(getVehicleModes(plane))).toHaveProperty('12', 'Loiter')
    plane.aptype = 20 // a tilt-rotor, before its parameters are here
    expect(has()).toBe(true)
    plane.param('Q_ENABLE', 0)
    expect(has()).toBe(false)
    plane.param('Q_ENABLE', 1)
    plane.aptype = 1
    expect(has()).toBe(true)
  })
})
