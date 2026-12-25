import { Icon } from '../theme/Icon.tsx'
import { MenuButton } from '../components/Menu.tsx'
import { useShortcut } from '../shell/shortcuts.ts'
import { useJoystick } from '../stores/joystick.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { toggleEnabled } from './session.ts'

/**
 * TP Controls/ToolStripJoystickButton.cs: on the top bar while a joystick is plugged in, in the text's color, and in the accent
 * while it flies the vehicle. Pressed: Enable or Disable, and Settings, which is the joystick's window.
 */
export function JoystickChip() {
  const { connected, enabled } = useJoystick()
  useShortcut('Ctrl+J', 'Open the joystick setup', () => showWindow('joystick'))
  if (!connected) return null
  return (
    <MenuButton className={`chip ${enabled ? 'cy' : ''}`} style={{ padding: '0 8px' }} label={`Joystick, ${enabled ? 'enabled' : 'disabled'}`} entries={[
      { label: enabled ? 'Disable' : 'Enable', onSelect: () => void toggleEnabled() },
      { label: 'Settings', shortcut: 'Ctrl+J', onSelect: () => showWindow('joystick') },
    ]}><Icon name="joy" size={20} /></MenuButton>
  )
}
