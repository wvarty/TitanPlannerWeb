/** Initial Tune Parameters. TP ConfigInitialParams.cs, its formulas to the letter. */
import type { ParamValues, Write } from './types.ts'

export interface TuneInput { prop: number; cells: number; cellMax: number; cellMin: number; tmotor: boolean; suggested: boolean }
export interface TuneVehicle { plane: boolean; /** the firmware's major version */ major: number | undefined; params: ParamValues }
export const batteryTypes = {
  LiPo: { cellMax: 4.2, cellMin: 3.3 }, LiPoHV: { cellMax: 4.35, cellMin: 3.3 }, LiIon: { cellMax: 4.1, cellMin: 2.8 },
} as const
export const tuneDefaults: TuneInput = { prop: 9, cells: 4, ...batteryTypes.LiPo, tmotor: false, suggested: false }

const toHundred = (v: number) => {
  const up = v + 50
  return Math.round(up - (up % 100))
}
/** .NET's Math.Round: a half goes to the even neighbor */
const round = (v: number, digits = 0) => {
  const by = 10 ** digits, x = v * by, down = Math.floor(x)
  return (x - down === 0.5 ? down + (down % 2) : Math.round(x)) / by
}

export function tuneError(i: TuneInput): string | undefined {
  if (!(i.prop > 0)) return 'Prop size must be larger than zero.'
  return i.cells >= 1 ? undefined : 'Battery cell count must be at least 1.'
}

/** The values in TP's order. Those the vehicle doesn't have are in it too, as in TP's, whose compare window then leaves them out. */
export function initialTune(i: TuneInput, v: TuneVehicle): Write[] {
  const p = i.prop
  const accelY = Math.max(8000, toHundred(-900 * p + 36000))
  const accelP = Math.max(10000, toHundred(-2.613267 * p ** 3 + 343.39216 * p ** 2 - 15083.7121 * p + 235771))
  const gyro = Math.max(20, round(289.22 * p ** -0.838))
  const filter = Math.max(10, gyro / 2)
  const expo = i.tmotor ? 0.2 : Math.min(round(0.15686 * Math.log(p) + 0.23693, 2), 0.8)
  const atc = v.plane ? 'Q_A' : 'ATC', mot = v.plane ? 'Q_M' : 'MOT'
  const four = v.major === 4
  // 4.7 renamed them, and has them in degrees
  const old = v.params.has(`${atc}_ACCEL_P_MAX`)
  const list: [string, number][] = [
    ['ACRO_YAW_P', (0.5 * accelY) / 4500],
    ...(old ? [[`${atc}_ACCEL_P_MAX`, accelP], [`${atc}_ACCEL_R_MAX`, accelP], [`${atc}_ACCEL_Y_MAX`, accelY]] as [string, number][]
      : [[`${atc}_ACC_P_MAX`, accelP / 100], [`${atc}_ACC_R_MAX`, accelP / 100], [`${atc}_ACC_Y_MAX`, accelY / 100]] as [string, number][]),
    // the filters have other names in 3.x
    ...(four
      ? (['PIT', 'RLL'] as const).flatMap((a): [string, number][] => [[`${atc}_RAT_${a}_FLTD`, filter], [`${atc}_RAT_${a}_FLTE`, 0], [`${atc}_RAT_${a}_FLTT`, filter]])
        .concat([[`${atc}_RAT_YAW_FLTD`, 0], [`${atc}_RAT_YAW_FLTE`, 2], [`${atc}_RAT_YAW_FLTT`, filter]])
      : [[`${atc}_RAT_PIT_FILT`, filter], [`${atc}_RAT_RLL_FILT`, filter], [`${atc}_RAT_YAW_FILT`, 2]] as [string, number][]),
    [`${atc}_THR_MIX_MAN`, 0.1], ['INS_ACCEL_FILTER', 10], ['INS_GYRO_FILTER', gyro], [`${mot}_THST_EXPO`, expo], [`${mot}_THST_HOVER`, 0.2],
    ['BATT_ARM_VOLT', (i.cells - 1) * 0.1 + (i.cellMin + 0.3) * i.cells], ['BATT_CRT_VOLT', (i.cellMin + 0.2) * i.cells], ['BATT_LOW_VOLT', (i.cellMin + 0.3) * i.cells],
    [`${mot}_BAT_VOLT_MAX`, i.cellMax * i.cells], [`${mot}_BAT_VOLT_MIN`, i.cellMin * i.cells],
    ...(i.tmotor ? [[`${mot}_PWM_MIN`, 1100], [`${mot}_PWM_MAX`, 1940]] as [string, number][] : []),
    ...(i.suggested && four && !v.plane ? [['BATT_FS_CRT_ACT', 1], ['BATT_FS_LOW_ACT', 2], ['FENCE_ACTION', 3], ['FENCE_ALT_MAX', 120], ['FENCE_ENABLE', 1], ['FENCE_RADIUS', 150], ['FENCE_TYPE', 7]] as [string, number][] : []),
  ]
  return list.map(([name, value]) => ({ name, value }))
}

/** What to do after the first flight. */
export function afterTune(v: TuneVehicle): string[] {
  const atc = v.plane ? 'Q_A' : 'ATC', psc = v.plane ? 'Q_P' : 'PSC', hover = v.plane ? 'Q_M_THST_HOVER' : 'MOT_THST_HOVER'
  return [
    'Written. Check the parameters before you fly. After the first flight, landed and disarmed:', `Set ${atc}_THR_MIX_MAN to 0.5`,
    // the 4.7 acceleration gains were renamed and are 10x smaller
    ...(v.params.has(`${psc}_D_ACC_P`) ? [`Set ${psc}_D_ACC_P to 0.1*${hover}`, `Set ${psc}_D_ACC_I to 0.2*${hover}`] : [`Set ${psc}_ACCZ_P to ${hover}`, `Set ${psc}_ACCZ_I to 2*${hover}`]),
  ]
}
