import { describe, expect, it } from 'vitest'
import { MAV_PARAM_TYPE } from '../../src/mavlink/generated/enums.ts'
import type { ParamMeta } from '../../src/params/metadata.ts'
import type { Param } from '../../src/params/param.ts'
import { changedByNewParamWarning, changedByOldParam, newIn47 } from '../../src/tuning/changes47.ts'
import {
  broughtBy, doubled, kindOf, limitsOf, lockedTo, shownCards, shownRow, startsLocked, stateLine, stillChanged, unitOf, withChange,
} from '../../src/tuning/changes.ts'
import { ATERYX, COPTER, namesOf, PLANE, ROVER, testPulse, trackerOutput, trackerPage, type TuningPage } from '../../src/tuning/pages.ts'
import { shownSimple, SIMPLE, simpleWrites } from '../../src/tuning/simple.ts'

const vehicle = (o: Record<string, number | [number, number]>): Map<string, Param> =>
  new Map(Object.entries(o).map(([name, v]) => [name, { name, value: Array.isArray(v) ? v[0] : v, type: Array.isArray(v) ? v[1] : MAV_PARAM_TYPE.REAL32 }]))
const meta = (o: Partial<ParamMeta>): ParamMeta => ({
  name: 'X', vehicle: 'ArduCopter2', humanName: '', description: '', units: '', rangeText: '', range: undefined, increment: undefined, values: undefined, bitmask: undefined, user: '', rebootRequired: false, readOnly: false, ...o,
})
const find = (page: TuningPage, card: string, label: string) => page.cards.find((c) => c.title === card)!.rows.find((r) => r.label === label)!

describe('what a page shows', () => {
  it('has the first name the vehicle has, and no card without one', () => {
    const cards = shownCards(PLANE, vehicle({ RLL_RATE_P: 0.08, RLL_RATE_IMAX: 0.666, THR_MAX: 100 }))
    expect(cards.map((c) => [c.card.title, c.rows.map((r) => `${r.row.label}=${r.param.name}/${r.scale}`)])).toEqual([
      ['Roll PID', ['P=RLL_RATE_P/1', 'I max=RLL_RATE_IMAX/1']], ['Throttle', ['Max=THR_MAX/1']],
    ])
  })
  it('scales the older of two parameters that changed units', () => {
    expect(shownRow(find(PLANE, 'Roll PID', 'I max'), vehicle({ RLL2SRV_IMAX: 3000 }))?.scale).toBe(100)
    expect(shownRow(find(PLANE, 'Navigation angles', 'Bank max'), vehicle({ LIM_ROLL_CD: 4500 }))?.scale).toBe(100)
    expect(shownRow(find(COPTER, 'Throttle accel (accel to motor)', 'I max'), vehicle({ PSC_ACCZ_IMAX: 800 }))?.scale).toBe(10)
    expect(shownRow(find(COPTER, 'Throttle accel (accel to motor)', 'I max'), vehicle({ PSC_D_ACC_IMAX: 0.8 }))?.scale).toBe(1)
    expect(shownRow(find(COPTER, 'Rate roll', 'I max'), vehicle({ ATC_RAT_RLL_IMAX: 0.5 }))?.scale).toBe(1)
  })
  it('has every copter name TP has, a plane with hover its own', () => {
    const names = namesOf(COPTER)
    for (const n of ['PSC_NE_POS_P', 'Q_P_NE_POS_P', 'HLD_LAT_P', 'LOITER_LAT_D', 'PSC_VELXY_IMAX', 'Q_P_D_ACC_IMAX', 'THR_RATE_P', 'Q_P_VELZ_P', 'PSC_D_POS_P', 'WP_SPD_DN', 'Q_WP_RADIUS_M',
      'Q_LOIT_SPEED_MS', 'CH6_OPT', 'RC10_OPTION', 'INS_HNTCH_HMNCS', 'INS_LOG_BAT_OPT', 'ATC_RAT_PIT_FILT', 'Q_A_RAT_YAW_FLTT', 'Q_A_ACC_R_MAX', 'Q_A_INPUT_TC']) expect(names).toContain(n)
    expect(namesOf(ROVER)).toContain('RNGFND_TURN_ANGL')
    expect(namesOf(ATERYX)).toEqual(expect.arrayContaining(['ROLL_RATE_KP', 'EH_RANGE', 'LND_APCH_SPD']))
    for (const page of [PLANE, COPTER, ROVER, ATERYX]) expect(new Set(namesOf(page)).size).toBe(namesOf(page).length)
  })
})

describe('kindOf, TP TuningLayout Describe', () => {
  const row = (type: number, choice = false) => ({ row: { label: 'x', names: ['X'], ...(choice && { choice }) }, at: 0, param: { name: 'X', value: 0, type }, scale: 1 })
  const values = { areBits: false, all: [{ value: 0, name: 'Off' }, { value: 1, name: 'On' }] }
  it('is a list where the options are all it can be', () => {
    expect(kindOf(row(MAV_PARAM_TYPE.INT8), meta({ values })).kind).toBe('options')
    expect(kindOf(row(MAV_PARAM_TYPE.INT8), meta({ values, range: { min: 0, max: 100 } })).kind).toBe('number')
    expect(kindOf(row(MAV_PARAM_TYPE.REAL32), meta({ values })).kind).toBe('number')
    expect(kindOf(row(MAV_PARAM_TYPE.REAL32, true), meta({ values })).kind).toBe('options')
  })
  it('is ticks for a set of bits, and a number without documentation', () => {
    expect(kindOf(row(MAV_PARAM_TYPE.INT16), meta({ values, bitmask: { areBits: true, all: values.all } })).kind).toBe('bits')
    expect(kindOf(row(MAV_PARAM_TYPE.INT16, true), undefined)).toEqual({ kind: 'number' })
  })
})

describe('limitsOf', () => {
  const shown = (names: string[], o: object, scale = 1) => ({ row: { label: 'x', names, ...o }, at: 0, param: { name: 'X', value: 0, type: 9 }, scale })
  it("divides a documented range and step by the row's scale", () => {
    expect(limitsOf(shown(['X'], {}, 100), meta({ range: { min: 0, max: 4500 }, increment: 100 }))).toEqual({ min: 0, max: 45, step: 1, decimals: 0 })
  })
  it('steps a gain finely, and a documented whole step as documented', () => {
    expect(limitsOf(shown(['X'], { step: 0.001 }), meta({ range: { min: 0.01, max: 0.5 }, increment: 0.005 }))).toEqual({ min: 0.01, max: 0.5, step: 0.001, decimals: 3 })
    expect(limitsOf(shown(['X'], { step: 0.001 }), meta({ increment: 50 })).step).toBe(50)
    expect(limitsOf(shown(['X'], { min: -45, max: 45, step: 0.1 }), undefined)).toEqual({ min: -45, max: 45, step: 0.1, decimals: 1 })
    expect(limitsOf(shown(['X'], {}), undefined)).toEqual({ step: 0.01, decimals: 2 })
  })
  it('says units, but not of a gain', () => {
    expect(unitOf(shown(['X'], { unit: 's' }), meta({ units: 'm/s' }))).toBe('m/s')
    expect(unitOf(shown(['X'], {}), meta({ units: 'deg/s/s' }))).toBe('\u00b0/s/s')
    expect(unitOf(shown(['X'], {}), meta({ units: 'rad/s' }))).toBe('')
    expect(unitOf(shown(['X'], { unit: 'deg' }, 100), meta({ units: 'cdeg' }))).toBe('\u00b0')
  })
})

describe('changes', () => {
  const params = vehicle({ ATC_RAT_RLL_P: 0.135, ATC_RAT_PIT_P: 0.135, ATC_ANG_RLL_P: 4.5, ATC_ANG_PIT_P: 4.5, ATC_ACC_R_MAX: 1100, RC7_OPTION: 0 })
  it('is no change at the value the vehicle has, as a float has it', () => {
    const one = withChange(new Map(), params, 'ATC_RAT_RLL_P', 0.2)
    expect([...one]).toEqual([['ATC_RAT_RLL_P', 0.2]])
    expect(withChange(one, params, 'ATC_RAT_RLL_P', Math.fround(0.135)).size).toBe(0)
  })
  it('takes the other axis along while they are locked', () => {
    expect([...withChange(new Map(), params, 'ATC_RAT_PIT_P', 0.15, true)]).toEqual([['ATC_RAT_PIT_P', 0.15], ['ATC_RAT_RLL_P', 0.15]])
    expect([...withChange(new Map(), params, 'ATC_RAT_PIT_P', 0.15, false)]).toEqual([['ATC_RAT_PIT_P', 0.15]])
    // not one the vehicle doesn't have
    expect([...withChange(new Map(), vehicle({ RATE_RLL_P: 1 }), 'RATE_RLL_P', 2, true)]).toEqual([['RATE_RLL_P', 2]])
  })
  it('locks what TP locks', () => {
    expect(lockedTo('Q_A_RAT_RLL_FLTD')).toBe('Q_A_RAT_PIT_FLTD')
    expect(lockedTo('STB_PIT_P')).toBe('STB_RLL_P')
    expect(lockedTo('ATC_ACC_R_MAX')).toBeUndefined()
    expect(lockedTo('PTCH_RATE_P')).toBeUndefined()
  })
  it('starts locked where the axes are alike, and never for a helicopter', () => {
    expect(startsLocked(COPTER, params)).toBe(true)
    expect(startsLocked(COPTER, new Map([...params, ...vehicle({ ATC_RAT_PIT_P: 0.2 })]))).toBe(false)
    expect(startsLocked(COPTER, new Map([...params, ...vehicle({ H_SW_TYPE: 3 })]))).toBe(false)
    expect(startsLocked(PLANE, params)).toBe(false)
  })
  it('forgets what the vehicle has taken', () => {
    const changes = withChange(new Map(), params, 'ATC_RAT_RLL_P', 0.2)
    expect(stillChanged(changes, params)).toBe(changes)
    expect(stillChanged(changes, vehicle({ ATC_RAT_RLL_P: Math.fround(0.2) })).size).toBe(0)
  })
  it('asks of an amount that more than doubles, by its size', () => {
    const p = vehicle({ A: 1, B: -25, C: 0, D: 1, E: 3 })
    expect(doubled(new Map([['A', 2.1], ['B', -24], ['C', 0.1], ['D', -50], ['E', 9]]), p, (n) => n !== 'E')).toEqual(['A', 'C', 'D'])
  })
  it('reads what an enable brings', () => {
    const p = vehicle({ INS_HNTCH_ENABLE: 1 })
    expect(broughtBy('INS_HNTCH_ENABLE', 1, COPTER, p)).toContain('INS_HNTCH_FREQ')
    expect(broughtBy('INS_HNTCH_ENABLE', 0, COPTER, p)).toEqual([])
    expect(broughtBy('INS_NOTCH_FREQ', 1, COPTER, p)).toEqual([])
  })
  it('says how it stands', () => {
    expect(stateLine({ changes: 1 })).toEqual({ text: '1 change to write', tone: 'changed' })
    expect(stateLine({ changes: 2, writing: 2 }).text).toBe('Writing 2 parameters\u2026')
    expect(stateLine({ changes: 2, failed: 1 })).toEqual({ text: '1 parameter not written. Try again.', tone: 'wrong' })
    expect(stateLine({ changes: 0, missing: 3 }).text).toBe('3 parameters did not come from the vehicle. Try again.')
    expect(stateLine({ changes: 0, written: true }).text).toBe('Written to the vehicle')
  })
})

describe('4.7 changes', () => {
  it('finds a parameter by either name', () => {
    expect(changedByOldParam('WPNAV_SPEED')).toBe('WP_SPD')
    expect(changedByNewParamWarning('WP_SPD')).toBe('WPNAV_SPEED \u2192 WP_SPD: units changed from cm/s to m/s')
    expect(changedByNewParamWarning('ATC_RAT_RLL_P')).toBeUndefined()
  })
  it('speaks on 4.7 and later, not of a name alone', () => {
    expect(newIn47('PSC_D_ACC_P', 'ArduCopter V4.7.2 (abcd1234)')).toBe('New in 4.7: value is now 10x smaller')
    expect(newIn47('PSC_D_ACC_P', 'ArduCopter V4.6.3')).toBeUndefined()
    expect(newIn47('PSC_NE_VEL_P', 'ArduCopter V4.7.2')).toBeUndefined()
    expect(newIn47('PSC_D_ACC_P', '')).toBeUndefined()
  })
})

describe('copter Basic Tuning', () => {
  it('has the ones TP has in acsimplepids.xml', () => {
    expect(SIMPLE.map((s) => s.name)).toEqual(['RC_FEEL_RP', 'ATC_INPUT_TC', 'RATE_RLL_P', 'ATC_RAT_RLL_P', 'THR_MID', 'MOT_THST_HOVER', 'THR_ACCEL_P', 'ACCEL_Z_P', 'PSC_ACCZ_P', 'PSC_D_ACC_P'])
  })
  it('sets the gains that go with one', () => {
    const p = vehicle({ PSC_D_ACC_P: 0.05, PSC_D_ACC_I: 0.1, ATC_RAT_RLL_P: 0.1, ATC_RAT_RLL_I: 0.1, ATC_RAT_PIT_P: 0.1 })
    expect(simpleWrites(SIMPLE.at(-1)!, 0.06, p)).toEqual([['PSC_D_ACC_P', 0.06], ['PSC_D_ACC_I', 0.12]])
    expect(simpleWrites(SIMPLE[3]!, 0.2, p)).toEqual([['ATC_RAT_RLL_P', 0.2], ['ATC_RAT_RLL_I', 0.2], ['ATC_RAT_PIT_P', 0.2]])
  })
  it("goes over the documented range, and to the vehicle's value outside it", () => {
    const [s] = shownSimple(vehicle({ MOT_THST_HOVER: 0.1 }), () => meta({ range: { min: 0.2, max: 0.8 } }))
    expect(s).toMatchObject({ least: 0.1, most: 0.8, step: 0.01, decimals: 2 })
    expect(shownSimple(vehicle({ PSC_D_ACC_P: 0.05 }), () => undefined)[0]).toMatchObject({ least: 0.02, most: 0.075, step: 0.001, decimals: 3 })
  })
})

describe('tracker', () => {
  it("has a servo's limits on the output it is on", () => {
    const params = vehicle({ SERVO5_FUNCTION: 71, SERVO5_MIN: 1100, RC1_MIN: 1000, SERVO2_MIN: 1200, SERVO5_REVERSED: 1 })
    const value = (n: string) => params.get(n)?.value
    expect([trackerOutput('yaw', value), trackerOutput('pitch', value)]).toEqual([5, 2])
    const [yaw, pitch] = shownCards(trackerPage(value), params)
    expect(yaw!.rows.map((r) => r.param.name)).toEqual(['SERVO5_MIN', 'SERVO5_REVERSED'])
    expect(pitch!.rows.map((r) => r.param.name)).toEqual(['SERVO2_MIN'])
    expect(kindOf(yaw!.rows[1]!, undefined)).toEqual({ kind: 'tick', on: 1, off: 0 })
  })
  it('reverses an old one with -1', () => {
    const params = vehicle({ RC1_REV: -1 })
    const [yaw] = shownCards(trackerPage((n) => params.get(n)?.value), params)
    expect(kindOf(yaw!.rows[0]!, undefined)).toEqual({ kind: 'tick', on: -1, off: 1 })
  })
  it('tests as far between the ends as the slider is', () => {
    expect(testPulse(0.25, 1000, 2000, false)).toBe(1250)
    expect(testPulse(0.25, 1000, 2000, true)).toBe(1750)
  })
})
