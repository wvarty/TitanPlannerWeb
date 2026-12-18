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
  s.setPermissionCheckHandler((_contents, permission, requester) => (allowed.has(permission) || (permission as string) === 'usb') && ours(requester.replace(/\/$/, '')))
  // WinUSB telemetry devices (ui/src/connection/radios.ts): Windows only, as in TP
  s.setDevicePermissionHandler((d) => process.platform === 'win32' && d.deviceType === 'usb' && ours(d.origin.replace(/\/$/, '')))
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
