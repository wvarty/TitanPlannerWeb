import './status.css'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { Button, Icon } from '../components/index.ts'
import { link, readMessages, useField, useLinks, useSelectedVehicle } from '../stores/index.ts'
import { NoVehicle } from './NoVehicle.tsx'
import { prearmFailures, prearmSince } from './thresholds.ts'
import { closeWindow, showWindow } from './WindowHost.tsx'

export const showPrearm = (): void => showWindow('prearm')

/** Why the vehicle won't arm. TP PrearmStatus.cs. */
export default function PrearmChecks() {
  const v = useSelectedVehicle()
  return v ? <Checks key={v.key} vehicle={v.key} linkId={v.linkId} /> : <NoVehicle />
}
function Checks({ vehicle, linkId }: { vehicle: string; linkId: string }) {
  const armed = useField('armed', false, vehicle)
  const ready = useField('prearmstatus', false, vehicle)
  const canAsk = useLinks((s) => s.links[linkId]?.state === 'open' && !s.links[linkId]?.readOnly)
  const [failures, setFailures] = useState<string[]>([])
  const [answer, setAnswer] = useState<string>()
  const [busy, setBusy] = useState(false)
  const asked = useRef(0)
  const wasArmed = useRef(armed)

  useEffect(() => {
    // there is nothing left to check once it is armed
    if (armed && !wasArmed.current) closeWindow('prearm')
    wasArmed.current = armed
  }, [armed])
  const run = async () => {
    setBusy(true)
    setAnswer(undefined)
    asked.current = Date.now()
    try {
      const r = await link.call('vehicle.command', { vehicle, command: MAV_CMD.RUN_PREARM_CHECKS, params: [0, 0, 0, 0, 0, 0, 0], requireAck: true })
      if (r.outcome === 'rejected') setAnswer(`The vehicle refused to run its checks: ${r.text}`)
      else if (r.outcome === 'timeout') setAnswer('The vehicle did not answer')
    } catch (e) {
      setAnswer(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const look = useEffectEvent(() => {
    const next = prearmFailures(readMessages(vehicle), prearmSince(asked.current, Date.now()))
    setFailures((old) => (old.join('\n') === next.join('\n') ? old : next))
  })
  useEffect(() => {
    look()
    const looking = setInterval(() => look(), 200)
    return () => clearInterval(looking)
  }, [])

  const state = armed ? 'Armed' : ready ? 'Ready to Arm' : undefined
  return (
    <div className="col g8 status-page" role="status" style={{ minHeight: 96 }}>
      {state ? <div className="fx g8 gn b s15"><Icon name="check" />{state}</div> : (
        <>
          {failures.map((f) => <div key={f} className="fx g8 sel-text" style={{ alignItems: 'flex-start' }}><Icon name="warn" className="yl" style={{ flex: 'none', marginTop: 1 }} /><span>{f}</span></div>)}
          {failures.length === 0 && <><span className="b">Prearm checks failing</span><span className="t2">Waiting for error messages...</span></>}
          {answer && <span className="rd s12">{answer}</span>}
          <span className="fx"><Button size="small" busy={busy} disabled={!canAsk} tip="Have the vehicle run its checks now" onClick={() => void run()}>Run Checks</Button></span>
        </>
      )}
    </div>
  )
}
