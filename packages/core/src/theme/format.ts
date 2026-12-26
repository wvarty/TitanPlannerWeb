/** What a theme's file says. docs/themes.md is the guide to it. */
import { z } from 'zod'

export const FORMAT = 1
/** A theme's folder, or its file without .json: small letters, digits and hyphens. */
export const themeId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'Use small letters, digits and hyphens')

export interface TokenTree { [name: string]: string | number | TokenTree }
const tree: z.ZodType<TokenTree> = z.lazy(() => z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/, 'Use letters and digits'), z.union([z.string().max(1000), z.number(), tree])))

/** What a rule can ask for. */
export const conditions = ['connected', 'armed', 'narrow'] as const
export type Condition = (typeof conditions)[number]

/** `push`: the page makes room; `overlay`: it lies over the page. */
const mode = z.enum(['push', 'overlay'])
/** `always`: it is there; `hover`: it is hidden until the pointer, the focus or a press asks for it. */
const reveal = z.enum(['always', 'hover'])
const rules = <T extends z.ZodRawShape>(shape: T) => z.strictObject({ ...shape, when: z.partialRecord(z.enum(conditions), z.strictObject(shape)).optional() })
export const panelsSchema = z.strictObject({
  nav: rules({ mode: mode.optional(), reveal: reveal.optional() }).optional(),
  connection: rules({ mode: mode.optional() }).optional(),
  /** the screens between them: whether one gives way to another with both moving, until the person says (Page transition animations) */
  screens: z.strictObject({ transition: z.boolean().optional() }).optional(),
})
/** How what is in a dashboard tile is put together. Which tiles there are and what they show is the person's, the same in every theme. */
export const tileSchema = z.strictObject({
  align: z.enum(['start', 'center']).optional(),
  /** beside the number, or beside the label, in brackets where there is no other to choose */
  unit: z.enum(['number', 'label']).optional(),
  /** whether a tile's bar is drawn. A gauge is the person's choice, and always is */
  range: z.enum(['bar', 'none']).optional(),
  /** one size for the numbers of all tiles, or each as large as its own tile has room for */
  numbers: z.enum(['alike', 'fit']).optional(),
  /** past a level the whole tile has its color and a triangle, or the number alone has the color */
  level: z.enum(['tile', 'number']).optional(),
  /** the most in a row, each in its column; 0: as many as leave them the best shape, the last row's sharing its width */
  columns: z.int().min(0).max(20).optional(),
  /** the last minute's line: behind the number and as wide as the tile, or a small one at the number's right, on its baseline */
  trend: z.enum(['behind', 'beside']).optional(),
})
/**
 * What the dashboard's Reset gives its tiles: a color by the tile's value, `default` for those not named, "" for the text's. It is a color, or a token's
 * "{accent.color}". A tile that is there keeps its own: no theme changes one.
 */
export const dashboardSchema = z.strictObject({ resetColors: z.record(z.string().min(1).max(64), z.string().max(100)).optional() })
/**
 * Read from files written when a theme could have an arrow for the vehicles, so that those still open: nothing is drawn by it
 * any more. By the maintainer a theme does not say what a vehicle is drawn as, nor in which color (F-83).
 */
export const mapSchema = z.strictObject({ vehicle: z.enum(['picture', 'arrow']).optional() })
export const themeSchema = z.strictObject({
  $schema: z.string().optional(),
  version: z.literal(FORMAT, `This needs "version": ${FORMAT}`),
  name: z.string().min(1).max(40),
  extends: themeId.optional(),
  /** only for others to extend */
  hidden: z.boolean().optional(),
  /** what shows until one is chosen */
  default: z.boolean().optional(),
  /** its place in the Theme list, the least first. One without it comes after those that have one, by its name */
  order: z.number().int().min(0).max(999).optional(),
  tokens: tree.optional(),
  dark: tree.optional(),
  light: tree.optional(),
  panels: panelsSchema.optional(),
  tile: tileSchema.optional(),
  dashboard: dashboardSchema.optional(),
  map: mapSchema.optional(),
  hud: z.strictObject({ view: z.string().min(1).max(40) }).optional(),
})
export type ThemeFile = z.infer<typeof themeSchema>
export type Panels = z.infer<typeof panelsSchema>
export type TileLayout = Required<z.infer<typeof tileSchema>>

/** A theme as it was found: its files' texts. */
export interface ThemeSource { id: string; json: string; css?: string | undefined }

export class ThemeError extends Error {
  override name = 'ThemeError'
}
/** Throws a ThemeError that names the place in the file. */
export function readTheme({ id, json, css }: ThemeSource): ThemeFile {
  const at = `${id}: `
  if (!themeId.safeParse(id).success) throw new ThemeError(`${at}the name of a theme's folder has small letters, digits and hyphens`)
  let value: unknown
  try {
    value = JSON.parse(json.replace(/^\uFEFF/, ''))
  } catch (e) {
    throw new ThemeError(`${at}theme.json is not valid JSON. ${e instanceof Error ? e.message : ''}`)
  }
  const read = themeSchema.safeParse(value)
  if (!read.success) throw new ThemeError(at + read.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'theme.json'}: ${i.message}`).join('; '))
  if (css) checkCss(at, css)
  return read.data
}

/** A theme's own styles load nothing: no other sheet, and no picture but one that is written into them. */
function checkCss(at: string, css: string): void {
  // an escape can spell what is looked for here in another way
  const plain = css.replaceAll(/\/\*[^]*?\*\//g, '').replaceAll(/\\([\da-f]{1,6})\s?|\\(.)/gi, (_, code?: string, ch?: string) => (code ? String.fromCodePoint(Math.min(Number.parseInt(code, 16), 0x10FFFF)) : ch ?? ''))
  if (/@import/i.test(plain)) throw new ThemeError(`${at}theme.css can't import another file`)
  if (/@layer/i.test(plain)) throw new ThemeError(`${at}theme.css can't have layers of its own`)
  if (/(?:image-set|\bsrc)\s*\(/i.test(plain) || [...plain.matchAll(/url\(\s*["']?([^)]*)/gi)].some(([, to]) => !/^data:/i.test(to!))) throw new ThemeError(`${at}theme.css can only have pictures written into it: url(data:…)`)
}
