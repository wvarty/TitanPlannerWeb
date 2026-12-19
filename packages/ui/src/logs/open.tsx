import { Suspense } from 'react'
import { lazy } from '../components/lazy.ts'
import { Dialog, showError } from '../components/index.ts'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { desktop, readSetting, writeSetting } from '../stores/index.ts'
import { closeWindow, showNode } from '../windows/WindowHost.tsx'

const LogBrowse = lazy(() => import('./LogBrowse.tsx'))
export const LOG_FILTERS = [{ name: 'Logs', extensions: ['bin', 'log', 'tlog', 'ulg'] }, { name: 'All files', extensions: ['*'] }]
/** the folder the last log came from */
const FOLDER = 'LogBrowse_folder'
export const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path
const folderOf = (path: string): string => path.slice(0, path.length - fileName(path).length - 1)

/** Asks for a log; undefined when none was chosen. */
export async function chooseLog(title: string, filters = LOG_FILTERS): Promise<string | undefined> {
  try {
    const folder = readSetting(FOLDER, '') || (await desktop.call('app.info', {})).logDir
    const path = await desktop.call('file.choosePath', { title, directory: false, filters, ...(folder ? { folder } : {}) })
    if (path) writeSetting(FOLDER, folderOf(path))
    return path ?? undefined
  } catch (e) {
    await showError(title, e)
    return undefined
  }
}
/** Asks for logs, as many as are wanted. */
export async function chooseLogs(title: string, filters = LOG_FILTERS): Promise<string[]> {
  try {
    const folder = readSetting(FOLDER, '') || (await desktop.call('app.info', {})).logDir
    const paths = await desktop.call('file.choosePaths', { title, filters, ...(folder ? { folder } : {}) })
    if (paths[0]) writeSetting(FOLDER, folderOf(paths[0]))
    return paths
  } catch (e) {
    await showError(title, e)
    return []
  }
}
export async function chooseFolder(title: string): Promise<string | null> {
  return desktop.call('file.choosePath', { title, directory: true, filters: [] }).catch(async (e: unknown) => {
    await showError(title, e)
    return null
  })
}
export const showInFolder = (path: string): void => void desktop.call('shell.showItem', { path }).catch((e: unknown) => showError('Open Log Folder', e))

let windows = 0
/** Opens the log browser on a log, each in a window of its own. */
export function browseLog(path: string): void {
  const id = `logbrowse ${++windows}`
  showNode(id, (at) => (
    <Dialog title="Log Browse" width="min(1500px, calc(100vw - 120px))" modal={false} at={{ x: Math.min(at.x, 110), y: Math.min(at.y, 70) }} onClose={() => closeWindow(id)}>
      <ErrorBoundary name="Log Browse"><Suspense fallback={null}><LogBrowse path={path} /></Suspense></ErrorBoundary>
    </Dialog>
  ))
}
/** TP's View Log: asks for a log and opens it. */
export async function viewLog(): Promise<void> {
  const path = await chooseLog('View Log')
  if (path) browseLog(path)
}
