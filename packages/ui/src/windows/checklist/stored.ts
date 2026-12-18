/** A list of TP's that is kept as the text of TP's own file, in the setting of the file's name; with its import and export. */
import { useMemo } from 'react'
import { confirm, showError, toast } from '../../components/index.ts'
import { desktop, readSetting, useSetting, writeSetting } from '../../stores/index.ts'

export interface StoredList<T> {
  /** TP's file, which is the setting's key */
  file: string
  /** "check", "checks" */
  one: string
  many: string
  parse(xml: string): T[]
  format(list: readonly T[]): string
  /** what there is before any is kept */
  first: readonly T[]
}
const parsed = <T>(s: StoredList<T>, text: string): readonly T[] => {
  if (!text) return s.first
  try {
    return s.parse(text)
  } catch (e) {
    console.error(`${s.file} could not be read`, e)
    return s.first
  }
}
export function useStored<T>(s: StoredList<T>): [readonly T[], (list: readonly T[]) => void] {
  const [text] = useSetting(s.file, '')
  return [useMemo(() => parsed(s, text), [s, text]), (list) => writeSetting(s.file, s.format(list))]
}
export const countOf = (s: { one: string; many: string }, n: number): string => `${n} ${n === 1 ? s.one : s.many}`

const filters = [{ name: 'XML files', extensions: ['xml'] }, { name: 'All files', extensions: ['*'] }]
export async function importList<T>(s: StoredList<T>): Promise<void> {
  try {
    const file = await desktop.call('file.open', { title: `Import ${s.file}`, filters })
    if (!file) return
    const list = s.parse(file.text), here = parsed(s, readSetting(s.file, ''))
    if (readSetting(s.file, '') && here.length && !await confirm({ title: 'Import', text: `Replace the ${countOf(s, here.length)} here with the ${countOf(s, list.length)} of ${file.name}?`, action: 'Replace', danger: true })) return
    writeSetting(s.file, s.format(list))
    toast({ title: `${countOf(s, list.length)} imported` })
  } catch (e) {
    await showError(`The ${s.many} couldn’t be imported`, e)
  }
}
export async function exportList<T>(s: StoredList<T>): Promise<void> {
  try {
    const list = parsed(s, readSetting(s.file, ''))
    const saved = await desktop.call('file.save', { title: `Export ${s.file}`, name: s.file, filters, text: s.format(list) })
    if (saved) toast({ title: `${countOf(s, list.length)} exported to ${saved.path.split(/[\\/]/).pop()}` })
  } catch (e) {
    await showError(`The ${s.many} couldn’t be saved`, e)
  }
}
