// apart from the window itself, so that the shell does not load it
import { registerShellAction } from '../shell/actions.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { showWindow } from '../windows/WindowHost.tsx'

export const SEARCH_ID = 'tools-search'
export function focusSearch(): void {
  const search = document.getElementById(SEARCH_ID)
  if (!(search instanceof HTMLInputElement)) return
  search.focus()
  search.select()
}
/** TP temp.ShowWindow. With it open already it comes to the front, at its search. */
export function showTools(): void {
  showWindow('tools')
  focusSearch()
}
registerShellAction('tools', showTools)
/** TP MainV2.ProcessCmdKey's keys. */
export function useToolKeys(): void {
  useShortcut('Ctrl+F', 'Open the Tools window', showTools)
  useShortcut('Ctrl+L', 'Open the LRH Dashboard', () => showWindow('lrh'))
  useShortcut('Ctrl+Shift+L', 'Open the spectrogram', () => showWindow('spectrogram'))
}
