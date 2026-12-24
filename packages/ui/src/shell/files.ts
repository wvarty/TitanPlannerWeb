/** Files opened with the app: from the system, the command line, or dropped on the window. Each kind belongs to one part of the app. */
import { useEffect } from 'react'
import { create } from 'zustand'
import type { LaunchRequest } from '@tpn/core/link/command-line.ts'
import { showError, showMessage } from '../components/dialogs.tsx'
import { desktop } from '../stores/clients.ts'
import { openLog } from '../fly/tlogs/playback.ts'
import { openTheme } from '../stores/themes.ts'
import { navigate } from './navigation.ts'

type Opener = (path: string) => void | Promise<void>
/** A parameter file that was opened with the app, until the Parameters page takes it. */
export const useOpenedParams = create<{ file?: File | undefined }>(() => ({}))
const params: Opener = async (path) => {
  const { name, data } = await desktop.call('file.read', { path })
  useOpenedParams.setState({ file: new File([new Uint8Array(data)], name) })
  navigate('setup', 'raw-params')
}
const plan: Opener = async (path) => {
  const file = await desktop.call('file.read', { path })
  navigate('plan')
  const { takeFiles } = await import('../plan/files.ts')
  await takeFiles([file])
}
const openers = new Map<string, Opener>([
  ['mpsystheme', openTheme], ['mpusertheme', openTheme],
  ['param', params], ['parm', params], ['waypoints', plan], ['mission', plan],
  ['tlog', async (path) => {
    navigate('fly')
    await openLog(path)
  }],
  // a dataflash or PX4 log is graphed, as TP's command line opens one in Log Browse
  ...(['bin', 'log', 'ulg'] as const).map((e): [string, Opener] => [e, async (path) => { (await import('../logs/open.tsx')).browseLog(path) }]),
])
/** `registerFileOpener(['waypoints'], …)`: that part's own way to open one, given its whole path. */
export function registerFileOpener(extensions: readonly string[], open: Opener): void {
  for (const e of extensions) openers.set(e.toLowerCase(), open)
}
const extensionOf = (path: string): string => /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
export const canOpen = (path: string): boolean => openers.has(extensionOf(path))
export async function openFile(path: string): Promise<void> {
  const name = path.split(/[\\/]/).pop() ?? path
  const open = openers.get(extensionOf(path))
  if (!open) return showMessage(name, 'Titan Planner does not open files of this kind.')
  try {
    await open(path)
  } catch (e) {
    await showError(`Could not open ${name}`, e)
  }
}

const launchers = new Map<string, (request: LaunchRequest) => void>()
/** What the command line's `-joy`, `-rtk`, `-script`, `-cam` or `-gstream` does. MainV2.OnLoad */
export const registerLaunchOption = (option: keyof LaunchRequest, run: (request: LaunchRequest) => void): void => void launchers.set(option, run)
export function runLaunchOption(option: keyof LaunchRequest, request: LaunchRequest): void {
  const run = launchers.get(option)
  if (run) run(request)
  else void showMessage('Command line', `-${option} is not available in this build.`)
}

// Files dropped on the window: the preload script sends their paths, which a page is not given. The part under the pointer that
// wants them comes first; otherwise each is opened.
type Drop = (paths: readonly string[]) => void
let target: Drop | undefined
/** For a part of the page with a use of its own for dropped files: spread on its element. */
export function useFileDrop(take: Drop): { onDragOver(e: React.DragEvent): void; onDrop(e: React.DragEvent): void } {
  useEffect(() => () => {
    if (target === take) target = undefined
  })
  return {
    onDragOver(e) {
      if (e.dataTransfer.types.includes('Files')) e.preventDefault()
    },
    onDrop(e) {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      target = take
    },
  }
}
export function followDrops(): void {
  const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files') === true
  window.addEventListener('dragover', (e) => files(e) && e.preventDefault())
  let ours = false
  window.addEventListener('drop', (e) => {
    if (!files(e)) return
    // another part handled it by itself (CONFIG's MAVFtp)
    ours = !e.defaultPrevented || target !== undefined
    e.preventDefault()
  })
  window.addEventListener('message', (e: MessageEvent<{ type?: string; paths?: string[] }>) => {
    if (e.source !== window || e.data?.type !== 'tpn:files' || !e.data.paths) return
    const take = target
    target = undefined
    if (!ours) return
    if (take) take(e.data.paths)
    else for (const path of e.data.paths.filter(canOpen)) void openFile(path)
  })
}
