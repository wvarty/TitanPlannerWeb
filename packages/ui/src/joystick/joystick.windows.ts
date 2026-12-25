import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

// A window of its own, as TP's (JoystickSetup.Open): as big as its page with all of it side by side. The main window reads the
// joystick and flies with it (session.ts), so that this one can be closed
export const windows: AppWindow[] = [{
  id: 'joystick', title: 'Joystick', width: 1120, own: true, popOut: { width: 1300, height: 760 }, keywords: 'gamepad controller RC override axis button expo', View: lazy(() => import('./JoystickPage.tsx')),
  tool: { group: 'Vehicle', text: 'Fly with a joystick: its axes, buttons and settings' },
}]
