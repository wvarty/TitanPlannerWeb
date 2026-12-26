import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import { desktop } from './clients.ts'

/** TP's settings as main has them: text under TP's keys. Loaded before the first render. */
const useSettings = create<{ values: Record<string, string> }>(() => ({ values: {} }))
type Value = string | number | boolean
/** `useSetting('x', 0)` is a number, not the type 0. */
type Wide<T> = T extends boolean ? boolean : T extends number ? number : T extends string ? string : never

/** The text as the fallback's type; the fallback when it cannot be read as one, as TP's GetBoolean and GetInt32 do. */
export function parseSetting<T extends Value>(text: string | undefined, fallback: T): Wide<T> {
  const same = fallback as unknown as Wide<T>
  if (text === undefined) return same
  if (typeof fallback === 'boolean') {
    const t = text.trim().toLowerCase()
    return (t === 'true' ? true : t === 'false' ? false : fallback) as Wide<T>
  }
  if (typeof fallback === 'number') return (text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : fallback) as Wide<T>
  return text as Wide<T>
}
/** TP writes "True" and "False". */
export const formatSetting = (v: Value): string => (typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v))

export const readSetting = <T extends Value>(key: string, fallback: T): Wide<T> => parseSetting(useSettings.getState().values[key], fallback)

/** Null removes it. */
export function writeSetting(key: string, value: Value | null): void {
  const text = value === null ? null : formatSetting(value)
  merge({ [key]: text })
  desktop.call('settings.set', { values: { [key]: text } }).catch((e: unknown) => console.error(`Setting ${key} was not saved`, e))
}
/** A setting under TP's key, and its setter. Every window sees a change. */
export function useSetting<T extends Value>(key: string, fallback: T): [Wide<T>, (value: Wide<T> | null) => void] {
  const value = useSettings((s) => parseSetting(s.values[key], fallback))
  return [value, useCallback((v: Wide<T> | null) => writeSetting(key, v), [key])]
}

function merge(changed: Record<string, string | null>): void {
  useSettings.setState((s) => {
    const values = { ...s.values }
    for (const [k, v] of Object.entries(changed)) {
      if (v === null) delete values[k]
      else values[k] = v
    }
    return { values }
  })
}
export async function loadSettings(): Promise<void> {
  desktop.on('settings', merge)
  useSettings.setState({ values: await desktop.call('settings.all', {}) })
}
export const onSettings = (cb: () => void): (() => void) => useSettings.subscribe(cb)
export const settingsFrom = (prefix: string): Record<string, string> => Object.fromEntries(Object.entries(useSettings.getState().values).filter(([k]) => k.startsWith(prefix)))
/** Every setting whose key starts with `prefix`: TP keeps some lists as a setting for each entry. */
export function useSettingsFrom(prefix: string): Readonly<Record<string, string>> {
  const values = useSettings((s) => s.values)
  const text = JSON.stringify(Object.entries(values).filter(([k]) => k.startsWith(prefix)))
  return useMemo(() => Object.fromEntries(JSON.parse(text) as [string, string][]), [text])
}
