/** TP ConfigHWAirspeed.cs and its Layout. */
import { useState } from 'react'
import { Button, Card, confirm, Select, showError, showMessage } from '../../../components/index.ts'
import { link, useField, useParams, useSelectedKey, useUnits } from '../../../stores/index.ts'
import { ParamRow, refusal, Said, Setting, SetupPage, useArmed } from '../mandatory/parts.tsx'
import { Choose, has, hiddenText, Missing, NeedsReboot, Reading, Readings, useHidden, useSensorState, useWhole, worded } from './parts.tsx'

const MS4525 = 1, ANALOG = 2
/** not on an I2C bus: none, analog, DroneCAN, MSP, NMEA, external AHRS, SITL */
const NOT_I2C = new Set([ANALOG, 8, 13, 14, 16, 20, 100])
const OLD_PINS = [...Array.from({ length: 10 }, (_, value) => ({ value, label: `APM 2 analog pin ${value}` })), { value: 64, label: 'APM 1 AS Port' }, { value: 11, label: 'PX4 Analog AS Port' }, { value: 15, label: 'Pixhawk Analog AS Port' }, { value: 65, label: 'PX4/Pixhawk EagleTree or MEAS I2C AS Sensor' }]
const EVERY = ['BUS', 'PIN', 'PSI_RANGE', 'TUBE_ORDR', 'TUBE_ORDER', 'USE', 'SKIP_CAL', 'RATIO', 'AUTOCAL', 'OFFSET']

function Live() {
  const { speed } = useUnits(), v = useField('airspeed', 0), state = useSensorState('differential_pressure')
  return <Readings><Reading name="Airspeed" unit={speed.name}>{(v * speed.multiplier).toFixed(1)}</Reading><Reading name="State">{state}</Reading></Readings>
}
/** Has the vehicle take what its sensors read now as still air: MAV_CMD_PREFLIGHT_CALIBRATION with ground pressure, as the Actions tab's Preflight Calibration. */
function Zero() {
  const key = useSelectedKey(), armed = useArmed()
  const [state, setState] = useState<'' | 'busy' | 'done'>('')
  const zero = async () => {
    if (!key || !(await confirm({ title: 'Set the airspeed to zero', text: 'Cover the tube so that no wind gets in, and keep the vehicle still. Its barometer is set anew as well.', action: 'Set to Zero' }))) return
    setState('busy')
    try {
      const why = refusal(await link.call('vehicle.command', { vehicle: key, command: 241, params: [0, 0, 1, 0, 0, 0, 0], requireAck: true }))
      setState(why ? '' : 'done')
      if (why) await showMessage('Airspeed', why)
    } catch (e) {
      setState('')
      await showError('Airspeed', e)
    }
  }
  return <Setting name={state === 'done' ? <Said tone="good">The vehicle took it. It needs a moment to settle.</Said> : 'Set it to zero now'}><Button disabled={armed || !key} busy={state === 'busy'} tip={armed ? 'Disarm the vehicle first' : undefined} onClick={() => void zero()}>Set to Zero</Button></Setting>
}

export default function Airspeed() {
  const params = useParams()
  const [chosen, setChosen] = useState('ARSPD_')
  const two = has(params, 'ARSPD2_TYPE'), prefix = two ? chosen : 'ARSPD_', of = (...n: string[]) => n.map((x) => prefix + x)
  const types = params.has(`${prefix}TYPE`), type = useWhole(`${prefix}TYPE`)
  const enable = useWhole('ARSPD_ENABLE'), enabled = !params.has('ARSPD_ENABLE') || enable > 0, on = enabled && (!types || type > 0)
  const hidden = useHidden(on, of(...EVERY)), hiddenTypes = useHidden(enabled && params.has('ARSPD_ENABLE'), ['ARSPD_TYPE', 'ARSPD_USE'])
  if (!has(params, 'ARSPD_TYPE', 'ARSPD_ENABLE', 'ARSPD_USE')) return <SetupPage title="Airspeed"><Missing>This vehicle's firmware has no airspeed sensor.</Missing></SetupPage>
  return (
    <SetupPage title="Airspeed" actions={two && <><span className="grow" /><Select label="Airspeed sensor" width={170} value={prefix} onChange={setChosen} options={[{ value: 'ARSPD_', label: 'Airspeed sensor 1' }, { value: 'ARSPD2_', label: 'Airspeed sensor 2' }]} /></>}>
      <div className="opt-page col g12" key={prefix}>
        <div className="cards">
          <Card title="Sensor">
            {on && prefix === 'ARSPD_' && <Live />}
            <ParamRow title="Enable" of="ARSPD_ENABLE" tick />
            {enabled && <Choose title="Type" of={of('TYPE')} />}
            {(hidden ?? hiddenTypes) && <p className="about">{hiddenText(hidden ?? hiddenTypes)}</p>}
            {on && types && !NOT_I2C.has(type) && <Choose title="I2C bus" of={of('BUS')} />}
            {on && (!types || type === ANALOG) && <Choose title="Pin" of={of('PIN')} {...(!types && { words: OLD_PINS })} width={280} />}
            {on && type === MS4525 && <ParamRow title="Pressure range" of={of('PSI_RANGE')} unit="psi" step={0.1} decimals={2} />}
            {on && <Choose title="Tubes" of={of('TUBE_ORDR', 'TUBE_ORDER')} words={worded('As usual', 'The other way round', 'Find out by itself')} />}
            {on && prefix === 'ARSPD_' && <Zero />}
          </Card>
          {on && (
            <Card title="How it is used">
              <Choose title="Use airspeed" of={of('USE')} words={worded('No, only show and log it', 'Yes', 'Only with no throttle')} />
              <Choose title="Set it to zero" of={of('SKIP_CAL')} words={worded('At every start', 'Not at a start', 'By hand after every start')} />
              <ParamRow title="Ratio" of={of('RATIO')} step={0.05} decimals={3} />
              <ParamRow title="Work the ratio out in flight" of={of('AUTOCAL')} tick />
            </Card>
          )}
        </div>
        <NeedsReboot names={(n) => n.startsWith('ARSPD')} always={['ARSPD_TYPE', 'ARSPD2_TYPE', 'ARSPD_ENABLE']}>The flight controller only looks for the sensor as it starts.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
