/** A number typed as a sum: "2*4.5", "1/3", "sqrt(2)". What TP's table takes by way of mXparser, as far as anyone would type it. */
const FUNCTIONS: Readonly<Record<string, (...a: number[]) => number>> = {
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log10: Math.log10, log2: Math.log2,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  rad: (d) => (d * Math.PI) / 180, deg: (r) => (r * 180) / Math.PI,
  floor: Math.floor, ceil: Math.ceil, min: Math.min, max: Math.max,
}
/** NaN where it isn't one. A comma is a point, as TP has it. */
export function evaluate(text: string): number {
  const tokens = text.replaceAll(',', '.').match(/\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[a-z]\w*|\S/gi) ?? []
  let i = 0
  const sum = (): number => {
    let v = product()
    while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + product() : v - product()
    return v
  }
  const product = (): number => {
    let v = signed()
    for (;;) {
      if (tokens[i] === '*') v *= (i++, signed())
      else if (tokens[i] === '/') v /= (i++, signed())
      // mXparser's remainder
      else if (tokens[i] === '#') v %= (i++, signed())
      else return v
    }
  }
  const signed = (): number => {
    if (tokens[i] === '-') return -(i++, signed())
    if (tokens[i] === '+') return (i++, signed())
    const v = atom()
    return tokens[i] === '^' ? v ** (i++, signed()) : v
  }
  const atom = (): number => {
    const t = tokens[i++]
    if (t === undefined) return NaN
    if (/^[\d.]/.test(t)) return Number(t)
    const f = Object.hasOwn(FUNCTIONS, t) ? FUNCTIONS[t] : undefined
    if (f && tokens[i] === '(') i++
    else if (t !== '(') return t === 'pi' ? Math.PI : t === 'e' ? Math.E : NaN
    const args = [sum()]
    while (f && tokens[i] === ';') args.push((i++, sum()))
    return tokens[i++] === ')' ? (f ? f(...args) : args[0]!) : NaN
  }
  const v = sum()
  return i === tokens.length ? v : NaN
}
