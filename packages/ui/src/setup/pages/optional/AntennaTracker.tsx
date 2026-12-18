/** TP ConfigAntennaTracker.cs and its Layout: the settings of a vehicle that is a tracker. */
import { useState } from 'react'
import { Button, Card, showError, showMessage, Slider } from '../../../components/index.ts'
import { link, useField, useParams, useSelectedKey } from '../../../stores/index.ts'
import { ParamRow, refusal, SetupPage } from '../mandatory/parts.tsx'
import { Choose, Reading, Readings, Reversed } from './parts.tsx'
import { nameOf, whole } from './slots.ts'

const PAGE = 'Antenna tracker'
/** ArduPilot SRV_Channel.h: k_tracker_yaw, k_tracker_pitch */
const YAW = 71, PITCH = 72

/** Where the slider's 0 to 100 % would put the servo: TP TestPulse. */
export const testPulse = (percent: number, least: number, most: number, reversed: boolean): number => Math.round(least + ((reversed ? 100 - percent : percent) / 100) * (most - least))

function Servo({ title, fn, usual, type, children }: { title: string; fn: number; usual: 1 | 2; type: string; children: React.ReactNode }) {
  const params = useParams(), key = useSelectedKey()
  const output = Array.from({ length: 32 }, (_, i) => i + 1).find((n) => whole(params, `SERVO${n}_FUNCTION`) === fn) ?? usual
  const of = (s: string) => [`SERVO${output}_${s}`, `RC${usual}_${s}`]
  const reversed = nameOf(params, `SERVO${output}_REVERSED`, `RC${usual}_REV`)
  const now = useField(`ch${output}out`, 0)
  const [at, setAt] = useState(50), [busy, setBusy] = useState(false)
  const pulse = testPulse(at, whole(params, nameOf(params, ...of('MIN'))) || 1000, whole(params, nameOf(params, ...of('MAX'))) || 2000, whole(params, reversed) === (reversed?.endsWith('_REV') ? -1 : 1))
  const test = async () => {
    if (!key) return
    setBusy(true)
    try {
      // the tracker counts its servos in this: 1 is yaw, 2 is pitch, whatever their outputs (AntennaTracker/servos.cpp servo_test_set_servo)
      const why = refusal(await link.call('vehicle.command', { vehicle: key, command: 183, params: [usual, pulse, 0, 0, 0, 0, 0], requireAck: true }))
      if (why) await showMessage(title, why)
    } catch (e) {
      await showError(title, e)
    }
    setBusy(false)
  }
  return (
    <Card title={title}>
      <Readings><Reading name={`Output ${output} now`} unit="µs">{now || '–'}</Reading></Readings>
      <Choose title="Type" of={type} />
      {([['Min', 'MIN'], ['Max', 'MAX'], ['Neutral', 'TRIM']] as const).map(([name, s]) => <ParamRow key={s} title={name} of={of(s)} unit="µs" min={900} max={2200} step={1} />)}
      <Reversed title="Reverse" name={reversed} />
      {children}
      <div className="st"><span className="nm">Move it to {pulse} µs</span><span className="ctl"><Button busy={busy} disabled={!key} onClick={() => void test()}>Test</Button></span></div>
      <Slider label={`${title}: test position`} value={at} min={0} max={100} step={1} onChange={setAt} />
    </Card>
  )
}
const Gains = ({ title, axis }: { title: string; axis: 'YAW' | 'PITCH' }) => (
  <Card title={title}>
    {(['P', 'I', 'D'] as const).map((g) => <ParamRow key={g} title={g} of={`${axis}2SRV_${g}`} min={0} max={100} step={0.1} decimals={3} />)}
    <ParamRow title="I max" of={`${axis}2SRV_IMAX`} min={0} max={4500} step={10} decimals={0} />
    <ParamRow title="Time for the full range" of={`${axis}_SLEW_TIME`} unit="s" min={0} max={100} step={0.1} decimals={1} />
  </Card>
)

export default function AntennaTracker() {
  return (
    <SetupPage title={PAGE} warning="The antenna turns when a servo is tested.">
      <div className="opt-page col g12"><div className="cards">
        <Servo title="Yaw servo" fn={YAW} usual={1} type="SERVO_YAW_TYPE"><ParamRow title="Range of movement" of="YAW_RANGE" unit="°" min={0} max={360} step={1} /></Servo>
        <Servo title="Pitch servo" fn={PITCH} usual={2} type="SERVO_PITCH_TYPE">
          <ParamRow title="Lowest angle" of="PITCH_MIN" unit="°" min={-90} max={90} step={1} />
          <ParamRow title="Highest angle" of="PITCH_MAX" unit="°" min={-90} max={90} step={1} />
        </Servo>
        <Gains title="Yaw gains" axis="YAW" />
        <Gains title="Pitch gains" axis="PITCH" />
        <Card title="Tracker"><Choose title="Board orientation" of="AHRS_ORIENTATION" /><Choose title="Altitude source" of="ALT_SOURCE" /></Card>
      </div></div>
    </SetupPage>
  )
}
