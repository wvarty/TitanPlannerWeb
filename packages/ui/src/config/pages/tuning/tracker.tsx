import { useState } from 'react'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { shownRow } from '@tgcs/core/tuning/changes.ts'
import { testPulse, trackerOutput, trackerPage } from '@tgcs/core/tuning/pages.ts'
import { Button, KeyValue, showMessage, Slider } from '../../../components/index.ts'
import { link, useField, useParams, useSelectedKey, useSelectedVehicle } from '../../../stores/index.ts'
import { TuningView } from './TuningView.tsx'
import type { Waiting } from './use-changes.ts'

function ServoTest({ servo, waiting: w }: { servo: 'yaw' | 'pitch'; waiting: Waiting }) {
  const vehicle = useSelectedKey()
  const [at, setAt] = useState(0.5)
  const [busy, setBusy] = useState(false)
  const output = trackerOutput(servo, w.value), now = useField(`ch${output}out`)
  const rows = trackerPage(w.value).cards[servo === 'yaw' ? 0 : 1]!.rows
  const of = (label: string) => shownRow(rows.find((r) => r.label === label)!, w.params)
  const least = of('Minimum'), most = of('Maximum'), reverse = of('Reverse')
  const value = (r: typeof least) => (r ? w.value(r.param.name) : undefined)
  const pulse = testPulse(at, value(least) ?? 1000, value(most) ?? 2000, reverse !== undefined && value(reverse) === reverse.row.tick![reverse.at]![0])
  return (
    <div className="col g6" style={{ marginTop: 4 }}>
      <KeyValue name="Output now">{now === undefined ? '' : `${Math.round(now)} \u00b5s`}</KeyValue>
      <div className="fx g8">
        <Slider label={`Where to move the ${servo} servo`} value={at} min={0} max={1} step={0.005} onChange={setAt} />
        <Button busy={busy} onClick={() => void (async () => {
          setBusy(true)
          try {
            // a tracker takes 1 for yaw and 2 for pitch, whatever outputs they are on, and goes into its servo test mode
            const r = await link.call('vehicle.command', { vehicle: vehicle!, command: MAV_CMD.DO_SET_SERVO, params: [servo === 'yaw' ? 1 : 2, pulse], requireAck: true })
            if (r.outcome !== 'accepted') void showMessage('Error', r.outcome === 'timeout' ? 'The vehicle did not answer.' : `The Command failed to execute (${r.text})`)
          } catch (e) {
            void showMessage('Error', e instanceof Error ? e.message : String(e))
          }
          setBusy(false)
        })()}>Test</Button>
      </div>
      <span className="s12 t2">Move it to {pulse} {'\u00b5'}s</span>
    </div>
  )
}
/** TP ConfigAntennaTracker.cs. */
export function TrackerTuning() {
  const params = useParams()
  const none = useSelectedVehicle()?.firmware === 'ArduTracker' ? undefined : "These settings are an antenna tracker's."
  return <TuningView title="Extended Tuning" page={trackerPage((n) => params.get(n)?.value)} none={none}
    under={(card, w) => (card === 'Yaw servo' ? <ServoTest servo="yaw" waiting={w} /> : card === 'Pitch servo' ? <ServoTest servo="pitch" waiting={w} /> : null)} />
}
