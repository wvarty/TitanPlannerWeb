/** TP ConfigESCCalibration.cs. */
import { useState } from 'react'
import { Button, Card, confirm } from '../../../components/index.ts'
import { ParamNumber, ParamSelect, writeParam } from '../../../params/index.ts'
import { useParams, useSelectedKey } from '../../../stores/index.ts'
import { About, Said, Setting, SetupPage, useArmed } from './parts.tsx'

export default function Esc() {
  const vehicle = useSelectedKey(), params = useParams(), armed = useArmed(), [set, setSet] = useState(false)
  const row = (title: string, what: string, hint: string, max: number, step: number) => {
    // a quadplane's are the same, under names of its own
    const names = [`MOT_${what}`, `Q_M_${what}`]
    return names.some((n) => params.has(n)) && <Setting name={title} hint={hint}><ParamNumber name={names} label={title} min={0} max={max} step={step} decimals={step < 1 ? 2 : 0} width={110} {...(step >= 1 && { unit: 'µs' })} /></Setting>
  }
  const motors = params.has('MOT_PWM_MIN') || params.has('Q_M_PWM_MIN') || params.has('MOT_SPIN_ARM') || params.has('Q_M_SPIN_ARM')
  const start = async () => {
    if (!(await confirm({ title: 'ESC Calibration', text: 'Are the propellers off?\n\nThe next time the flight controller starts it sends full throttle to the ESCs.', action: 'Calibrate ESCs', danger: true }))) return
    setSet(await writeParam('ESC_CALIBRATION', 3, vehicle === undefined ? {} : { vehicle }))
  }
  return (
    <SetupPage title="ESC Calibration" warning="Remove the propellers">
      {!motors ? <About>This vehicle has no multirotor motors. Its throttle output&apos;s range is set on Servo Output.</About> : <div className="cards">
        <Card title="Motors">
          <Setting name="ESC Type"><ParamSelect name={['MOT_PWM_TYPE', 'Q_M_PWM_TYPE']} label="ESC Type" /></Setting>
          {row('Output PWM Min', 'PWM_MIN', "The bottom of your ESCs' range, not 0", 1500, 1)}{row('Output PWM Max', 'PWM_MAX', "The top of your ESCs' range, not 0", 2200, 1)}
          {row('Spin when Armed', 'SPIN_ARM', 'How fast the motors turn while armed with the throttle at zero, from 0 to 1', 1, 0.01)}{row('Spin minimum', 'SPIN_MIN', 'A little more than when armed, from 0 to 1', 1, 0.01)}
          {row('Spin maximum', 'SPIN_MAX', 'Most ESCs take no more at the very top of their range, from 0 to 1', 1, 0.01)}
        </Card>
        {params.has('ESC_CALIBRATION') && <Card title="Calibrate ESCs">
          <ol className="about" style={{ paddingLeft: 18 }}>
            <li>Take the props off first. After pressing this, disconnect USB and the battery, then plug the battery in.</li>
            <li>When the LEDs flash, press the safety switch, if there is one. The ESCs beep as they are calibrated.</li>
            <li>Then restart the flight controller as usual.</li>
          </ol>
          <Button variant="danger" disabled={armed || set} tip={armed ? 'Disarm the vehicle first' : undefined} onClick={() => void start()}>Calibrate ESCs</Button>
          {set && <Said tone="caution">The ESCs are calibrated at the next start. Disconnect USB and the battery now.</Said>}
        </Card>}
        {!params.has('ESC_CALIBRATION') && <Card title="Calibrate ESCs"><About>This firmware has no ESC_CALIBRATION: it is ArduCopter&apos;s, from 3.3 on. Calibrate the ESCs by their own guide.</About></Card>}
      </div>}
    </SetupPage>
  )
}
