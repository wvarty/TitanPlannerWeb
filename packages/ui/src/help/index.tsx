import type { ReactNode } from 'react'
import { Button, Card, Checkbox, Icon, showError, toast } from '../components/index.ts'
import { keysText, shortcutList } from '../shell/shortcut-list.ts'
import { inBrowser } from '../stores/browser.ts'
import { desktop, useSetting } from '../stores/index.ts'
import { useSelectedVehicle } from '../stores/vehicles.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { helpLinks, problemUrl } from './links.ts'
import { importFromFolder } from '../shell/platform.tsx'
import { openPage, UpdatesCard, useAppInfo } from './UpdatesCard.tsx'
import './help.css'

const Line = ({ name, children }: { name: string; children: ReactNode }) => <div className="kv"><span className="k">{name}</span><span style={{ fontWeight: 600 }}>{children}</span></div>
const systems: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }

/** TP GCSViews/Help.cs. */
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
        <div className="col g6">
          <Card title="About">
            <Line name="Titan Planner"><span className="n">{info?.version ?? '-'}</span></Line>
            <Line name="Based on">Mission Planner</Line>
            <Line name="MAVLink">ardupilotmega, v2</Line>
            <div className="fx g6 wrap"><Button onClick={copy}>Copy the Details</Button><Button onClick={() => showWindow('licenses')}>Open Source Licenses</Button>{!inBrowser && <Button onClick={() => void importFromFolder()}>Import from Titan Planner…</Button>}</div>
          </Card>
          {!inBrowser && <UpdatesCard title={<span className="ct">Updates</span>} />}
        </div>
        <Card title="Guides">
          {[...helpLinks, { name: 'Report a problem', about: 'Opens with the details filled in', url: problemUrl(details) }].map((l) => (
            <button key={l.name} type="button" className="help-link" onClick={() => openPage(l.url)}><span style={{ fontWeight: 600 }}>{l.name}</span><span className="t2 s12 el grow">{l.about}</span><Icon name="ext" size={14} /></button>
          ))}
        </Card>
        <div className="col g6">
          <Card title="Keyboard">
            {shortcutList.map((s) => (
              <div key={s.where + s.keys} className="kv"><span className="k col"><span style={{ color: 'var(--t1)' }}>{s.text}</span>{s.where !== 'Everywhere' && <span className="t3 s12">{s.where}</span>}</span>
                <span className="fx g4">{keysText(s.keys).split(' ').map((k, i) => (k === 'to' ? <span key={i}>to</span> : <span key={i} className="kbd">{k}</span>))}</span></div>
            ))}
          </Card>
          <Card title="When something is wrong">
            <div className="fx g6 wrap">{!inBrowser && <Button disabled={!info} onClick={() => void desktop.call('shell.showItem', { path: info!.appLogDir }).catch((e: unknown) => showError('The log folder was not opened', e))}>Open the Log Folder</Button>}
              <Button onClick={() => showWindow('console')}>Show the Console</Button></div>
            {!inBrowser && <div className="kv"><span className="k">Write a debug log</span><Checkbox label="Write a debug log" checked={debug} onChange={setDebug} /></div>}
            <span className="t3 s12">No crash reports or statistics are sent.</span>
          </Card>
        </div>
      </div>
    </div></div>
  )
}
