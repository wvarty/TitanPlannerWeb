/** Puts a theme together from its file and those it extends: every token's value, for dark and for light. */
import { contrast, blend, hex, parseColor, readColor, withAlpha, type Rgb } from './color.ts'
import { readTheme, ThemeError, type Condition, type MapLook, type Panels, type ThemeFile, type ThemeSource, type TileLayout, type TokenTree } from './format.ts'

export type Side = 'dark' | 'light'
/** by the token's path: "map.track" */
export type Tokens = Readonly<Record<string, string | number>>
export interface Theme extends Readonly<Record<Side, Tokens>> {
  readonly id: string
  readonly name: string
  readonly panels: Panels
  readonly tile: TileLayout
  /** what the dashboard's Reset gives its tiles, by their values, on each side */
  readonly resetColors: Readonly<Record<Side, Readonly<Record<string, string>>>>
  readonly map: MapLook
  readonly hud: string
  /** what it extends comes first */
  readonly css: string
}
/** What the others are made from: it has every token there is, and another theme can't add one but to its palette. */
export const BASE = 'base'
const PALETTE = 'palette.'

function flat(tree: TokenTree | undefined, into: Record<string, string | number> = {}, before = ''): Record<string, string | number> {
  for (const [k, v] of Object.entries(tree ?? {})) if (typeof v === 'object') flat(v, into, `${before}${k}.`); else into[before + k] = v
  return into
}

const REFERENCE = /\{([\w.]+)(?:\s*\/\s*([\d.]+)%)?\}/g
/** "{accent.color}" is that token's value, and "{accent.color / 40%}" its color at that opacity. */
function follow(raw: Readonly<Record<string, string | number>>, at: string): Record<string, string | number> {
  const done: Record<string, string | number> = {}
  const value = (name: string, from: readonly string[]): string | number => {
    if (Object.hasOwn(done, name)) return done[name]!
    if (from.includes(name)) throw new ThemeError(`${at}${[...from, name].join(' → ')} goes round in a circle`)
    if (!Object.hasOwn(raw, name)) throw new ThemeError(`${at}${from.at(-1)} refers to ${name}, which is not there`)
    const v = raw[name]!
    if (typeof v === 'number') return (done[name] = v)
    // one that is nothing but a reference can be a number
    const only = /^\{([\w.]+)\}$/.exec(v)
    return (done[name] = only ? value(only[1]!, [...from, name]) : v.replaceAll(REFERENCE, (_, to: string, percent?: string) => {
      const got = String(value(to, [...from, name]))
      if (percent === undefined) return got
      if (!parseColor(got)) throw new ThemeError(`${at}${to} must be ${kinds.color}, and is ${JSON.stringify(got)}`)
      return withAlpha(got, Math.min(100, Number(percent)) / 100)
    }))
  }
  for (const name of Object.keys(raw)) value(name, [])
  return done
}

type Kind = 'number' | 'color' | 'length' | 'time' | 'text'
export const kindOf = (v: string | number): Kind =>
  (typeof v === 'number' ? 'number' : parseColor(v) ? 'color' : /^-?[\d.]+px$/.test(v) ? 'length' : /^[\d.]+m?s$/.test(v) ? 'time' : 'text')
const kinds: Record<Kind, string> = { number: 'a number', color: 'a color', length: 'a length, as "6px"', time: 'a time, as "0.2s"', text: 'text' }

/** What must be read whatever a theme does: the text and what it stands on, and the least contrast. */
/** `under`: what the ground itself lies on, where that is not the window: a HUD's casing is drawn on its ground */
const LEGIBLE: readonly (readonly [ink: string, back: string, least: number, under?: string])[] = [
  ['text.primary', 'surface.panel', 4.5], ['text.primary', 'surface.card', 4.5], ['text.secondary', 'surface.panel', 3],
  // armed; what is wrong, as text and as a filled mark; cautions
  ['text.onStatus', 'status.warning', 3], ['status.warning', 'surface.panel', 3], ['status.warning', 'surface.card', 3],
  ['text.onArmed', 'status.armed', 3], ['status.disarmed', 'surface.window', 3],
  ['text.onCaution', 'status.cautionFill', 4.5], ['status.caution', 'surface.panel', 3], ['status.caution', 'surface.card', 3],
  ['accent.text', 'accent.color', 3], ['selection.text', 'selection.background', 4.5],
  ['hud.titan.warning', 'hud.outline', 2.5], ['hud.snipes.warning', 'hud.snipes.ink', 3], ['hud.legacy.warning', 'hud.legacy.ink', 3],
  // Recon's HUD is in the theme's own colors (the Recon theme's are its dark ones): what warns is told from the casing its text
  // has, on the ground it is drawn on, as Titan's from its outline
  ['hud.recon.warning', 'hud.recon.textCasing', 2.5, 'hud.recon.groundTop'],
]

function check(tokens: Tokens, base: Tokens, at: string, side: Side): void {
  for (const [name, v] of Object.entries(tokens)) {
    if (name.startsWith(PALETTE)) continue
    if (!Object.hasOwn(base, name)) throw new ThemeError(`${at}there is no token ${name}`)
    const kind = kindOf(base[name]!), got = kindOf(v)
    if (kind !== got && kind !== 'text') throw new ThemeError(`${at}${name} must be ${kinds[kind]}, and is ${JSON.stringify(v)}`)
    if (typeof v === 'number' ? !Number.isFinite(v) : /[;{}<>\\]|\/\*|url\(|image-set/i.test(v)) throw new ThemeError(`${at}${name} can't be ${JSON.stringify(v)}`)
  }
  const color = (name: string, under: Rgb): Rgb => { const c = parseColor(String(tokens[name]))!; return blend(under, c.rgb, c.alpha) }
  for (const [ink, back, least, under = 'surface.window'] of LEGIBLE) {
    const ground = color(back, color(under, [0, 0, 0])), ratio = contrast(color(ink, ground), ground)
    if (ratio < least) throw new ThemeError(`${at}${ink} can't be read on ${back} in ${side}: its contrast is ${ratio.toFixed(1)}, and ${least} is the least`)
  }
}

/** The colors for Reset, a token's in place of its name. */
function resetColors(raw: Readonly<Record<string, string>>, tokens: Tokens, at: string): Record<string, string> {
  return Object.fromEntries(Object.entries(raw).map(([value, color]) => {
    const name = /^\{([\w.]+)\}$/.exec(color)?.[1], got = name === undefined ? color : String(tokens[name] ?? ''), rgb = readColor(got) ?? parseColor(got)?.rgb
    if (!rgb && color !== '') throw new ThemeError(`${at}dashboard.resetColors.${value} must be a color, a color's token or "", and is ${JSON.stringify(color)}`)
    return [value, rgb ? hex(rgb) : '']
  }))
}

const TILE: TileLayout = { align: 'start', unit: 'number', range: 'bar', numbers: 'alike', level: 'tile', columns: 0, trend: 'behind' }
const MAP: MapLook = { vehicle: 'picture' }

export function resolveTheme(id: string, sources: ReadonlyMap<string, ThemeSource>): Theme {
  const at = `${id}: `, chain: { file: ThemeFile; source: ThemeSource }[] = []
  for (let next: string | undefined = id; next !== undefined;) {
    const source = sources.get(next)
    if (!source) throw new ThemeError(`${at}there is no theme ${next}${chain.length ? ' to extend' : ''}`)
    if (chain.some((c) => c.source.id === next)) throw new ThemeError(`${at}the themes it extends go round in a circle`)
    const file = readTheme(source)
    chain.unshift({ file, source })
    next = file.extends ?? (next === BASE ? undefined : BASE)
  }
  const { file } = chain.at(-1)!, own = chain.slice(1)
  if (id !== BASE) for (const side of ['dark', 'light'] as const) if (!own.some((c) => c.file[side])) throw new ThemeError(`${at}it has no "${side}": every theme has both`)
  const side = (s: Side): Tokens => {
    const all = (list: typeof chain) => follow(Object.assign({}, ...list.flatMap((c) => [flat(c.file.tokens), flat(c.file[s])])) as Record<string, string | number>, at)
    const tokens = all(chain)
    if (id !== BASE) check(tokens, all(chain.slice(0, 1)), at, s)
    return tokens
  }
  const panels: Panels = {}, dark = side('dark'), light = side('light')
  const colors = Object.assign({}, ...chain.map((c) => c.file.dashboard?.resetColors)) as Record<string, string>
  for (const c of chain) Object.assign(panels, c.file.panels)
  return {
    id, name: file.name, dark, light, panels,
    resetColors: { dark: resetColors(colors, dark, at), light: resetColors(colors, light, at) },
    tile: Object.assign({ ...TILE }, ...chain.map((c) => c.file.tile)) as TileLayout,
    map: Object.assign({ ...MAP }, ...chain.map((c) => c.file.map)) as MapLook,
    hud: chain.findLast((c) => c.file.hud)?.file.hud?.view ?? 'titan', css: chain.map((c) => c.source.css ?? '').filter(Boolean).join('\n'),
  }
}

/** "map.track" is --tk-map-track in the page's styles. */
export const tokenVar = (name: string): string => `--tk-${name.replaceAll('.', '-')}`
/** The style sheet that gives the page a theme's tokens. The dark side is there for a page that says nothing of either. */
export function themeCss(t: Theme): string {
  const all = (tokens: Tokens) => Object.entries(tokens).filter(([k]) => !k.startsWith(PALETTE)).map(([k, v]) => `${tokenVar(k)}:${v}`).join(';')
  return `:root{color-scheme:dark;${all(t.dark)}}\n[data-theme="light"]{color-scheme:light;${all(t.light)}}`
}

/** A panel's rules put together: what holds now goes over the rest, in the order the conditions have in the format. */
export function ruled<T extends object>(rules: (T & { when?: Partial<Record<Condition, T | undefined>> | undefined }) | undefined, now: Readonly<Record<Condition, boolean>>, otherwise: Required<T>): Required<T> {
  const { when, ...rest } = rules ?? {} as T & { when?: Partial<Record<Condition, T | undefined>> | undefined }
  const out = { ...otherwise, ...rest } as Required<T>
  for (const c of ['connected', 'armed', 'narrow'] as const) if (now[c]) Object.assign(out, when?.[c])
  return out
}
