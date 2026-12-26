import type { ReactNode } from 'react'
import { Button, Card, Checkbox, Icon, LinkButton, showError, toast } from '../components/index.ts'
import { inBrowser } from '../stores/browser.ts'
import { desktop, useSetting } from '../stores/index.ts'
import { useSelectedVehicle } from '../stores/vehicles.ts'
import { DesktopDownload, offersDesktop, releasePage } from '../connection/DesktopDownload.tsx'
import { showWindow } from '../windows/WindowHost.tsx'
import { helpLinks, problemUrl } from './links.ts'
import { importFromFolder } from '../shell/platform.tsx'
import { openPage, useAppInfo } from './UpdatesCard.tsx'
import './help.css'

const Line = ({ name, children }: { name: string; children: ReactNode }) => <div className="kv"><span className="k">{name}</span><span style={{ fontWeight: 600 }}>{children}</span></div>
const systems: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }

/** TP GCSViews/Help.cs. Updates are in CONFIG, TitanPlanner, and the keys are found in Search (F-59). */
export default function Help() {
  const info = useAppInfo()
  const vehicle = useSelectedVehicle()
  const [debug, setDebug] = useSetting('debug_log', false)
  const details = [`Titan Planner Web ${info?.version ?? ''}`, `${systems[info?.platform ?? ''] ?? info?.platform ?? ''}, ${info?.runtime ?? ''}`, ...(vehicle ? [`Vehicle: ${vehicle.firmware}`] : [])].join('\n')
  const copy = () => void desktop.call('clipboard.write', { text: details }).then(() => toast({ tone: 'success', title: 'Copied' }), (e: unknown) => showError('The details were not copied', e))
  return (
    <div className="body"><div className="pn grow help">
      <h1 className="h1">Help</h1>
      <div className="help-cards">
        <Card title="About">
            <Line name="Titan Planner"><span className="n">{info?.version ?? '-'}</span></Line>
            <Line name="Based on">Mission Planner</Line>
            <Line name="MAVLink">ardupilotmega, v2</Line>
            <div className="fx g6 wrap"><Button onClick={copy}>Copy the Details</Button><Button onClick={() => showWindow('licenses')}>Open Source Licenses</Button>{!inBrowser && <Button onClick={() => void importFromFolder()}>Import from Titan Planner…</Button>}</div>
        </Card>
        {offersDesktop() && (
          <Card title="Desktop App">
            <span className="s12 t2">Adds UDP and TCP links, SITL, RTSP and UDP video, and updates by itself. This is the latest development build.</span>
            <div className="fx g12 wrap"><DesktopDownload /><LinkButton className="s12" onClick={() => openPage(releasePage)}>All Downloads</LinkButton></div>
          </Card>
        )}
        <Card title="Guides">
          {[...helpLinks, { name: 'Report a problem', about: 'Opens with the details filled in', url: problemUrl(details) }].map((l) => (
            <button key={l.name} type="button" className="help-link" onClick={() => openPage(l.url)}><span style={{ fontWeight: 600 }}>{l.name}</span><span className="t2 s12 el grow">{l.about}</span><Icon name="ext" size={14} /></button>
          ))}
        </Card>
        <Card title="When something is wrong">
            <div className="fx g6 wrap">{!inBrowser && <Button disabled={!info} onClick={() => void desktop.call('shell.showItem', { path: info!.appLogDir }).catch((e: unknown) => showError('The log folder was not opened', e))}>Open the Log Folder</Button>}
              <Button onClick={() => showWindow('console')}>Show the Console</Button></div>
            {!inBrowser && <div className="kv"><span className="k">Write a debug log</span><Checkbox label="Write a debug log" checked={debug} onChange={setDebug} /></div>}
            <span className="t3 s12">No crash reports or statistics are sent.</span>
        </Card>
      </div>
    </div></div>
  )
}
