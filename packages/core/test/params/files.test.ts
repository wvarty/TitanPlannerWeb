/** Ports TP ParamFileLoadTests.cs; the files are ParamFile.cs's and the comparison paramcompare.cs's. */
import { describe, expect, it } from 'vitest'
import { MAV_PARAM_TYPE } from '../../src/mavlink/generated/enums.ts'
import { compareParams, hasIssues, isCalibration, NOT_LISTED, readParamFile, reportSections, sameParamValue, sortParamFile, writeParamFile, type ReportSection } from '../../src/params/files.ts'
import { isSystemId } from '../../src/params/names.ts'

const real = MAV_PARAM_TYPE.REAL32
const sorting = (vehicle: Record<string, number>, file: Record<string, number>, readOnly = '', wide = '') =>
  sortParamFile(new Map(Object.entries(file)), {
    current: (n) => (Object.hasOwn(vehicle, n) ? { value: vehicle[n]!, type: real } : undefined),
    isReadOnly: (n) => n === readOnly, range: (n) => (n === wide ? { min: 0, max: 50 } : undefined),
  })
const sort = (file: Record<string, number>) => sorting({ SAME: 1, CHANGED: 3, STAT_BOOTCNT: 4, WIDE: 10, FORMAT_VERSION: 16 }, file, 'STAT_BOOTCNT', 'WIDE')
const names = (l: (readonly [string, number])[]) => l.map((v) => v[0]).join(',')
const rows = (s: ReportSection) => s.rows.map((r) => r.join('|')).join('; ')

describe('ParamFileLoadTests', () => {
  it('SortsAFileAgainstTheVehicle', () => {
    const r = sort({ SAME: 1, CHANGED: 2, STAT_BOOTCNT: 5, WIDE: 100, Q_M_PWM_MIN: 1000, FORMAT_VERSION: 12 })
    expect(r.unchanged).toBe(1)
    expect([names(r.load), names(r.readOnly), names(r.missing)]).toEqual(['CHANGED', 'STAT_BOOTCNT', 'Q_M_PWM_MIN'])
    expect(r.outOfRange).toMatchObject([{ name: 'WIDE', max: 50 }])
    expect(hasIssues(r)).toBe(true)
  })
  it('ValuesAlreadyMatchingAreNotReported', () => {
    const r = sort({ STAT_BOOTCNT: 4, WIDE: 10 })
    expect([r.unchanged, hasIssues(r)]).toEqual([2, false])
  })
  it('SensorCalibrationAndIdsAreTheFlightControllersOwn', () => {
    for (const n of ['INS_ACCOFFS_X', 'INS_ACC2SCAL_Z', 'INS_ACC3OFFS_Y', 'INS_GYROFFS_Z', 'INS_GYR2OFFS_X',
      'INS_ACC_ID', 'INS_GYR3_ID', 'INS_ACC1_CALTEMP', 'INS_GYR2_CALTEMP', 'INS_TCAL1_ENABLE',
      'INS4_ACC_ID', 'AHRS_TRIM_X', 'COMPASS_OFS_X', 'COMPASS_OFS3_Z', 'COMPASS_DIA2_Y',
      'COMPASS_ODI_Z', 'COMPASS_MOT3_X', 'COMPASS_SCALE', 'COMPASS_SCALE2', 'COMPASS_DEV_ID',
      'COMPASS_DEV_ID8', 'COMPASS_PRIO1_ID', 'BARO1_DEVID', 'BARO2_GND_PRESS', 'ARSPD2_OFFSET']) expect(isCalibration(n), n).toBe(true)
    for (const n of ['INS_ACCEL_FILTER', 'INS_GYRO_FILTER', 'INS_TCAL_OPTIONS', 'INS_POS1_X', 'INS_GYR_CAL',
      'INS_USE2', 'INS_HNTCH_ENABLE', 'COMPASS_ORIENT', 'COMPASS_MOTCT', 'COMPASS_OFFS_MAX',
      'COMPASS_USE', 'COMPASS_EXTERNAL', 'BARO_PRIMARY', 'BARO1_WCF_ENABLE', 'ARSPD_TYPE',
      'BATT_MONITOR', 'BATT_CAPACITY', 'BATT_VOLT_MULT', 'BATT2_AMP_PERVLT', 'BATT_AMP_OFFSET',
      'STAT_FLTTIME', 'MAV_SYSID', 'MAV_GCS_SYSID', 'SYSID_THISMAV', 'BRD_SERIAL_NUM', 'RC1_MIN']) expect(isCalibration(n), n).toBe(false)
  })
  it('SystemIdUnderEitherName', () => {
    expect(['MAV_SYSID', 'SYSID_THISMAV', 'MAV_GCS_SYSID', 'SYSID_MYGCS'].map(isSystemId)).toEqual([true, true, false, false])
  })
  it('TheFlightControllersOwnValuesAreKeptApart', () => {
    const r = sorting({ INS_ACCOFFS_X: 0.1, MAV_SYSID: 2, INS_ACCEL_FILTER: 20, AHRS_TRIM_X: 0 },
      { INS_ACCOFFS_X: 0.25, MAV_SYSID: 1, INS_ACCEL_FILTER: 10, AHRS_TRIM_X: 0, COMPASS_OFS3_X: 100 })
    expect([names(r.own), [...r.ownMissing].join(), names(r.load)]).toEqual(['COMPASS_OFS3_X,INS_ACCOFFS_X', 'COMPASS_OFS3_X', 'INS_ACCEL_FILTER,MAV_SYSID'])
    expect([r.missing.length, r.unchanged, hasIssues(r)]).toEqual([0, 1, true])
    const [calibration] = reportSections(r)
    expect(calibration.title).toBe('Calibration')
    expect(calibration.columns).toEqual(['Parameter', 'File', 'Vehicle'])
    expect(rows(calibration)).toBe(`COMPASS_OFS3_X|100|${NOT_LISTED}; INS_ACCOFFS_X|0.25|0.1`)
  })
  it('ATableForEachThingToDecide', () => {
    const s = reportSections(sort({ STAT_BOOTCNT: 5, WIDE: 100, Q_M_PWM_MIN: 1000, Q_A_RAT_RLL_P: 0.25 }))
    expect(s.map((a) => a.title)).toEqual(['Calibration', 'Out of range', 'Not on the vehicle'])
    expect(s[0].rows).toHaveLength(0)
    expect(s[1].columns).toEqual(['Parameter', 'File', 'Vehicle', 'Range'])
    expect(rows(s[1])).toBe('WIDE|100|10|0 to 50')
    expect(s[2].columns).toEqual(['Parameter', 'File'])
    expect(rows(s[2])).toBe('Q_A_RAT_RLL_P|0.25; Q_M_PWM_MIN|1000')
  })
  it('OnlyReadOnlyValuesAskNothing', () => {
    const r = sort({ STAT_BOOTCNT: 5 })
    expect([r.readOnly.length, hasIssues(r)]).toEqual([1, false])
  })
})

describe('.param files', () => {
  it('come back the same, by name', () => {
    const params = new Map([['BATT2_MONITOR', 4], ['ACRO_YAW_P', 4.5], ['BATT_MONITOR', -1], ['TINY', 0.00001], ['BIG', 16777217]])
    const text = writeParamFile(params)
    expect(text).toBe('ACRO_YAW_P,4.5\r\nBATT_MONITOR,-1\r\nBATT2_MONITOR,4\r\nBIG,16777217\r\nTINY,1E-05\r\n')
    expect(readParamFile(text)).toEqual(new Map([...params].sort()))
    expect(writeParamFile(readParamFile(text))).toBe(text)
  })
  it('are read whoever wrote them, without what a vehicle keeps for itself', () => {
    expect(readParamFile('\uFEFF# note\nA 1\nB,\t2.5 # more\n\nC\nGND_TEMP,3\nFORMAT_VERSION 16\nBARO1_GND_PRESS,1\nA,7')).toEqual(new Map([['A', 7], ['B', 2.5]]))
    expect(() => readParamFile('A,x')).toThrow('Invalid number on param A : x')
  })
  it('are compared by what a float can hold', () => {
    const vehicle = [{ name: 'B', value: 0.1234568, type: real }, { name: 'A', value: 1, type: real }, { name: 'D', value: 1, type: real }, { name: 'I', value: 16777217, type: MAV_PARAM_TYPE.INT32 }]
    expect(compareParams(vehicle, new Map([['B', 0.123456789], ['A', 2], ['C', 3], ['I', 16777216]])))
      .toEqual([{ name: 'A', value: 1, newValue: 2 }, { name: 'I', value: 16777217, newValue: 16777216 }])
    expect(sameParamValue(0.1, Math.fround(0.1))).toBe(true)
    expect(sameParamValue(0.1, 0.1001)).toBe(false)
  })
})
