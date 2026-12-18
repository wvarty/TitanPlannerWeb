import { Menu, type MenuItemConstructorOptions } from 'electron'

/**
 * macOS needs a menu for its editing keys; elsewhere TP has none, and Electron's would take F11, Ctrl+R and Ctrl+W.
 * Reload and Close are left out: their keys are TP shortcuts (Ctrl+R reboots the autopilot), and neither belongs in flight.
 */
export function setMenu(): void {
  if (process.platform !== 'darwin') return Menu.setApplicationMenu(null)
  const separator: MenuItemConstructorOptions = { type: 'separator' }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, separator, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, separator, { role: 'toggleDevTools' }] },
    { label: 'Window', role: 'window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, separator, { role: 'front' }] },
  ]))
}
