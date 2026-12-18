/**
 * A pack's voltage at a state of charge: each cell's resting voltage from a typical curve for its chemistry, less the
 * sag of drawing a power through the pack's internal resistance. TP Controls/PPS/BatteryModel.cs.
 */
/** 18650/21700 NMC cells, 4.2 V full; lithium polymer, 4.2 V; high-voltage lithium polymer, 4.35 V */
export const CHEMISTRIES = ['LiIon', 'LiPo', 'LiHV'] as const
export type BatteryChemistry = (typeof CHEMISTRIES)[number]
export const chemistryNames: Readonly<Record<BatteryChemistry, string>> = { LiIon: 'Li-ion', LiPo: 'LiPo', LiHV: 'LiHV' }

export interface BatteryModel {
  chemistry: BatteryChemistry
  /** in series */
  cells: number
  /** the whole pack's and its wiring's */
  resistanceOhm: number
}

/** Resting volts per cell at 0, 10, ... 100 % charge */
const curves: Readonly<Record<BatteryChemistry, readonly number[]>> = {
  LiIon: [3.00, 3.35, 3.48, 3.57, 3.65, 3.73, 3.81, 3.89, 3.98, 4.08, 4.20],
  LiPo: [3.27, 3.68, 3.73, 3.77, 3.80, 3.84, 3.87, 3.95, 4.02, 4.11, 4.20],
  LiHV: [3.35, 3.74, 3.80, 3.85, 3.89, 3.94, 3.99, 4.07, 4.15, 4.24, 4.35],
}

/** A cell's resting voltage at a state of charge (%, held to 0 to 100). */
export function cellVoltage(chemistry: BatteryChemistry, percent: number): number {
  const curve = curves[chemistry]
  const p = Math.max(0, Math.min(100, percent)) / 10
  const i = Math.min(9, Math.floor(p))
  return curve[i]! + (curve[i + 1]! - curve[i]!) * (p - i)
}
/** The mean of a cell's resting voltage from empty to full: what its mAh are worth in Wh. */
export function meanCellVoltage(chemistry: BatteryChemistry): number {
  let sum = 0
  for (let p = 0; p <= 100; p++) sum += cellVoltage(chemistry, p)
  return sum / 101
}

/**
 * The pack's voltage while it delivers `watts` at a state of charge: V = Voc − (P/V)·R, solved for V. NaN below 0 %
 * charge, or when the pack can't deliver the power at all.
 */
export function loadedVoltage({ chemistry, cells, resistanceOhm }: BatteryModel, percent: number, watts: number): number {
  if (!(percent >= 0)) return NaN
  const open = cells * cellVoltage(chemistry, percent)
  const root = open * open - 4 * Math.max(0, watts) * Math.max(0, resistanceOhm)
  return root < 0 ? NaN : (open + Math.sqrt(root)) / 2
}

/**
 * The cells in series of a pack reading `volts` under `watts` at a state of charge, the count whose predicted voltage is
 * nearest; 0 when the reading says nothing.
 */
export function cellsFrom(volts: number, percent: number, watts: number, chemistry: BatteryChemistry, resistanceOhm: number): number {
  if (!(volts > 2) || Number.isNaN(percent)) return 0
  let best = 0
  let nearest = Infinity
  for (let cells = 1; cells <= 24; cells++) {
    const off = Math.abs(loadedVoltage({ chemistry, cells, resistanceOhm }, Math.max(0, percent), watts) - volts)
    if (off < nearest) {
      nearest = off
      best = cells
    }
  }
  // none is within half a cell of the reading
  return nearest <= cellVoltage(chemistry, 50) / 2 ? best : 0
}
