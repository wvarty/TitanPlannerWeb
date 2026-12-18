import { useEffect, useRef, useState } from 'react'
import { webTools, type WebDevice, type WebTool } from '@tpn/core/api/webview.ts'
import { Button, Dialog, EmptyState } from '../../../components/index.ts'
import { confirm, showError } from '../../../components/dialogs.tsx'
import { inBrowser } from '../../../stores/browser.ts'
import { desktop } from '../../../stores/clients.ts'

interface WebToolProps { tool: WebTool; title: string; unreachable?: string; /** said before it is first loaded */ first?: { tag: string; text: string } }
/** A browser shows it in a tab of its own: a site inside another's page is not given devices. */
function WebToolPage(props: WebToolProps) {
  if (!inBrowser) return <ElectronPage {...props} />
  const { url } = webTools[props.tool]
  return (
    <div className="pn col grow">
      <EmptyState icon="ext" title={props.title} actions={<Button variant="primary" onClick={() => void desktop.call('shell.openExternal', { url }).catch((e: unknown) => showError(props.title, e))}>Open in a New Tab</Button>}>
        {props.first?.text ?? props.unreachable ?? url.replace(/^https?:\/\//, '')}
      </EmptyState>
    </div>
  )
}
/**
 * A website in the page. Electron draws it over the page in a view of its own, so it is hidden while anything of ours is on
 * top: a dialog, a menu, the list of devices the site asks for.
 */
function ElectronPage({ tool, title, unreachable, first }: WebToolProps) {
  const { url } = webTools[tool]
  const place = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ state: 'loading' | 'loaded' | 'failed'; error?: string | undefined }>({ state: 'loading' })
  const [devices, setDevices] = useState<{ kind: string; devices: WebDevice[] }>()

  const [ready, setReady] = useState(!first)
  useEffect(() => {
    if (first && !ready) void confirm({ title: first.tag, text: first.text, action: 'OK', showAgain: first.tag }).then(() => setReady(true))
  }, [first, ready])
  useEffect(() => {
    if (!ready) return
    const offs = [
      desktop.on('webview', (e) => e.tool === tool && setState(e)),
      desktop.on('webviewDevices', (e) => e.tool === tool && setDevices(e.done ? undefined : e)),
    ]
    let shown = ''
    const put = () => {
      const r = place.current?.getBoundingClientRect()
      const covered = document.querySelector('dialog:modal, [popover]:popover-open') !== null
      const next = !r || covered || !r.width || !r.height ? '' : [r.x, r.y, r.width, r.height].map(Math.round).join()
      if (next === shown) return
      shown = next
      const [x = 0, y = 0, width = 0, height = 0] = next.split(',').map(Number)
      const asked = next ? desktop.call('webview.show', { tool, bounds: { x, y, width, height } }) : desktop.call('webview.hide', { tool })
      asked.catch((e: unknown) => void showError(title, e))
    }
    // the place moves with splitters, panels and the window; nothing tells of all of them
    const timer = window.setInterval(put, 100)
    put()
    return () => {
      window.clearInterval(timer)
      offs.forEach((off) => off())
      desktop.call('webview.hide', { tool }).catch(console.error)
    }
  }, [tool, title, ready])
  const choose = (id: string | null) => void desktop.call('webview.choose', { tool, id }).catch(console.error)
  const reload = () => void desktop.call('webview.reload', { tool }).catch(console.error)
  return (
    <div className="pn col grow" style={{ minHeight: 0 }}>
      <div className="fx g8" style={{ height: 44, padding: '0 12px', flex: 'none' }}>
        <h2 className="h2">{title}</h2>
        <span className="s12 t2 el grow">{url.replace(/^https?:\/\//, '')}</span>
        <Button size="small" onClick={reload}>Reload</Button>
        <Button size="small" onClick={() => void desktop.call('shell.openExternal', { url }).catch(console.error)}>Open in the browser</Button>
      </div>
      <div ref={place} className="grow rel" style={{ minHeight: 0 }}>
        {state.state === 'loading' && <EmptyState icon="link" title={`Loading ${title}`}>{new URL(url).host}</EmptyState>}
        {state.state === 'failed' && (
          <EmptyState icon="warn" title={state.error ?? 'The page did not load.'} actions={<Button onClick={reload}>Retry</Button>}>
            {unreachable ?? 'Check that this computer is on the internet.'}
          </EmptyState>
        )}
      </div>
      {devices && (
        <Dialog title={`${title} asks for a device`} width={420} onClose={() => choose(null)}>
          {devices.devices.length === 0 && <p role="status">None is plugged in. It appears here as you plug it in.</p>}
          {devices.devices.map((d) => <Button key={d.id} onClick={() => choose(d.id)}>{d.name}</Button>)}
        </Dialog>
      )}
    </div>
  )
}
const am32First = { tag: 'AM32 Configurator', text: 'Disconnect Titan Planner from the vehicle before using the AM32 configurator.' }
export const Am32 = () => <WebToolPage tool="am32" title="AM32" first={am32First} />
export const TitanLrs = () => <WebToolPage tool="titanlrs" title="TitanLRS" />
export const Backpack = () => (
  <WebToolPage tool="backpack" title="Backpack" unreachable="This page is only useful when connected to MAVLink telemetry through an ExpressLRS or TitanLRS radio's backpack WiFi." />
)
export const EdgeTx = () => <WebToolPage tool="edgetx" title="EdgeTX Buddy" />
