import { formatDouble, formatFixed, formatG } from '@tpn/core/mission/dotnet.ts'

/** What .NET throws for a format it cannot use. TP's QuickView falls back to "0.00", its dialog turns the box red. */
export class BadFormat extends Error {}

type Token = { kind: '0' | '#' | '.' | 'text' | 'exp'; text: string }
interface Section { tokens: Token[]; percent: number; thousands: number; grouped: boolean }

/** One section of a custom format: its placeholders, and the literal text between them. */
function parseSection(format: string): Section {
  const tokens: Token[] = []
  let percent = 0, commas = 0, thousands = 0, grouped = false, digits = false, point = false
  const text = (t: string) => void tokens.push({ kind: 'text', text: t })
  for (let i = 0; i < format.length; i++) {
    const c = format[i]!
    if (c === '0' || c === '#') {
      if (commas && !point) grouped = true
      commas = 0
      digits = true
      tokens.push({ kind: c, text: c })
    } else if (c === '.') {
      if (point) continue
      // commas just before the point divide by a thousand each
      thousands += commas
      commas = 0
      point = true
      tokens.push({ kind: '.', text: c })
    } else if (c === ',') {
      if (digits && !point) commas++
    } else if (c === '%' || c === '‰') {
      percent += c === '%' ? 2 : 3
      text(c)
    } else if (c === "'" || c === '"') {
      const end = format.indexOf(c, i + 1)
      text(format.slice(i + 1, end < 0 ? undefined : end))
      i = end < 0 ? format.length : end
    } else if (c === '\\') {
      text(format[++i] ?? '')
    } else {
      const exp = /^[eE][+-]?0+/.exec(format.slice(i))?.[0]
      if (exp) i += exp.length - 1
      tokens.push({ kind: exp ? 'exp' : 'text', text: exp ?? c })
    }
  }
  return { tokens, percent, thousands: thousands + (point ? 0 : commas), grouped }
}
function sections(format: string): string[] {
  const out = ['']
  for (let i = 0; i < format.length; i++) {
    const c = format[i]!
    const end = c === "'" || c === '"' ? format.indexOf(c, i + 1) : c === '\\' ? i + 1 : i
    const part = format.slice(i, end < 0 ? undefined : end + 1)
    if (c === ';') out.push('')
    else out[out.length - 1] += part
    i = end < 0 ? format.length : end
  }
  return out
}

function write(value: number, { tokens, percent, thousands, grouped }: Section): string {
  const at = tokens.findIndex((t) => t.kind === '.')
  const isDigit = (t: Token) => t.kind === '0' || t.kind === '#'
  const before = tokens.filter((t, i) => isDigit(t) && (at < 0 || i < at))
  const after = tokens.filter((t, i) => isDigit(t) && at >= 0 && i > at)
  let x = value, power = 0
  if (tokens.some((t) => t.kind === 'exp')) {
    if (x !== 0) {
      power = Number(x.toExponential(14).split('e')[1]) + 1 - before.length
      x /= 10 ** power
      // 9.996 in "0.00E+0" is 1.00E+1
      if (Number(formatFixed(x, after.length)) >= 10 ** before.length) {
        x /= 10
        power++
      }
    }
  } else x *= 10 ** (percent - 3 * thousands)
  const [whole = '', rest = ''] = formatFixed(x, after.length).split('.')
  const firstZero = before.findIndex((t) => t.kind === '0')
  const need = firstZero < 0 ? 0 : before.length - firstZero
  const lastZero = after.findLastIndex((t) => t.kind === '0') + 1
  const int = (whole === '0' ? '' : whole).padStart(need, '0')
  let frac = rest
  while (frac.length > lastZero && frac.endsWith('0')) frac = frac.slice(0, -1)

  let out = '', placed = 0, seen = 0, seenAfter = 0
  const put = (until: number) => {
    for (; placed < until; placed++) {
      const left = int.length - placed
      if (grouped && placed > 0 && left % 3 === 0) out += ','
      out += int[placed]
    }
  }
  for (const t of tokens) {
    if (t.kind === 'text') out += t.text
    else if (t.kind === 'exp') {
      const sign = power < 0 ? '-' : t.text[1] === '+' ? '+' : ''
      out += t.text[0] + sign + String(Math.abs(power)).padStart(t.text.replace(/[^0]/g, '').length, '0')
    } else if (t.kind === '.') {
      if (frac) out += '.'
    } else if (seen < before.length) {
      seen++
      // the digits are placed from the right; what does not fit goes in front of the first placeholder
      put(Math.max(0, int.length - (before.length - seen)))
    } else out += frac[seenAfter++] ?? ''
    if (t.kind === '.' && !before.length) put(int.length)
  }
  return out
}

function custom(x: number, format: string): string {
  const all = sections(format)
  const pick = (i: number) => (all[i] ? i : 0)
  let i = x === 0 ? pick(2) : x < 0 ? pick(1) : 0
  let s = parseSection(all[i] ?? '')
  const isZero = (text: string) => !/[1-9]/.test(text)
  const digits = (p: Section) => write(Math.abs(x), { ...p, tokens: p.tokens.filter((t) => t.kind !== 'text') })
  const hasDigits = s.tokens.some((t) => t.kind === '0' || t.kind === '#')
  if (x !== 0 && hasDigits && isZero(digits(s))) {
    // it rounds to zero: no sign, and the section for zero
    x = 0
    if (pick(2) !== i) s = parseSection(all[(i = pick(2))] ?? '')
  }
  return `${x < 0 && i === 0 ? '-' : ''}${write(Math.abs(x), s)}`
}

/** double.ToString(format) with the invariant culture, as .NET Framework does it. */
export function formatDotNet(x: number, format: string): string {
  if (!Number.isFinite(x)) return formatDouble(x)
  const standard = /^([A-Za-z])(\d{0,2})$/.exec(format)
  if (format === '') return formatDouble(x)
  if (!standard) return custom(x, format)
  const places = standard[2] === '' ? undefined : Number(standard[2])
  switch (standard[1]!.toUpperCase()) {
    case 'F': return formatFixed(x, places ?? 2)
    case 'N': return formatFixed(x, places ?? 2, 0, true)
    case 'P': return `${formatFixed(x * 100, places ?? 2, 0, true)} %`
    case 'G': return formatG(x, places || 15)
    case 'R': return formatDouble(x)
    case 'E': return custom(x, `0${places === 0 ? '' : `.${'0'.repeat(places ?? 6)}`}${standard[1]}+000`)
    case 'C': return x < 0 ? `(¤${formatFixed(-x, places ?? 2, 0, true)})` : `¤${formatFixed(x, places ?? 2, 0, true)}`
    default: throw new BadFormat(format)
  }
}

/** TimeSpan.FromSeconds(seconds).ToString(format) for a custom format: "m\:ss". It has no sign, as .NET's has none. */
export function formatTimeSpan(seconds: number, format: string): string {
  if (!Number.isFinite(seconds) || Math.abs(seconds) > 922337203685) return formatDouble(seconds)
  const ms = Math.floor(Math.abs(seconds) * 1000 + 0.5)
  const whole = Math.floor(ms / 1000)
  const parts: Record<string, number> = { d: Math.floor(whole / 86400), h: Math.floor(whole / 3600) % 24, m: Math.floor(whole / 60) % 60, s: whole % 60 }
  const fraction = `${String(ms % 1000).padStart(3, '0')}0000`
  let out = ''
  for (let i = 0; i < format.length; i++) {
    const c = format[i]!
    if (c === '\\') {
      if (++i >= format.length) throw new BadFormat(format)
      out += format[i]
    } else if (c === "'" || c === '"') {
      const end = format.indexOf(c, i + 1)
      if (end < 0) throw new BadFormat(format)
      out += format.slice(i + 1, end)
      i = end
    } else if (c === '%') {
      if (i + 1 >= format.length || format[i + 1] === '%') throw new BadFormat(format)
    } else if (c in parts || c === 'f' || c === 'F') {
      let n = 1
      while (format[i + 1] === c) {
        n++
        i++
      }
      if (n > (c === 'd' ? 8 : c === 'f' || c === 'F' ? 7 : 2)) throw new BadFormat(format)
      if (c === 'f') out += fraction.slice(0, n)
      else if (c === 'F') out += fraction.slice(0, n).replace(/0+$/, '')
      else out += String(parts[c]).padStart(n, '0')
    } else throw new BadFormat(format)
  }
  return out
}

const byFormat = (x: number, format: string) => (format.includes(':') ? formatTimeSpan(x, format) : formatDotNet(x, format))
/** A tile's value as text. TP QuickView.cs OnPaintSurface: a format with a colon is a time, one that cannot be used is "0.00". */
export function tileText(x: number, format: string): string {
  try {
    return byFormat(x, format)
  } catch {
    return formatFixed(x, 2)
  }
}
/** TP's dialog tries 125.2. The colons are shown without their backslashes there. */
export function isFormat(shown: string): boolean {
  try {
    byFormat(125.2, fromShown(shown))
    return true
  } catch {
    return false
  }
}
export const toShown = (format: string): string => format.replaceAll('\\:', ':')
export const fromShown = (shown: string): string => shown.replaceAll(':', '\\:')
