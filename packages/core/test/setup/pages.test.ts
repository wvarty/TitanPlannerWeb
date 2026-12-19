import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { batteriesOf, batteryNames, calibrated, currentText, isUnknownCurrent, moduleOf, needsReboot, portOf, remainingText, setMonitor } from '../../src/setup/battery.ts'
import { canBeSimple, channelFunction, channelNames, parseOptions, positionOf, RadioCalibration, switchPlace } from '../../src/setup/channels.ts'
import { compassesOf, moved, orderWrites, stateOf } from '../../src/setup/compass-list.ts'
import { whatHappens } from '../../src/setup/failsafe.ts'
import { applyRule, crowded, mavlinkPorts, parseUarts, portsOf, type SerialRules } from '../../src/setup/serial.ts'
import { checksOf, stepsOf, stickOf, surfacesOf, wayOf } from '../../src/setup/surfaces.ts'

const params = (o: Record<string, number>) => new Map(Object.entries(o).map(([k, value]) => [k, { value }]))
const rules = JSON.parse(readFileSync(new URL('../../data/SerialOptionRules.json', import.meta.url), 'utf8')) as SerialRules

describe('radio', () => {
  it('names the channels by what they do', () => {
    const p = params({ RCMAP_ROLL: 4, RCMAP_YAW: 1, FLTMODE_CH: 8, RC7_OPTION: 9, RC9_OPTION: 12 })
    expect([1, 4, 2, 8, 7, 9, 10].map((c) => channelFunction(p, c, false, (_, v) => (v === 9 ? 'Camera Trigger' : undefined)))).toEqual(['Yaw', 'Roll', 'Pitch', 'Flight mode', 'Camera Trigger', 'Function 12', ''])
    expect(channelNames(p, [4, 7, 9], (c) => (c === 4 ? 'Roll' : ''))).toBe('Roll, channels 7, 9')
  })
  it('keeps what moved, with its rest as trim', () => {
    const c = new RadioCalibration()
    c.start()
    c.take([1100, 1500, 1100, 0, 1500])
    c.take([0, 900, 900, 900, 900]) // no signal on 1: none counts
    c.take([1900, 1520, 1950, 0, 1900])
    expect([c.wentAllTheWay(1), c.wentAllTheWay(2)]).toEqual([true, false])
    c.step = 'rest'
    expect([c.isAtRest(1, 1510, false, false), c.isAtRest(3, 1510, true, false), c.isAtRest(3, 1110, true, false)]).toEqual([true, false, true])
    expect(c.writes([1510, 1500, 1090, 0, 1500])).toEqual([
      { channel: 1, writes: [{ name: 'RC1_MIN', value: 1100 }, { name: 'RC1_MAX', value: 1900 }, { name: 'RC1_TRIM', value: 1510 }] },
      { channel: 3, writes: [{ name: 'RC3_MIN', value: 1100 }, { name: 'RC3_MAX', value: 1950 }, { name: 'RC3_TRIM', value: 1100 }] },
      { channel: 5, writes: [{ name: 'RC5_MIN', value: 1500 }, { name: 'RC5_MAX', value: 1900 }, { name: 'RC5_TRIM', value: 1500 }] },
    ])
  })
})
describe('flight modes', () => {
  it('finds the position of the switch as ArduPilot does', () => expect([0, 900, 1230, 1231, 1361, 1491, 1621, 1749, 1750, 2300].map(positionOf)).toEqual([-1, 0, 0, 1, 2, 3, 4, 4, 5, -1]))
  it('has Simple for TP’s modes only', () => expect(['AltHold', 'RTL', 'Smart RTL', 'Acro', 'Guided', 'Brake'].map(canBeSimple)).toEqual([true, true, true, false, false, false]))
  it('says where an aux switch is, the other way round where RC_OPTIONS reverses it', () => {
    expect([1100, 1500, 1900].map((v) => switchPlace(params({}), 7, v))).toEqual(['low', 'middle', 'high'])
    expect(switchPlace(params({ RC7_REVERSED: 1, RC_OPTIONS: 128 }), 7, 1900)).toBe('low')
    expect(switchPlace(params({ RC7_REVERSED: 1, RC_OPTIONS: 32 }), 7, 1900)).toBe('high')
  })
  it('reads the list someone typed', () => {
    expect(parseOptions(' rc7_option,\nRC7_OPTION\r\nrc13_option')).toEqual(['RC7_OPTION', 'RC13_OPTION'])
    expect(parseOptions(' \n')).toHaveLength(8)
  })
})
describe('serial ports', () => {
  it('has those over 9 as well, which TP misses', () => expect(portsOf(['SERIAL0_BAUD', 'SERIAL10_BAUD', 'SERIAL2_BAUD', 'SERIAL2_OPTIONS'])).toEqual([2, 10]))
  it('reads the UART names', () => expect([...parseUarts('UARTV1\nSERIAL0 OTG1  TX =1\nSERIAL1 UART7 TX*= 3\nSERIAL2 TX= 5\n')]).toEqual([[1, 'UART7']]))
  it('sets what a protocol wants, and says what it changed', () => {
    const [key, rule] = Object.entries(rules).find(([, r]) => r.PresetBaudRate > -1 && r.PresetOptionsByte > -1)!
    const p = params({ SERIAL2_BAUD: -5, SERIAL2_OPTIONS: -5 })
    expect(applyRule(rules, p, 2, Number(key), [rule.PresetBaudRate])).toEqual({
      writes: [{ name: 'SERIAL2_BAUD', value: rule.PresetBaudRate }, { name: 'SERIAL2_OPTIONS', value: rule.PresetOptionsByte }], changed: ['speed', 'options'], comment: rule.Comment,
    })
    // a speed this firmware doesn't have is left out
    expect(applyRule(rules, p, 2, Number(key), []).changed).toEqual(['options'])
    expect(applyRule(rules, p, 2, 9999, [])).toEqual({ writes: [], changed: [], comment: '' })
  })
  it('counts MAVLink', () => {
    expect(mavlinkPorts(params({ SERIAL1_PROTOCOL: 2, SERIAL2_PROTOCOL: 43, SERIAL3_PROTOCOL: 5 }), [1, 2, 3])).toBe(2)
    expect([crowded(3), crowded(4)?.slice(0, 25)]).toEqual([undefined, '5 ports are set to MAVLin'])
  })
})
describe('batteries', () => {
  it('shows two, those in use and one more', () => {
    const all = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i === 0 ? 'BATT_MONITOR' : `BATT${i + 1}_MONITOR`, 0]))
    expect(batteriesOf(params(all))).toEqual([1, 2])
    expect(batteriesOf(params({ ...all, BATT3_MONITOR: 4 }))).toEqual([1, 2, 3, 4])
    expect(batteriesOf(params({ ...all, BATT9_MONITOR: 4 }))).toHaveLength(9)
  })
  it('uses the names the vehicle has', () => {
    expect(batteryNames(params({ VOLT_DIVIDER: 1, BATT_VOLT_MULT: 1, BATT2_AMP_PERVOL: 1 }), 1).divider).toBe('VOLT_DIVIDER')
    expect(batteryNames(params({ BATT2_AMP_PERVOL: 1 }), 2).amps).toBe('BATT2_AMP_PERVOL')
  })
  it('finds battery 2’s own pins, factors and capacity, and its amps per volt where current firmware has it', () => {
    const p = params({ BATT_VOLT_PIN: 2, BATT_CURR_PIN: 3, BATT_VOLT_MULT: 10, BATT_AMP_PERVLT: 17, BATT_CAPACITY: 1, BATT2_MONITOR: 4, BATT2_VOLT_PIN: 13, BATT2_CURR_PIN: 4, BATT2_VOLT_MULT: 11, BATT2_AMP_PERVLT: 18, BATT2_CAPACITY: 2 })
    expect(batteryNames(p, 2)).toMatchObject({ monitor: 'BATT2_MONITOR', voltagePin: 'BATT2_VOLT_PIN', currentPin: 'BATT2_CURR_PIN', divider: 'BATT2_VOLT_MULT', amps: 'BATT2_AMP_PERVLT', capacity: 'BATT2_CAPACITY' })
    expect(calibrated(11, 12.6, 12)).toBeCloseTo(11.55, 6)
  })
  it('knows the modules and the boards’ ports', () => {
    expect([moduleOf(18.182, 36.364), moduleOf(Math.fround(10.10101), Math.fround(18.0018)), moduleOf(1, 2)]).toEqual([9, 4, 0])
    expect([portOf(14, 15, 4), portOf(14, 3, 3), portOf(14, 3, 4)]).toEqual([8, 8, -1])
  })
  it('lets go of battery 1’s pins as it is turned off, and waits for a reboot', () => {
    const p = params({ BATT_MONITOR: 4, BATT_VOLT_PIN: 2, BATT_CURR_PIN: 3, BATT_CAPACITY: 1 })
    expect(setMonitor(p, 1, 0)).toEqual([{ name: 'BATT_VOLT_PIN', value: -1 }, { name: 'BATT_CURR_PIN', value: -1 }, { name: 'BATT_MONITOR', value: 0 }])
    expect([needsReboot(p, 1, new Map([['BATT_MONITOR', 4]])), needsReboot(p, 1, new Map([['BATT_MONITOR', 3]])), needsReboot(params({ BATT_MONITOR: 4 }), 1, new Map())]).toEqual([false, true, true])
  })
  it('says what it reads', () => {
    expect(calibrated(10, 12.6, 12)).toBeCloseTo(10.5)
    expect([isUnknownCurrent(-0.01, false), isUnknownCurrent(0, true), isUnknownCurrent(0, false), isUnknownCurrent(3, true)]).toEqual([true, true, false, false])
    expect([currentText(3.456, false), currentText(23.45, false), currentText(0, true), remainingText(0, 0), remainingText(0, 5)]).toEqual(['3.46', '23.4', '–', '–', '0'])
  })
})
describe('compasses', () => {
  const p = params({ COMPASS_PRIO1_ID: 97539, COMPASS_PRIO2_ID: 131874, COMPASS_PRIO3_ID: 0, COMPASS_DEV_ID: 97539, COMPASS_DEV_ID2: 658945, COMPASS_DEV_ID3: 0, COMPASS_EXTERNAL: 1, COMPASS_EXTERN2: 0, COMPASS_ORIENT: 0,
    COMPASS_OFS_X: 5, COMPASS_OFS_Y: 0, COMPASS_OFS_Z: 0, COMPASS_OFS2_X: 0, COMPASS_OFS2_Y: 0, COMPASS_OFS2_Z: 0 })
  it('are listed by the vehicle’s order, with those that are gone', () => {
    const list = compassesOf(p, p.keys())
    expect(list.map((c, i) => [c.id, stateOf(c, i), c.external])).toEqual([[97539, 'Calibrated', true], [131874, 'Missing', undefined], [658945, 'Not calibrated', false]])
    expect(list[0]).toMatchObject({ name: 'DroneCAN compass', orient: 'COMPASS_ORIENT' })
  })
  it('are moved by writing the whole order', () => {
    expect(moved([1, 2, 3, 4], 3, -1)).toEqual([1, 2, 4, 3])
    expect(orderWrites(p, [2, 1]).map((w) => w.value)).toEqual([2, 1, 0])
  })
})
describe('control surfaces', () => {
  it('a plain plane has the five checks of ArduPilot’s guide', () => {
    const s = surfacesOf(params({ SERVO1_FUNCTION: 4, SERVO2_FUNCTION: 19, SERVO3_FUNCTION: 70, SERVO4_FUNCTION: 21 }))
    expect(s.map((x) => [x.servo, x.name])).toEqual([[1, 'Aileron'], [2, 'Elevator'], [4, 'Rudder']])
    expect(checksOf(s).map((c) => [c.action, c.expected, stepsOf(c).map((x) => x.question).join(' '), c.mode, c.canReverse])).toEqual([
      ['Roll stick right', 'Right aileron up, left aileron down', 'Does the right aileron go up? Does the left aileron go down?', 'MANUAL', true],
      ['Pitch stick back', 'Elevator up', 'Does the elevator go up?', 'MANUAL', true],
      ['Yaw stick right', 'Rudder right', 'Does the rudder go to the right?', 'MANUAL', true],
      ['Roll the aircraft right', 'Right aileron down, left aileron up', 'Does the right aileron go down? Does the left aileron go up?', 'FBWA', false],
      ['Lift the nose', 'Elevator down', 'Does the elevator go down?', 'FBWA', false],
    ])
  })
  it('a wing and a V-tail are asked of in their own words', () => {
    const asked = (p: Record<string, number>) => checksOf(surfacesOf(params(p))).flatMap((c) => stepsOf(c)).map((s) => s.question)
    expect(asked({ SERVO1_FUNCTION: 77, SERVO2_FUNCTION: 78 })).toEqual([
      'Does the right elevon go up?', 'Does the left elevon go down?', 'Does the right elevon go up?', 'Does the left elevon go up?',
      'Does the right elevon go down?', 'Does the left elevon go up?', 'Does the right elevon go down?', 'Does the left elevon go down?'])
    expect(asked({ SERVO1_FUNCTION: 79, SERVO2_FUNCTION: 80 }).slice(0, 4)).toEqual(['Does the right V-tail surface go up?', 'Does the left V-tail surface go up?', 'Does the right V-tail surface go to the right?', 'Does the left V-tail surface go to the right?'])
    expect(asked({ SERVO1_FUNCTION: 16, SERVO2_FUNCTION: 17 }).slice(0, 2)).toEqual(['Does the right spoiler go up?', 'Does the left spoiler stay closed?'])
    expect(asked({ SERVO1_FUNCTION: 2 })).toEqual(['Do the flaps go down?'])
    expect(checksOf(surfacesOf(params({ SERVO1_FUNCTION: 2, SERVO2_FUNCTION: 24, SERVO3_FUNCTION: 25 }))).map((c) => c.expected)).toContain('Flaps and flaperons down')
    expect([wayOf('spoiler', 'left', 'roll'), wayOf('spoiler', 'right', 'roll'), wayOf('spoiler', 'left', 'tilt-roll')]).toEqual(['still', 'up', 'up'])
  })
  it('asks about one surface at a time, and which output it is on where the function does not tell', () => {
    const steps = (p: Record<string, number>, known?: [number, 'left' | 'right'][]) => stepsOf(checksOf(surfacesOf(params(p)))[0]!, new Map(known)).map((s) => [s.side, s.servos, s.shared])
    const two = { SERVO1_FUNCTION: 4, SERVO2_FUNCTION: 4 }
    expect(steps(two)).toEqual([['right', [1, 2], false], ['left', [1, 2], false]])
    // the one found out leaves the other
    expect(steps(two, [[2, 'right']])).toEqual([['right', [2], false], ['left', [1], false]])
    expect(steps({ SERVO1_FUNCTION: 4 })).toEqual([['right', [1], true], ['left', [1], true]])
    // one output for both: the left one is still asked about once the right one was
    expect(steps({ SERVO1_FUNCTION: 4 }, [[1, 'right']])).toEqual([['right', [1], true], ['left', [1], true]])
    expect(steps({ SERVO1_FUNCTION: 77, SERVO2_FUNCTION: 78 })).toEqual([['right', [2], false], ['left', [1], false]])
  })
  it('reads a stick', () => expect([stickOf(params({}), 1, 1900), stickOf(params({ RC2_REVERSED: 1 }), 2, 1300), stickOf(params({ RC1_REV: -1, RC1_MIN: 1000, RC1_TRIM: 1500, RC1_MAX: 2000 }), 1, 1750)]).toEqual([1, 0.5, -0.5]))
})
describe('failsafe', () => {
  const named = (p: Map<string, { value: number }>, o: Record<string, string>) => (n: string) => (p.has(n) ? o[n] : undefined)
  it('tells a plane’s in its order', () => {
    const p = params({ THR_FAILSAFE: 1, FS_SHORT_TIMEOUT: 1.5, FS_SHORT_ACTN: 0, FS_LONG_TIMEOUT: 5, FS_LONG_ACTN: 1, FS_GCS_ENABL: 1, RTL_AUTOLAND: 0 })
    const o = named(p, { FS_SHORT_ACTN: 'CIRCLE/no change', FS_LONG_ACTN: 'RTL' })
    expect(whatHappens(p, 'radio', o)).toEqual({ title: 'Radio', warnings: ['RTL does not land by itself: RTL_AUTOLAND is 0.'], moments: [
      { at: '0 s', text: 'Nothing is heard. It carries on with what it was doing.' }, { at: '1.5 s', text: 'Then: CIRCLE/no change.' }, { at: '5 s', text: 'Still nothing. Then: RTL.' }] })
    expect(whatHappens(p, 'ground', o).moments.map((m) => m.at)).toEqual(['0 s', '5 s'])
  })
  it('tells a copter’s', () => {
    const p = params({ FS_THR_ENABLE: 0, FS_GCS_ENABLE: 1, FS_GCS_TIMEOUT: 5, BATT_LOW_VOLT: 21.6, BATT_LOW_MAH: 0, BATT_FS_LOW_ACT: 2, BATT_CRT_VOLT: 0, BATT_CRT_MAH: 400, BATT_FS_CRT_ACT: 1 })
    const o = named(p, { FS_GCS_ENABLE: 'Enabled always RTL', BATT_FS_LOW_ACT: 'RTL', BATT_FS_CRT_ACT: 'Land' })
    expect(whatHappens(p, 'radio', o).moments).toEqual([{ at: 'never', text: 'It does nothing when the radio is lost.' }])
    expect(whatHappens(p, 'ground', o).moments[1]).toEqual({ at: '5 s', text: 'Then: Enabled always RTL.' })
    expect(whatHappens(p, 'battery', o).moments).toEqual([{ at: '21.6 V', text: 'Then: RTL.' }, { at: '400 mAh', text: 'Then: Land.' }])
  })
})
