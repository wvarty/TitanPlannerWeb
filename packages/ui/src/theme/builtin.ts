/** The themes that come with the app: each folder of core/data/themes is one. */
import base from '../../../core/data/themes/base/theme.json'
import { readTheme, resolveTheme, type Theme, type ThemeSource } from '@tgcs/core/theme/index.ts'

const of = (path: string): string => path.split('/').at(-2)!
const styles = new Map(Object.entries(import.meta.glob<string>('../../../core/data/themes/*/theme.css', { eager: true, query: '?raw', import: 'default' })).map(([path, css]) => [of(path), css]))
export const builtin: ReadonlyMap<string, ThemeSource> = new Map(Object.entries(import.meta.glob<string>('../../../core/data/themes/*/theme.json', { eager: true, query: '?raw', import: 'default' }))
  .map(([path, json]) => [of(path), { id: of(path), json, css: styles.get(of(path)) }]))
export const standard: Theme = resolveTheme([...builtin.values()].find((s) => readTheme(s).default)!.id, builtin)

type Path<T> = { [K in keyof T & string]: T[K] extends string | number ? K : `${K}.${Path<T[K]>}` }[keyof T & string]
/** Every token there is, by its path in the base theme's file. */
export type TokenName = Path<typeof base.tokens> | Path<typeof base.dark>
