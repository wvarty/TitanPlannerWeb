/** TP ConfigHWParachute.cs and its Layout. */
import { Card } from '../../../components/index.ts'
import { useParams } from '../../../stores/index.ts'
import { ParamRow, SetupPage, useFirmware } from '../mandatory/parts.tsx'
import { Choose, hiddenText, Missing, NeedsReboot, SlotPick, useHidden } from './parts.tsx'
import { outputsOf, relaysOf, which, whole } from './slots.ts'

const SERVO = 10, SERVO_FUNCTION = 27, RELAY_FUNCTION = 3
const EVERY = ['TYPE', 'SERVO_ON', 'SERVO_OFF', 'ALT_MIN', 'DELAY_MS', 'CRT_SINK', 'OPTIONS'].map((n) => `CHUTE_${n}`)
const KINDS = [...['First Relay', 'Second Relay', 'Third Relay', 'Fourth Relay'].map((label, value) => ({ value, label })), { value: SERVO, label: 'Servo' }]
const PAGE = 'Parachute'

export default function Parachute() {
  const params = useParams(), copter = useFirmware() === 'ArduCopter2'
  const on = whole(params, 'CHUTE_ENABLED') > 0, hidden = useHidden(on, EVERY)
  const outputs = outputsOf(params.keys()), relays = relaysOf(params.keys()), servo = whole(params, 'CHUTE_TYPE') === SERVO
  if (!params.has('CHUTE_ENABLED')) return <SetupPage title={PAGE}><Missing>This vehicle's firmware can't release a parachute.</Missing></SetupPage>
  const relay = which(params, relays, RELAY_FUNCTION), known = on && params.has('CHUTE_TYPE')
  return (
    <SetupPage title={PAGE}>
      <div className="opt-page col g12">
        <div className="cards">
          <Card title="Release">
            <ParamRow title="Enable" of="CHUTE_ENABLED" tick />
            {hidden && <p className="about">{hiddenText(hidden)}</p>}
            {on && <Choose title="Let go by" of="CHUTE_TYPE" {...(relays.names.length === 0 && { words: KINDS })} />}
            {known && servo && <>
              <SlotPick title="Servo output" label="Servo output" page={PAGE} slots={outputs} what={SERVO_FUNCTION} what2="the parachute" />
              <ParamRow title="Pulse while closed" of="CHUTE_SERVO_OFF" unit="µs" min={1000} max={2000} step={10} />
              <ParamRow title="Pulse to let go" of="CHUTE_SERVO_ON" unit="µs" min={1000} max={2000} step={10} />
            </>}
            {known && !servo && relays.names.length > 0 && <>
              <SlotPick title="Relay" label="Relay" page={PAGE} slots={relays} what={RELAY_FUNCTION} what2="the parachute" free={(now) => now === 1} />
              {relay && <Choose title="Relay's pin" of={relay.replace('FUNCTION', 'PIN')} />}
            </>}
          </Card>
          {on && (
            <Card title="When it is released">
              <p className="about">By a switch on the radio (Parachute Release, on Flight Modes), by Parachute Release on the Actions tab, or by the vehicle itself when it {copter ? 'has lost control.' : 'falls too fast.'}</p>
              <ParamRow title="Not below" of="CHUTE_ALT_MIN" unit="m" min={0} max={32000} step={1} />
              <ParamRow title="When it falls faster than" of="CHUTE_CRT_SINK" unit="m/s" min={0} max={15} step={1} />
              <ParamRow title="Wait after the motors stop" of="CHUTE_DELAY_MS" unit="ms" min={0} max={5000} step={100} />
              <ParamRow title="Options" of="CHUTE_OPTIONS" />
            </Card>
          )}
        </div>
        <NeedsReboot names={(n) => n.startsWith('CHUTE_') || n === relay}>The flight controller only takes these as it starts.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
