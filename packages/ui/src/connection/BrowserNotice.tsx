/** What a computer's first visit to the browser version says: what it can't do, and where the desktop app is. */
import './BrowserNotice.css'
import { useState, type ReactNode } from 'react'
import { Button, Dialog } from '../components/index.ts'
import { useT } from '../components/text.ts'
import { can } from '../stores/browser.ts'
import { Icon } from '../theme/Icon.tsx'
import { offersDesktop, countDownload, useDesktopDownload } from './DesktopDownload.tsx'
import { useLaptop } from './laptop.ts'

/** By itself, not among the settings: a profile chosen or the settings reset does not bring it back. */
const KEY = 'tgcs:browser-notice'
// a browser that keeps nothing for the site shows it at each visit
const seen = (): boolean => { try { return localStorage.getItem(KEY) !== null } catch { return false } }
const remember = (): void => { try { localStorage.setItem(KEY, 'dismissed') } catch (e) { console.warn('The browser keeps nothing for this site', e) } }

/** spec/docs/11-decisions-needed.md, F-80 */
const here = ['No install', 'Flight, planning, setup and tuning', 'USB serial (Chrome or Edge)', 'Webcam and capture card video']
const desktopAdds = ['Everything in the browser version', 'UDP and TCP', 'SITL', 'RTSP, UDP and GStreamer video', 'Python scripts, SSH and NTRIP', 'Works offline']

/** Not over a laptop's offer to join it, nor with `?quiet`, where nothing opens by itself. */
export function BrowserNotice() {
  const joining = useLaptop((s) => s.offer !== undefined)
  const [open, setOpen] = useState(() => offersDesktop() && !new URLSearchParams(location.search).has('quiet') && !seen())
  return open && !joining ? <Notice onClose={() => {
    remember()
    setOpen(false)
  }} /> : null
}
function Notice({ onClose }: { onClose(): void }) {
  const t = useT(), download = useDesktopDownload()
  return (
    <Dialog title="Welcome to TitanGCS" width={600} onClose={onClose}>
      <p className="m0">{t('This is TitanGCS running in your browser. Plug in your vehicle or radio over USB and connect. The browser version has some limitations: no UDP or TCP connections, no SITL and no network video. The desktop app supports all of these.')}</p>
      {!can.serial && <p className="m0 yl" role="alert">{t('This browser has no Web Serial, so it can’t connect to a vehicle over USB. Open this page in Chrome or Edge.')}</p>}
      <div className="bnote">
        <Way title="Browser" points={here}><Button size="large" onClick={onClose}>Continue in Browser</Button></Way>
        <Way title="Desktop app" points={desktopAdds}><a className="btn pri lg" href={download.href} target="_blank" rel="noopener noreferrer" onClick={() => countDownload('welcome', download.system)}>{t(download.label)}</a></Way>
      </div>
    </Dialog>
  )
}
function Way({ title, points, children }: { title: string; points: readonly string[]; children: ReactNode }) {
  const t = useT()
  return (
    <section aria-label={t(title)}>
      <h3>{t(title)}</h3>
      <ul>{points.map((p) => <li key={p}><Icon name="check" size={16} />{t(p)}</li>)}</ul>
      {children}
    </section>
  )
}
