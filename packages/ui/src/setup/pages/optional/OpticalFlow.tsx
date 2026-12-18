/** TP ConfigHWOptFlow.cs and its Layout. */
import { Card } from '../../../components/index.ts'
import { useField, useParams } from '../../../stores/index.ts'
import { ParamRow, SetupPage } from '../mandatory/parts.tsx'
import { Choose, has, hiddenText, Missing, NeedsReboot, Reading, Readings, useHidden, useSensorState } from './parts.tsx'
import { whole } from './slots.ts'

const PX4FLOW = 1
const EVERY = ['FXSCALER', 'FYSCALER', 'ORIENT_YAW', 'POS_X', 'POS_Y', 'POS_Z', 'ADDR', 'HGT_OVR', 'OPTIONS', 'ALT_MIN'].map((n) => `FLOW_${n}`)

function Live() {
  return (
    <Readings>
      <Reading name="State">{useSensorState('optical_flow')}</Reading>
      <Reading name="Quality, of 255">{useField('opt_qua', 0)}</Reading>
      <Reading name="Movement, X" unit="rad/s">{useField('opt_m_x', 0).toFixed(2)}</Reading>
      <Reading name="Movement, Y" unit="rad/s">{useField('opt_m_y', 0).toFixed(2)}</Reading>
    </Readings>
  )
}
export default function OpticalFlow() {
  const params = useParams(), type = whole(params, 'FLOW_TYPE'), on = type > 0 || whole(params, 'FLOW_ENABLE') > 0
  const hidden = useHidden(on, EVERY)
  if (!has(params, 'FLOW_TYPE', 'FLOW_ENABLE')) return <SetupPage title="Optical Flow"><Missing>This vehicle's firmware has no optical flow.</Missing></SetupPage>
  return (
    <SetupPage title="Optical Flow">
      <div className="opt-page col g12">
        <div className="cards">
          <Card title="Sensor">
            {on && <Live />}
            <ParamRow title="Enable" of="FLOW_ENABLE" tick />
            <Choose title="Type" of="FLOW_TYPE" />
            {hidden && <p className="about">{hiddenText(hidden)}</p>}
            {type === PX4FLOW && <ParamRow title="Address" of="FLOW_ADDR" min={0} max={127} step={1} />}
            {on && <ParamRow title="X scale" of="FLOW_FXSCALER" min={-800} max={800} step={1} />}
            {on && <ParamRow title="Y scale" of="FLOW_FYSCALER" min={-800} max={800} step={1} />}
            {on && <ParamRow title="Leave it out below" of="FLOW_ALT_MIN" unit="m" min={0} max={50} step={0.1} decimals={2} />}
          </Card>
          {on && (
            <Card title="On the vehicle">
              <ParamRow title="Turned to the right by" of="FLOW_ORIENT_YAW" unit="°" scale={100} min={-180} max={180} step={1} decimals={2} hint="Seen from above, from the vehicle's nose." />
              <ParamRow title="Position, ahead" of="FLOW_POS_X" unit="m" step={0.01} decimals={2} />
              <ParamRow title="Position, right" of="FLOW_POS_Y" unit="m" step={0.01} decimals={2} />
              <ParamRow title="Position, down" of="FLOW_POS_Z" unit="m" step={0.01} decimals={2} />
              <ParamRow title="Fixed height" of="FLOW_HGT_OVR" unit="m" min={0} max={2} step={0.01} decimals={2} />
              <ParamRow title="Options" of="FLOW_OPTIONS" />
            </Card>
          )}
        </div>
        <NeedsReboot names={(n) => n.startsWith('FLOW_')} always={['FLOW_TYPE', 'FLOW_ENABLE']}>The flight controller only looks for the sensor as it starts.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
