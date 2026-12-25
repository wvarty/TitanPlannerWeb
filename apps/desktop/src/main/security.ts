import { app, session, systemPreferences } from 'electron'
import { underTest } from './errors.ts'
import { devUrl, origin } from './protocols.ts'

/** What the interface itself may use; everything else is refused. The websites of web-view.ts have sessions, and rules, of their own. */
const allowed = new Set(['media', 'fullscreen', 'clipboard-sanitized-write', 'speaker-selection'])
const ours = (url: string | undefined): boolean => url === origin || url?.startsWith(`${origin}/`) === true

/** macOS asks the person once for each, and refuses without asking when the app's Info.plist has no reason. */
async function systemAllows(types: readonly string[]): Promise<boolean> {
  if (process.platform !== 'darwin') return true
  for (const t of types) if (!(await systemPreferences.askForMediaAccess(t === 'audio' ? 'microphone' : 'camera'))) return false
  return true
}

/** HID's generic desktop page (1): a joystick (4), a gamepad (5) or a multi-axis controller (8). USB HID Usage Tables 1.4, section 4. */
export const isController = (d: { collections?: readonly { usagePage?: number; usage?: number }[] }): boolean => d.collections?.some((c) => c.usagePage === 1 && (c.usage === 4 || c.usage === 5 || c.usage === 8)) === true

/** No page leaves the app, opens a window or is granted anything but the above. */
export function lockDown(): void {
  const s = session.defaultSession
  s.setPermissionRequestHandler((_contents, permission, done, details) => {
    if (!allowed.has(permission) || !ours(details.requestingUrl)) return done(false)
    // a test must not open the real camera, nor the system's question about it
    if (permission !== 'media') return done(true)
    // Chromium's made-up one may be
    if (underTest) return done(app.commandLine.hasSwitch('use-fake-device-for-media-stream'))
    void systemAllows('mediaTypes' in details ? details.mediaTypes ?? [] : []).then(done, () => done(false))
  })
  // A test finds no controller of the computer it runs on: it makes its own
  const hid = (permission: string): boolean => permission === 'hid' && !underTest
  s.setPermissionCheckHandler((_contents, permission, requester) => (allowed.has(permission) || (permission as string) === 'usb' || hid(permission)) && ours(requester.replace(/\/$/, '')))
  // WinUSB telemetry devices (ui/src/connection/radios.ts): Windows only, as in TP. And game controllers by HID, which lists one as
  // soon as it is plugged in (ui/src/joystick/devices.ts): of all HID devices only those, and they are listed, not opened
  s.setDevicePermissionHandler((d) => ours(d.origin.replace(/\/$/, '')) && (d.deviceType === 'hid' ? !underTest && isController(d.device as { collections?: { usagePage?: number; usage?: number }[] }) : process.platform === 'win32' && d.deviceType === 'usb'))
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (e) => e.preventDefault())
    if (contents.session !== s) return
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (e) => {
      // Vite reloads the page by navigating to itself
      if (!(devUrl && new URL(e.url).origin === origin)) e.preventDefault()
    })
    contents.on('will-redirect', (e) => e.preventDefault())
  })
}
