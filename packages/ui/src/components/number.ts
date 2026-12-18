/**
 * A number as a person types it. "." and "," are both the decimal point, whatever the computer's own is; in a whole number they only
 * part its thousands. Anything else is undefined, never a guess. TP DecimalInput.cs, Controls/Cells.cs TryRead.
 * TP takes "1,500" as 1.5 where decimals are allowed; here it is undefined, since it may be an altitude (unclearComma).
 */
export function parseNumber(text: string, whole = false): number | undefined {
  const typed = text.trim()
  if (!whole && unclearComma(typed)) return undefined
  const t = whole && /^\d+[.,]\d{3}$/.test(typed) ? typed.replace(/[.,]/, '') : typed.replaceAll(',', '.')
  const n = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN
  return Number.isFinite(n) ? n : undefined
}
/** "1,500" is one and a half to some and fifteen hundred to others; "0,135" and "12,34" are clear. */
export const unclearComma = (text: string): boolean => /^[+-]?[1-9]\d{0,2},\d{3}$/.test(text.trim())
/** At most `decimals` places, without the zeros at the end. */
export function formatNumber(value: number, decimals = 7): string {
  if (!Number.isFinite(value)) return String(value)
  const s = value.toFixed(decimals)
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s
}
/** One step from a value, on the steps' own grid, so 0.1 + 0.2 is 0.3. */
export function stepped(value: number, step: number, count: number, min = -Infinity, max = Infinity): number {
  const places = Math.max(decimalsOf(step), decimalsOf(value))
  return Math.min(max, Math.max(min, Number((value + step * count).toFixed(places))))
}
function decimalsOf(n: number): number {
  const [m = '', e] = String(n).toLowerCase().split('e')
  return Math.min(15, Math.max(0, (m.split('.')[1]?.length ?? 0) - Number(e ?? 0)))
}
