import { useEffect, useState } from 'react'
import type { WebState } from '@tgcs/core/api/outputs.ts'
import { Button, Card, Checkbox, NumberField, showError, toast } from '../../components/index.ts'
import { desktop, link, useSetting } from '../../stores/index.ts'
import { Bar, Row } from './parts.tsx'
import { WEB_PORT } from './web-config.ts'

/** TP Utilities/httpserver.cs, which has no window and is always on; here it is off until it is wanted. */
export default function WebServer() {
  const [on, setOn] = useSetting('WebServer_on', false)
  const [port, setPort] = useSetting('WebServer_port', WEB_PORT)
  const [lan, setLan] = useSetting('WebServer_lan', false)
  const [state, setState] = useState<WebState>()
  useEffect(() => {
    void link.call('web.state', {}).then(setState, () => {})
    return link.on('web', setState)
  }, [])
  const open = (path: string) => void desktop.call('shell.openExternal', { url: `${state?.address ?? ''}${path}` }).catch((e: unknown) => showError('Web Server', e))
  return (
    <div className="col g8">
      <Card title="Server">
        <Row name="Port"><NumberField onCard aria-label="Port" width={120} value={port} min={1} max={65535} decimals={0} onChange={setPort} /></Row>
        <Checkbox checked={lan} onChange={setLan}>Let other computers look</Checkbox>
        <p className="s12 t3">Other computers see where the vehicle is and what it sends, but never control it. Programs on this computer can, through the addresses that send.</p>
      </Card>
      <Card title="What is there">
        <div className="fx g8 wrap">
          <Button disabled={!state?.running} onClick={() => open('/')}>All pages</Button>
          <Button disabled={!state?.running} onClick={() => open('/hud.html')}>The vehicle, live</Button>
          <Button disabled={!state?.running} onClick={() => open('/network.kml')}>Google Earth</Button>
          <Button disabled={!state?.running} onClick={() => { void desktop.call('clipboard.write', { text: state!.address }); toast({ title: 'Address copied' }) }}>Copy the address</Button>
        </div>
      </Card>
      <Bar status={state ? `${state.status}${state.running && state.clients ? `, ${state.clients} connected` : ''}` : '…'} tone={state?.tone ?? 'off'}><Button variant={on ? 'default' : 'primary'} onClick={() => setOn(!on)}>{on ? 'Stop' : 'Start'}</Button></Bar>
    </div>
  )
}
