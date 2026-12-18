/** TP ConfigHWOSD.cs and its Layout. */
import { useState } from 'react'
import { Button, Card } from '../../../components/index.ts'
import { link, useParams, useSelectedKey } from '../../../stores/index.ts'
import { Said, Setting, SetupPage } from '../mandatory/parts.tsx'
import { Missing, NeedsReboot } from './parts.tsx'
import { osdPorts, RATE } from './osd-ports.ts'

const plural = (n: number) => (n === 1 ? 'Set on one port.' : `Set on ${n} ports.`)
export default function Osd() {
  const params = useParams(), key = useSelectedKey()
  const ports = osdPorts(params.values()), slow = ports.filter((p) => p.slow.length > 0)
  const [said, setSaid] = useState<{ text: string; bad?: boolean }>(), [busy, setBusy] = useState(false)
  const raise = async () => {
    const names = slow.flatMap((p) => p.slow)
    if (!key) return
    if (names.length === 0) return setSaid({ text: 'The vehicle sends it already, on every port.' })
    setBusy(true)
    let n = 0
    try {
      for (const name of names) {
        setSaid({ text: `Setting ${++n} of ${names.length}…` })
        const [r] = await link.call('params.write', { vehicle: key, values: [{ name, value: RATE }] })
        if (!r?.ok) throw new Error(r?.error ?? `The vehicle didn't take ${name}.`)
      }
      setSaid({ text: plural(slow.length) })
    } catch (e) {
      setSaid({ bad: true, text: `Failed to set OSD rates. ${e instanceof Error ? e.message : String(e)}` })
    }
    setBusy(false)
  }
  if (ports.length === 0) return <SetupPage title="OSD"><Missing>This vehicle has no telemetry rates to set.</Missing></SetupPage>
  return (
    <SetupPage title="OSD">
      <div className="opt-page col g12">
        <div className="cards">
          <Card title="Telemetry for an OSD">
            <p className="about">A board that draws the flight's data over the video only listens: the flight controller has to send it by itself, {RATE} times a second or more.</p>
            {ports.map((p) => <Setting key={p.port} name={p.port}><span className={p.slow.length ? 'yl' : 'gn'}>{p.slow.length === 0 ? 'Fast enough for an OSD' : `${p.slow.length} of its streams are slower than an OSD needs`}</span></Setting>)}
            <div className="fx g10 wrap">
              <Button variant="primary" busy={busy} disabled={!key} tip="Raises the streams that are slower, on every port. None is made slower." onClick={() => void raise()}>Enable Telemetry</Button>
              {said && <Said tone={said.bad ? 'bad' : 'good'}>{said.text}</Said>}
            </div>
          </Card>
        </div>
        <NeedsReboot names={(n) => ports.some((p) => n.startsWith(`${p.port}_`))}>The flight controller only sets up its telemetry as it starts.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
