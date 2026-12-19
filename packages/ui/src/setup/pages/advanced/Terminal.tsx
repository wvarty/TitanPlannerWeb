/** SETUP, Terminal: the vehicle's shell (NSH) over its link, or what is on a port. TP ConfigTerminal.cs. */
import { Suspense, useEffect, useRef, useState } from 'react'
import { lazy } from '../../../components/lazy.ts'
import { Button, confirm, Segmented, showError } from '../../../components/index.ts'
import { link } from '../../../stores/index.ts'
import { SetupPage } from '../mandatory/parts.tsx'
import { usePortWay } from '../sik/port.tsx'
import { addText, Screen } from './Screen.tsx'

const Ssh = lazy(() => import('../../../windows/outputs/Ssh.tsx'))
type Over = 'port' | 'ssh'
export default function Terminal() {
  const [over, setOver] = useState<Over>('port')
  return (
    <SetupPage title="Terminal" actions={<Segmented<Over> label="Over" value={over} options={[{ value: 'port', label: 'Vehicle or port' }, { value: 'ssh', label: 'SSH' }]} onChange={setOver} />}>
      {over === 'ssh' ? <Suspense><Ssh /></Suspense> : <PortTerminal />}
    </SetupPage>
  )
}
function PortTerminal() {
  const { way, picker } = usePortWay('terminal', "The vehicle's shell (NSH), over this connection")
  const [text, setText] = useState(''), [on, setOn] = useState(false)
  const stop = useRef<AbortController>(undefined)
  useEffect(() => () => stop.current?.abort(), [])
  const say = (t: string) => setText((s) => addText(s, t))
  const connect = () => {
    const own = stop.current = new AbortController()
    setText('')
    setOn(true)
    link.call('terminal.open', { way: way!.kind === 'vehicle' ? { kind: 'shell', vehicle: way!.vehicle } : way! }, { signal: own.signal, onProgress: say })
      .catch((e: unknown) => { if (!own.signal.aborted) void showError('Terminal', e) })
      .finally(() => {
        say('\nClosed\n')
        setOn(false)
      })
  }
  const write = (t: string) => void link.call('terminal.write', { text: t }).catch((e: unknown) => showError('Terminal', e))
  const reboot = async () => {
    if (await confirm({ title: 'Reboot', text: 'Send "reboot" to what is connected here? Never do it in flight.', action: 'Reboot', danger: true })) write('reboot\r')
  }
  return (
    <>
      <div className="fx g8 wrap">{picker(on)}{on ? <Button onClick={() => stop.current?.abort()}>Disconnect</Button> : <Button variant="primary" disabled={!way} onClick={connect}>Connect</Button>}
        <Button disabled={!on} onClick={() => void reboot()}>Reboot</Button><Button onClick={() => setText('')}>Clear</Button></div>
      <p className="t2 s12">PX4 has a shell. ArduPilot has none on its usual ports, and doesn&apos;t answer there.</p>
      <Screen text={text} on={on} label="Terminal" onLine={(l) => write(l === '+++' ? l : `${l}\r`)} />
    </>
  )
}
