/** The light theme's readings of TP's default colors, which were picked for a dark ground (spec/design/mocks, Main-Light). */
const LIGHT: Readonly<Record<string, string>> = {
  '#ffffff': 'var(--t1)', '#ffff80': '#806000', '#ff8080': '#C43C3C', '#ff80ff': '#A8309A', '#408080': '#2A6A6A', '#0080c0': '#0068A4', '#8080c0': '#5656A8',
}
/** TP QuickView.cs: Color.Red, Color.Gold, Color.LimeGreen */
export const LEVELS = { red: '#ff0000', yellow: '#ffd700', green: '#32cd32' } as const
const CARD = [0xf0, 0xf3, 0xf5] as const

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
const luminance = (c: readonly number[]) => 0.2126 * linear(c[0]!) + 0.7152 * linear(c[1]!) + 0.0722 * linear(c[2]!)
/** 1 to 21, as WCAG has it */
export function contrast(a: readonly number[], b: readonly number[]): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]
  return (x + 0.05) / (y + 0.05)
}
/** The same hue, as dark as it must be to be read on the light theme's card. `hex` is "#rrggbb". */
export function onLight(hex: string): string {
  const key = hex.toLowerCase()
  if (LIGHT[key]) return LIGHT[key]
  const c = rgb(key)
  let f = 1
  while (f > 0 && contrast(c.map((v) => v * f), CARD) < 4.5) f -= 0.02
  return `#${c.map((v) => Math.round(v * Math.max(0, f)).toString(16).padStart(2, '0')).join('')}`
}

/** What ColorTranslator.FromHtml takes, as CSS has it. .NET writes the opacity first, and TP drops it when it saves. */
export function fromHtml(text: string): string {
  const t = text.trim()
  return /^#[0-9a-f]{8}$/i.test(t) ? `#${t.slice(3)}` : t
}
/** What TP's dialog takes: six or eight digits without the #, or anything FromHtml does. */
export const fromBox = (text: string): string => fromHtml(/^(?:[0-9a-f]{2}){3,4}$/i.test(text.trim()) ? `#${text.trim()}` : text)
/** Its box shows a color's digits without the #, a named one by its name. */
export const toBox = (color: string): string => color.replace(/^#/, '')

let context: CanvasRenderingContext2D | null | undefined
/** "#rrggbb" for any color the browser knows, names included; undefined for one it does not. */
export function toHex(color: string): string | undefined {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase()
  context ??= document.createElement('canvas').getContext('2d')
  if (!context || !color) return undefined
  // a color it cannot read leaves the last one standing
  const read = (from: string) => {
    context!.fillStyle = from
    context!.fillStyle = color
    return context!.fillStyle
  }
  const hex = read('#000000')
  return hex === read('#ffffff') && typeof hex === 'string' && hex.startsWith('#') ? hex : undefined
}
