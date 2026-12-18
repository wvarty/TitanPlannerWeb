/** What the Transponder tab says. TP GCSViews/FlightData.cs updateTransponder, Squawk_nud_ValueChanged. */
export interface Modes { modeA: boolean; modeC: boolean; modeS: boolean; es1090: boolean }
export type Preset = 'STBY' | 'ON' | 'ALT'
export const presets: Readonly<Record<Preset, Modes>> = {
  STBY: { modeA: false, modeC: false, modeS: false, es1090: false },
  ON: { modeA: true, modeC: false, modeS: true, es1090: true },
  ALT: { modeA: true, modeC: true, modeS: true, es1090: true },
}
export const sameModes = (a: Modes, b: Modes): boolean => a.modeA === b.modeA && a.modeC === b.modeC && a.modeS === b.modeS && a.es1090 === b.es1090
export const presetOf = (m: Modes): Preset | undefined => (Object.keys(presets) as Preset[]).find((p) => sameModes(presets[p], m))

const NIC = ['UNKNOWN', '<20.0NM', '<8.0NM', '<4.0NM', '<2.0NM', '<1.0NM', '<0.3NM', '<0.2NM', '<0.1NM', '<75m', '<25m', '<7.5m']
const NACP = ['UNKNOWN', '<10.0NM', '<4.0NM', '<2.0NM', '<1.0NM', '<0.5NM', '<0.3NM', '<0.1NM', '<0.05NM', '<30m', '<10m', '<3m']
/** The field has four bits, so it can say more than the standard names. */
export const nicText = (n: number): string => NIC[n] ?? `Reserved (${n})`
export const nacpText = (n: number): string => NACP[n] ?? `Reserved (${n})`

/** "1200" is 1200; undefined for what is not a code of up to four digits 0 to 7. */
export const parseSquawk = (text: string): number | undefined => (/^[0-7]{1,4}$/.test(text.trim()) ? Number(text) : undefined)
export const squawkText = (code: number): string => String(code).padStart(4, '0')
/** The next code up or down: 1207 goes to 1210. */
export const stepSquawk = (code: number, by: number): number =>
  Number(Math.max(0, Math.min(0o7777, (parseInt(String(code).replace(/[89]/g, '7'), 8) || 0) + by)).toString(8))
/** ASCII that can be printed, as the message has it; without the blanks and zeros that fill it up. */
export const flightIdText = (v: unknown): string => (typeof v === 'string' ? v.split('\0')[0]!.trimEnd() : '')
export const isFlightId = (s: string): boolean => /^[\x20-\x7e]{0,8}$/.test(s)
