import { expect, it } from 'vitest'
import { afterTune, initialTune, tuneDefaults, tuneError } from '../../src/setup/initial-tune.ts'

const params = (...names: string[]) => new Map(names.map((n) => [n, { value: 0 }]))
const of = (i = {}, v = {}) => Object.fromEntries(initialTune({ ...tuneDefaults, ...i }, { plane: false, major: 4, params: params('ATC_ACCEL_P_MAX'), ...v }).map((w) => [w.name, Math.round(w.value * 1e6) / 1e6]))
/** Worked out from the formulas in ConfigInitialParams.cs calc_values, by hand for a 9 inch prop and a 4S LiPo. */
it('has TP’s values for TP’s defaults', () => {
  expect(of()).toEqual({
    ACRO_YAW_P: 3.1, ATC_ACCEL_P_MAX: 125900, ATC_ACCEL_R_MAX: 125900, ATC_ACCEL_Y_MAX: 27900,
    ATC_RAT_PIT_FLTD: 23, ATC_RAT_PIT_FLTE: 0, ATC_RAT_PIT_FLTT: 23, ATC_RAT_RLL_FLTD: 23, ATC_RAT_RLL_FLTE: 0, ATC_RAT_RLL_FLTT: 23, ATC_RAT_YAW_FLTD: 0, ATC_RAT_YAW_FLTE: 2, ATC_RAT_YAW_FLTT: 23,
    ATC_THR_MIX_MAN: 0.1, INS_ACCEL_FILTER: 10, INS_GYRO_FILTER: 46, MOT_THST_EXPO: 0.58, MOT_THST_HOVER: 0.2, BATT_ARM_VOLT: 14.7, BATT_CRT_VOLT: 14, BATT_LOW_VOLT: 14.4, MOT_BAT_VOLT_MAX: 16.8, MOT_BAT_VOLT_MIN: 13.2,
  })
})
it('stays within TP’s limits for large and small props', () => {
  expect(of({ prop: 30 })).toMatchObject({ ATC_ACCEL_Y_MAX: 9000, INS_GYRO_FILTER: 20, ATC_RAT_PIT_FLTD: 10, MOT_THST_EXPO: 0.77 })
  expect(of({ prop: 40 })).toMatchObject({ ATC_ACCEL_Y_MAX: 8000, MOT_THST_EXPO: 0.8 })
  expect(of({ prop: 3 })).toMatchObject({ INS_GYRO_FILTER: 115, ATC_RAT_PIT_FLTD: 57.5 })
})
it('has a quadplane’s names, 4.7’s in degrees and 3.x’s filters', () => {
  expect(Object.keys(of({}, { plane: true, params: params('Q_A_ACCEL_P_MAX') })).filter((n) => n.startsWith('Q_'))).toHaveLength(17)
  expect(of({}, { params: params() })).toMatchObject({ ATC_ACC_P_MAX: 1259, ATC_ACC_Y_MAX: 279 })
  expect(of({}, { major: 3 })).toMatchObject({ ATC_RAT_PIT_FILT: 23, ATC_RAT_YAW_FILT: 2 })
})
it('adds T-Motor’s and the suggested ones, the latter for a copter on 4.x only', () => {
  expect(of({ tmotor: true })).toMatchObject({ MOT_THST_EXPO: 0.2, MOT_PWM_MIN: 1100, MOT_PWM_MAX: 1940 })
  expect(of({ suggested: true })).toMatchObject({ BATT_FS_LOW_ACT: 2, FENCE_TYPE: 7 })
  expect(of({ suggested: true }, { plane: true })).not.toHaveProperty('FENCE_TYPE')
})
it('refuses what can’t be', () => {
  expect(tuneError({ ...tuneDefaults, prop: 0 })).toBe('Prop size must be larger than zero.')
  expect(tuneError({ ...tuneDefaults, cells: 0.5 })).toBe('Battery cell count must be at least 1.')
  expect(tuneError(tuneDefaults)).toBeUndefined()
})
it('says what to do after the first flight', () => {
  expect(afterTune({ plane: false, major: 4, params: params('PSC_D_ACC_P') })[2]).toBe('Set PSC_D_ACC_P to 0.1*MOT_THST_HOVER')
  expect(afterTune({ plane: true, major: 4, params: params() }).slice(1)).toEqual(['Set Q_A_THR_MIX_MAN to 0.5', 'Set Q_P_ACCZ_P to Q_M_THST_HOVER', 'Set Q_P_ACCZ_I to 2*Q_M_THST_HOVER'])
})
