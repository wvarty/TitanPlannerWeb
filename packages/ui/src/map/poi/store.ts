/** The points of interest, the same in every window. TP keeps them in poi.txt; here that text is the setting of the same name. */
import { useMemo } from 'react'
import { mergePois, poiName, writePois, type Poi } from '@tgcs/core/poi/poi.ts'
import { confirm, showError, showMessage, toast } from '../../components/index.ts'
import { desktop, readSetting, useSetting, writeSetting } from '../../stores/index.ts'

export type { Poi }
const KEY = 'poi.txt'
const read = (): Poi[] => mergePois([], readSetting(KEY, '')).pois
const save = (pois: readonly Poi[]): void => writeSetting(KEY, pois.length ? writePois(pois) : null)
export function usePois(): readonly Poi[] {
  const [text] = useSetting(KEY, '')
  return useMemo(() => mergePois([], text).pois, [text])
}
export const hasPois = (): boolean => readSetting(KEY, '') !== ''
export const addPoi = (p: Poi): void => save([...read(), { ...p, name: poiName(p.name) }])
/** Both as usePois gives them: by their place in the list. */
export const changePoi = (index: number, p: Poi): void => save(read().map((o, i) => (i === index ? { ...p, name: poiName(p.name) } : o)))
export const deletePoi = (index: number): void => save(read().filter((_, i) => i !== index))

const count = (n: number) => `${n} ${n === 1 ? 'POI' : 'POIs'}`
const filters = [{ name: 'POI files', extensions: ['txt'] }, { name: 'All files', extensions: ['*'] }]
export async function importPois(): Promise<void> {
  try {
    const file = await desktop.call('file.open', { title: 'Import POIs', filters })
    if (!file) return
    const { pois, added, skipped } = mergePois(read(), file.text)
    if (added) save(pois)
    toast({ title: added || skipped ? `${count(added)} imported${skipped ? `, ${skipped} already here` : ''}` : 'No POIs found to import' })
  } catch (e) {
    await showError('The POIs couldn’t be imported', e)
  }
}
export async function exportPois(): Promise<void> {
  try {
    const pois = read()
    const saved = await desktop.call('file.save', { title: 'Export POIs', name: 'POIs.txt', filters, text: writePois(pois) })
    if (saved) toast({ title: `${count(pois.length)} exported to ${saved.path.split(/[\\/]/).pop()}` })
  } catch (e) {
    await showError('The POIs couldn’t be exported', e)
  }
}
export async function clearPois(): Promise<void> {
  const n = read().length
  if (!n) return void showMessage('Clear All POIs', 'There are none.')
  if (await confirm({ title: 'Clear All POIs', text: `${n === 1 ? 'Delete the POI?' : `Delete all ${n} POIs?`} This can't be undone.\n\nExport them first to keep them.`, action: 'Delete', danger: true })) save([])
}
