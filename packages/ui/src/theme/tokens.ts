/**
 * The tokens of the theme in use, for what is not drawn by the page's styles: canvases, the maps' layers, WebGL. A style sheet has
 * the same as --tk-…, and tokens.css the short names.
 */
import { create } from 'zustand'
import { parseColor, withAlpha, type Rgb } from '@tgcs/core/theme/color.ts'
import { tokenVar, type Tokens } from '@tgcs/core/theme/index.ts'
import { standard, type TokenName } from './builtin.ts'

export type { TokenName }
/** What theme.ts has put on the page. */
export const useTokens = create<{ all: Tokens }>(() => ({ all: standard.dark }))

/** As it is now. What is drawn once has to ask again when it changes: `useToken`, or `useTokens.subscribe`. */
export const token = (name: TokenName): string => String(useTokens.getState().all[name])
export const useToken = (name: TokenName): string => useTokens((s) => String(s.all[name]))
/** A number, a length in pixels, or a time in seconds. */
export const amount = (name: TokenName): number => Number.parseFloat(token(name))
export const useAmount = (name: TokenName): number => Number.parseFloat(useToken(name))
export const rgbOf = (name: TokenName): Rgb => parseColor(token(name))?.rgb ?? [128, 128, 128]
export const faded = (color: string, alpha: number): string => withAlpha(color, alpha)
/** For a `style` or an attribute of a picture in the page, which then follows the theme by itself. */
export const css = (name: TokenName): string => `var(${tokenVar(name)})`

const NAME = /^\{([\w.]+)\}$/
/** The same with each text that is only a token's name in braces, "{map.track}", as that token's value. */
export function filled<T>(spec: T, all: Tokens = useTokens.getState().all): T {
  if (typeof spec === 'string') {
    const name = NAME.exec(spec)?.[1]
    if (name === undefined) return spec
    if (!Object.hasOwn(all, name)) throw new Error(`There is no token ${name}`)
    return all[name] as T
  }
  if (Array.isArray(spec)) return spec.map((v: unknown) => filled(v, all)) as T
  if (spec && typeof spec === 'object') return Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, filled(v as unknown, all)])) as T
  return spec
}
/** A token's name for `filled`, checked as it is written. */
export const slot = (name: TokenName): string => `{${name}}`
