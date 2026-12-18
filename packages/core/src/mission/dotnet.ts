/**
 * Numbers as .NET Framework reads and writes them, which TP's files and text boxes follow: 15 significant digits for a
 * double, 7 for a float, halves away from zero.
 */

/** The significant digits and the place of the point: 0.00123 is ['123', -2]. */
function digitsOf(x: number, precision: number): [digits: string, point: number] {
  const [m, e] = Math.abs(x).toExponential(precision - 1).split('e') as [string, string]
  const digits = m.replace('.', '').replace(/0+$/, '')
  return [digits, digits === '' ? 0 : Number(e) + 1]
}
const special = (x: number): string | undefined =>
  Number.isNaN(x) ? 'NaN' : x === Infinity ? 'Infinity' : x === -Infinity ? '-Infinity' : undefined

/** ToString("G15") and the like. */
export function formatG(x: number, precision: number): string {
  const s = special(x)
  if (s) return s
  const [digits, point] = digitsOf(x, precision)
  if (digits === '') return '0'
  const sign = x < 0 ? '-' : ''
  if (point > precision || point < -3) {
    const e = point - 1
    return `${sign}${digits[0]}${digits.length > 1 ? `.${digits.slice(1)}` : ''}E${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`
  }
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`
  return sign + (digits.length <= point ? digits.padEnd(point, '0') : `${digits.slice(0, point)}.${digits.slice(point)}`)
}
/** double.ToString() */
export const formatDouble = (x: number): string => formatG(x, 15)
/** float.ToString() */
export const formatFloat = (x: number): string => formatG(Math.fround(x), 7)
/** A float in the fewest digits that read back as it, 7 to 9: 0.1 and not 0.100000001490116. */
export function shortFloat(x: number): number {
  const f = Math.fround(x)
  if (!Number.isFinite(f)) return f
  for (const digits of [7, 8]) {
    const short = Number(f.toPrecision(digits))
    if (Math.fround(short) === f) return short
  }
  return Number(f.toPrecision(9))
}
/** double.ToString("R"): the 15 digits where they are enough to read it back, else 17. */
export function formatRoundTrip(x: number): string {
  const s = formatG(x, 15)
  return Number(s) === x || Number.isNaN(x) ? s : formatG(x, 17)
}
/** ToString("0.00") with so many decimals, the last `optional` of them only where they aren't 0 ("0.0#"); "N2" where grouped. */
export function formatFixed(x: number, decimals: number, optional = 0, grouped = false): string {
  const s = special(x)
  if (s) return s
  const [digits, point] = digitsOf(x, 15)
  // as a whole number of the last decimal
  const keep = point + decimals
  const source = digits.padEnd(Math.max(keep + 1, digits.length), '0')
  let n = keep < 0 ? 0n : BigInt(source.slice(0, keep) || '0')
  if (keep >= 0 && source.charCodeAt(keep) >= 53) n++
  const all = n.toString().padStart(decimals + 1, '0')
  let whole = all.slice(0, all.length - decimals)
  let rest = decimals ? all.slice(-decimals) : ''
  for (let i = 0; i < optional && rest.endsWith('0'); i++) rest = rest.slice(0, -1)
  if (grouped) whole = whole.replace(/\B(?=(\d{3})+$)/g, ',')
  return `${x < 0 && n !== 0n ? '-' : ''}${whole}${rest ? `.${rest}` : ''}`
}

export class FormatError extends Error {
  override name = 'FormatError'
}
/** double.TryParse with the invariant culture: undefined where TP's fails. */
export function tryParseDouble(text: string | null | undefined): number | undefined {
  const s = text?.trim() ?? ''
  if (s === 'NaN') return NaN
  if (s === 'Infinity' || s === '-Infinity') return Number(s)
  return /^[+-]?(\d[\d,]*\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s) ? Number(s.replaceAll(',', '')) : undefined
}
export function parseDouble(text: string): number {
  const x = tryParseDouble(text)
  if (x === undefined) throw new FormatError(`Input string was not in a correct format: ${text}`)
  return x
}
export const parseFloat32 = (text: string): number => Math.fround(parseDouble(text))
export function tryParseInt(text: string | null | undefined): number | undefined {
  const s = text?.trim() ?? ''
  const x = Number(s)
  return /^[+-]?\d+$/.test(s) && Math.abs(x) <= 0x7fffffff ? x : undefined
}
export function parseInteger(text: string): number {
  const x = tryParseInt(text)
  if (x === undefined) throw new FormatError(`Input string was not in a correct format: ${text}`)
  return x
}
/** Math.Round(x, MidpointRounding.AwayFromZero) */
export const roundAway = (x: number): number => Math.sign(x) * Math.floor(Math.abs(x) + 0.5)
/** Math.Round(x): halves to the even one. */
export function roundEven(x: number): number {
  const f = Math.floor(x)
  const d = x - f
  return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 === 0 ? f : f + 1
}
/** StreamReader.ReadLine over a whole text: any of the line ends, and none after the last one. */
export function splitLines(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
  if (lines.at(-1) === '') lines.pop()
  return lines
}
