/** What to call an OSD parameter, and what it can be. TP Controls/Osd/OsdParameter.cs. */
import type { Choice } from '../params/choices.ts'
import { decimalsOf } from '../tuning/changes.ts'
import type { ParamMeta } from '../params/metadata.ts'

/** Those documented by their own name, by that without the screen's. */
const NAMES: Readonly<Record<string, string>> = {
  ENABLE: 'Use this screen', CHAN_MIN: 'Channel minimum', CHAN_MAX: 'Channel maximum', TXT_RES: 'Text resolution', FONT: 'Font', ESC_IDX: 'ESC',
  SAVE_X: "Save button's column", SAVE_Y: "Save button's row",
}
/** ArduPilot documents how many fonts there are, not which. */
const FONTS = ['Clarity', 'Clarity medium', 'BF style', 'Bold', 'Digital']
/** MAV's OSD_PARAM_CONFIG_TYPE, as ArduPilot has them (AP_OSD_ParamSetting::Type). */
export const SLOT_TYPES = ['None', 'Serial protocol', 'Servo function', 'Aux function', 'Flight mode', 'Failsafe action 1', 'Failsafe action 2'] as const

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
/** "Display Units" and "UseDecimalPack" as words of a sentence, with initials left as they are. */
export function words(name: string): string {
  const apart = name.trim().replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, ' ')
  return capital(apart.replace(/(?<=\S )[A-Z](?=[a-z]+\b)/g, (a) => a.toLowerCase()))
}
const listed = (all: readonly Choice[] | undefined): Choice[] => (all ?? []).map((c) => ({ value: c.value, name: words(c.name.replace(/^Chan(\d+)$/, 'Channel $1')) }))
const numbered = (names: readonly string[]): Choice[] => names.map((name, value) => ({ value, name }))

export interface OsdParameter {
  readonly name: string
  readonly unit: string
  readonly about: string
  readonly kind: 'tick' | 'choice' | 'bits' | 'number'
  readonly choices: readonly Choice[]
  readonly min: number | undefined
  readonly max: number | undefined
  /** undefined where how much isn't documented */
  readonly step: number | undefined
}
export function describeOsd(parameter: string, meta: ParamMeta | undefined): OsdParameter {
  const [, screen = '', own = parameter] = /^OSD(\d?)_(.+)$/.exec(parameter) ?? []
  const ofScreen = screen !== ''
  const name = (ofScreen && (NAMES[own] ?? (own.endsWith('_EN') ? 'Shown' : own.endsWith('_X') ? 'Column' : own.endsWith('_Y') ? 'Row' : undefined)))
    || words((meta?.humanName ?? '').replace(/^OSD /, '')) || parameter
  const description = meta?.description ?? ''
  const about = meta?.rebootRequired ? `${description.replace(/[ .]+$/, '')}. Takes effect after a restart.`.replace(/^[. ]+/, '') : description
  const choices = own === 'FONT' && !ofScreen ? numbered(FONTS) : /^PARAM\d_TYPE$/.test(own) ? numbered(SLOT_TYPES) : listed(meta?.values?.all)
  const bits = listed(meta?.bitmask?.all)
  const kind = own === 'ENABLE' || own.endsWith('_EN') ? 'tick' : bits.length > 0 ? 'bits' : choices.length > 0 ? 'choice' : 'number'
  return {
    name, about, kind, unit: meta?.units ?? '', choices: kind === 'bits' ? bits : kind === 'choice' ? choices : [],
    min: meta?.range?.min, max: meta?.range?.max, step: meta?.increment !== undefined && meta.increment > 0 ? meta.increment : undefined,
  }
}
/** "altitude AGL" of "Enables display of altitude AGL", for a list of items. TP Shows. */
export const showsWhat = (meta: ParamMeta | undefined): string => capital((meta?.description ?? '').replace(/^(Enables display of|Displays) ((the|an?) )?/, ''))
/** How much an arrow changes a number by: a voltage in tenths, where how much isn't documented. */
export const osdStep = (p: OsdParameter, value: number): number => p.step ?? (decimalsOf(value) > 0 ? 0.1 : 1)
export const osdWithin = (p: OsdParameter, value: number): number => Math.max(p.min ?? -Infinity, Math.min(p.max ?? Infinity, value))
