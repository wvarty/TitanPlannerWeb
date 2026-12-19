import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

// no window of its own: the joystick is read in the main one
export const windows: AppWindow[] = [{
  id: 'joystick', title: 'Joystick', width: 1120, keywords: 'gamepad controller RC override axis button expo', View: lazy(() => import('./JoystickPage.tsx')),
  tool: { group: 'Vehicle', text: 'Fly with a joystick: its axes, buttons and settings' },
}]
