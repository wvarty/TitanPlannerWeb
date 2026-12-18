/** The four round gauges. TP GCSViews/FlightData.cs tabPage1_Resize and the AGauges of FlightData.Designer.cs. */
export interface Scale { min: number; max: number; /** between numbers */ major: number; /** degrees clockwise from the top */ from: number; sweep: number }
/** Where a value is on the dial, in degrees from the top; at the end for what is past it. */
export const angleOf = (s: Scale, value: number): number =>
  s.from + (Math.max(0, Math.min(1, ((Number.isFinite(value) ? value : s.min) - s.min) / (s.max - s.min))) * s.sweep)

const steps = [1, 2, 2.5, 5, 10]
/** A round step that marks some 6 to 12 places. */
export function majorStep(span: number): number {
  const rough = span / 10, ten = 10 ** Math.floor(Math.log10(rough))
  return steps.find((s) => s * ten >= rough * 0.999)! * ten
}
/** TP's scale ends at 60 unless GspeedMAX says otherwise; from the lower left round to the lower right. */
export const speedScale = (max: number): Scale => ({ min: 0, max, major: majorStep(max), from: 225, sweep: 270 })
/** TP's goes to 10 whatever the unit; here to 10 m/s in the unit shown. */
export function climbScale(multiplier: number): Scale {
  const ten = 10 * multiplier, round = majorStep(ten * 10) // a round number at or over it
  return { min: -round, max: round, major: round / 5, from: 110, sweep: 320 }
}
/** as an altimeter: the long hand goes round once in 1000, the short one in 10 000 */
export const altitudeScale: Scale = { min: 0, max: 10, major: 1, from: 0, sweep: 360 }
export const headingScale: Scale = { min: 0, max: 360, major: 30, from: 0, sweep: 360 }
export const turn = (value: number, whole: number): number => ((value % whole) + whole) % whole

/** Two by two where the pane is about square, else all in a row; without the climb where that is too narrow. */
export function arrange(width: number, height: number): { columns: number; climb: boolean } {
  const ratio = width / height
  if (ratio > 0.5 && ratio < 1.9) return { columns: 2, climb: true }
  return width < 500 ? { columns: 3, climb: false } : { columns: 4, climb: true }
}
