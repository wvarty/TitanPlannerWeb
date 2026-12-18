// apart from the windows themselves, so that a map does not load them
import { useShortcut } from '../../shell/shortcuts.ts'
import { closeWindow, isWindowOpen, showWindow } from '../WindowHost.tsx'

/** TP OfflineMapsForm. With it open already it comes to the front. */
export const openOfflineMaps = (): void => showWindow('offline-maps')
export const closeOfflineMaps = (): void => { if (isWindowOpen('offline-maps')) closeWindow('offline-maps') }
/** TP MainV2.ProcessCmdKey's keys. */
export function useMapKeys(): void {
  useShortcut('Ctrl+W', 'Open the propagation settings', () => showWindow('propagation'))
  useShortcut('Ctrl+X', 'Open the map cache', () => showWindow('map-cache'))
}
/** Downloads the picked area, or what the map shows. */
export const downloadArea = async (): Promise<void> => (await import('./DownloadArea.tsx')).downloadArea()
