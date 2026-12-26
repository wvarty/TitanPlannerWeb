import { confirm, showError, showMessage, toast } from '../components/index.ts'
import { services, useLinks } from '../stores/index.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { withProgress } from '../windows/maps/progress.tsx'
import { countText } from './vehicle-logs.ts'
import { chooseFolder, fileName } from './open.tsx'
import { useConvert } from './formats.ts'
import type { LogFormatName } from '@tgcs/core/api/services-logs.ts'

/** The Convert Logs window, at one of its formats. */
export function convertTo(to: LogFormatName, paths?: readonly string[]): void {
  useConvert.setState({ to, ...(paths ? { paths } : {}) })
  showWindow('log-convert')
}
/** TP's Re-sort All Logs: every log goes to the folder of its vehicle's type and system ID. */
export const sortAllLogs = (): Promise<void> => sort('Re-sort All Logs', 'the log folder')
/** TP's Sort TLogs: the same, in a folder that is picked. */
export async function sortFolder(): Promise<void> {
  const folder = await chooseFolder('Sort TLogs')
  if (folder) await sort('Sort TLogs', folder, folder)
}
/** how many of the logs left in place are named */
const SHOWN = 10
async function sort(title: string, where: string, folder?: string): Promise<void> {
  if (!(await confirm({ title, text: `Every log in ${where} and the folders under it is moved to a folder there for its vehicle type and system ID. Empty logs are deleted.`, action: 'Sort' }))) return
  try {
    const exclude = Object.values(useLinks.getState().links).flatMap((l) => l.tlog ?? [])
    const { moved, deleted, skipped } = await withProgress(title, (w) => services.call('logs.sort', { recursive: true, exclude, ...(folder ? { folder } : {}) }, w))
    const did = `${moved ? `${countText(moved, 'file')} moved` : skipped.length ? 'None moved' : 'None had to be moved'}${deleted ? `, ${countText(deleted, 'empty one')} deleted` : ''}`
    if (skipped.length === 0) return void toast({ tone: 'success', title: 'The logs are sorted', text: did })
    const more = skipped.length - SHOWN
    await showMessage(title, `${did}. ${countText(skipped.length, 'log')} left in place:\n${skipped.slice(0, SHOWN).map((s) => `${fileName(s.path)}: ${s.reason}`).join('\n')}${more > 0 ? `\nand ${more} more` : ''}`)
  } catch (e) {
    if (!(e instanceof Error && e.name === 'AbortError')) await showError(title, e)
  }
}
