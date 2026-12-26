import { toAsl } from '@tgcs/core/mission/items.ts'
import { hasLocation } from '@tgcs/core/mission/flight.ts'
import { confirm, showError } from '../../components/index.ts'
import { desktop, link, readSetting, writeSetting } from '../../stores/index.ts'
import { editor } from '../../plan/context.ts'
import { ground } from '../../plan/ground.ts'
import { WEB_PORT, webConfig } from './web-config.ts'

/** The mission's points and home with their heights above the sea, as /wps.kml shows them. */
export function planPoints(): { lat: number; lng: number; alt: number; tag: string }[] {
  const home = editor.home
  return [
    ...(home ? [{ lat: home.lat, lng: home.lng, alt: home.alt, tag: 'H' }] : []),
    ...editor.items(0).flatMap((i, n) => (hasLocation(i) ? [{ lat: i.lat, lng: i.lng, alt: toAsl(i.alt, i.frame, home?.alt ?? 0, ground.at(i)), tag: String(n + 1) }] : [])),
  ]
}
/** Keeps what the server shows of the plan as the plan is, from the first View KML on. */
let following = false
const send = () => link.call('web.plan', { points: planPoints() })
function follow(): void {
  if (following) return
  following = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const later = () => { timer ??= setTimeout(() => { timer = undefined; void send().catch(() => {}) }, 500) }
  editor.onChange(later)
  ground.subscribe(later)
}
/** TP FlightPlanner.cs kMLOverlayToolStripMenuItem / "View KML": the plan in Google Earth, through the web server. */
export async function viewKml(): Promise<void> {
  try {
    if (!readSetting('WebServer_on', false)) {
      if (!(await confirm({ title: 'View KML', text: 'Google Earth reads the plan from this app’s web server, which is off. Turn it on? Only programs on this computer can reach it.', action: 'Turn on' }))) return
      writeSetting('WebServer_lan', false)
      writeSetting('WebServer_on', true)
    }
    const state = await link.call('web.configure', await webConfig())
    if (!state.running) throw new Error(state.status)
    follow()
    await send()
    await desktop.call('shell.openExternal', { url: `http://127.0.0.1:${readSetting('WebServer_port', WEB_PORT)}/network.kml` })
  } catch (e) {
    void showError('View KML', e)
  }
}
