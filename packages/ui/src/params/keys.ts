import { useShortcut } from '../shell/shortcuts.ts'
import { useSelectedVehicle } from '../stores/index.ts'
import { commitParams, refreshParams } from './actions.ts'

/** The keys for parameters that work on every screen. TP MainV2.cs ShortcutRefresh and ShortcutCommit. */
export function useParamKeys(): void {
  const vehicle = useSelectedVehicle()
  useShortcut('F5', 'Download the parameters again and reload the screen', () => void refreshParams(vehicle))
  useShortcut('Ctrl+Y', 'Have the autopilot save its parameters to storage', () => void commitParams(vehicle))
}
