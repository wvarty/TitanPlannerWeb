/** TP ConfigMount.cs and its Layout. Opening it writes nothing: TP once gave an output the camera trigger by itself (P-FIX-03). */
import { useState } from 'react'
import { Card, Select, type Option } from '../../../components/index.ts'
import { ParamNumber } from '../../../params/index.ts'
import { useParams } from '../../../stores/index.ts'
import { isPlaneFirmware, isRover, LinkTo, ParamRow, Setting, SetupPage, useFirmware } from '../mandatory/parts.tsx'
import { Choose, hiddenText, Missing, NeedsReboot, Reversed, SlotPick, useHidden, worded } from './parts.tsx'
import { channelsOf, nameOf, numberOf, ofOutput, outputsOf, relaysOf, which, whole } from './slots.ts'

/** MNTn_TYPE: turned by the autopilot's own servo outputs */
const SERVO = 1, BRUSHLESS = 7
const CAMERA_OUTPUT = 10, CAMERA_RELAY = 4, CAMERA_OPTION = 9
/**
 * An axis' output function and radio option for gimbals 1 and 2. ArduPilot SRV_Channel.h (k_mount_pan 6 to k_mount2_roll 14)
 * and RC_Channel.h (MOUNT1_ROLL 212 to MOUNT2_YAW 217).
 */
const AXES = [
  { title: 'Looks down and up', set: 'PITCH', older: 'TIL', input: 'TILT', outputs: [7, 13], options: [213, 216], least: 'Down to', most: 'Up to', end: 90, steady: 'Stabilize tilt' },
  { title: 'Leans to keep the horizon level', set: 'ROLL', older: 'ROL', input: 'ROLL', outputs: [8, 14], options: [212, 215], least: 'Left to', most: 'Right to', end: 180, steady: 'Stabilize roll' },
  { title: 'Looks left and right', set: 'YAW', older: 'PAN', input: 'PAN', outputs: [6, 12], options: [214, 217], least: 'Left to', most: 'Right to', end: 180, steady: undefined },
] as const
const OLD_CHANNELS: Option<number>[] = [{ value: 0, label: 'None' }, ...Array.from({ length: 12 }, (_, i) => ({ value: i + 5, label: `Channel ${i + 5}` }))]
const gimbalSettings = (n: number) => ['DEFLT_MODE', 'RC_RATE', 'PITCH_MIN', 'PITCH_MAX', 'ROLL_MIN', 'ROLL_MAX', 'YAW_MIN', 'YAW_MAX', 'NEUTRAL_X', 'NEUTRAL_Y', 'NEUTRAL_Z', 'RETRACT_X', 'RETRACT_Y', 'RETRACT_Z'].map((s) => `MNT${n}_${s}`)
const CAMERA = ['CAM1_DURATION', 'CAM1_SERVO_ON', 'CAM1_SERVO_OFF', 'CAM1_RELAY_ON']
const PAGE = 'Camera Gimbal'

const Pulse = ({ name, label }: { name: string | undefined; label: string }) => name ? <ParamNumber name={name} label={`${label} (${name})`} unit="µs" min={800} max={2200} step={10} width={96} /> : null

export default function Gimbal() {
  const params = useParams(), firmware = useFirmware()
  const [chosen, setChosen] = useState(1)
  const two = params.has('MNT1_TYPE') && params.has('MNT2_TYPE'), n = two ? chosen : 1, i = n - 1
  const outputs = outputsOf(params.keys()), channels = channelsOf(params.keys()), relays = relaysOf(params.keys())
  const typeName = nameOf(params, `MNT${n}_TYPE`, ...(n === 1 ? ['MNT_TYPE'] : []))
  const exists = typeName !== undefined || params.has('MNT_ANGMIN_TIL'), type = whole(params, typeName)
  const on = exists && (typeName === undefined || type !== 0), byServo = on && (typeName === undefined || type === SERVO || type === BRUSHLESS)
  const newer = params.has('CAM1_TYPE'), older = params.has('CAM_TRIGG_TYPE')
  const shutter = newer ? whole(params, 'CAM1_TYPE') : older ? whole(params, 'CAM_TRIGG_TYPE') + 1 : 0
  const shutterServo = shutter === 1 && which(params, outputs, CAMERA_OUTPUT) !== undefined
  const hidden = useHidden(params.has('MNT1_TYPE') && on, gimbalSettings(n)), hiddenCamera = useHidden(newer && shutter !== 0, CAMERA)
  if (!exists && !newer && !older) return <SetupPage title={PAGE}><Missing>This vehicle's firmware has no camera gimbal.</Missing></SetupPage>
  const modeChannel = whole(params, nameOf(params, 'FLTMODE_CH', 'MODE_CH'))
  /** the sticks are not for this, and the mode switch has no option to show it by */
  const channel = { page: PAGE, slots: channels, hide: (c: string) => numberOf(c) <= 4, useOf: (c: string) => (numberOf(c) === modeChannel ? 'Flight mode' : undefined) }
  const old = (name: string, scale: number) => ({ scale: params.has(name) ? 1 : scale })
  const folder = isPlaneFirmware(firmware) ? 'plane' : isRover(firmware) ? 'rover' : 'copter'
  const angles = (title: string, set: string) => (
    <Setting name={title}>
      {([['Tilt', 'Y'], ['Roll', 'X'], ['Pan', 'Z']] as const).map(([axis, letter]) => {
        const name = nameOf(params, `MNT${n}_${set}_${letter}`, `MNT_${set}_${letter}`)
        return name && <ParamNumber key={axis} name={name} label={`${title}, ${axis} (${name})`} unit="°" min={-180} max={180} step={5} decimals={1} width={78} />
      })}
    </Setting>
  )
  return (
    <SetupPage title={PAGE} actions={<>
      <span className="grow" />
      {two && <Select label="Gimbal" width={130} value={n} onChange={setChosen} options={[{ value: 1, label: 'Gimbal 1' }, { value: 2, label: 'Gimbal 2' }]} />}
      <LinkTo href={`https://ardupilot.org/${folder}/docs/common-cameras-and-gimbals.html`}>Wiki</LinkTo>
    </>}>
      <div className="opt-page col g12" key={n}>
        <div className="cards">
          {exists && (
            <Card title="Gimbal">
              <Choose title="Type" of={typeName ?? []} />
              {hidden && <p className="about">{hiddenText(hidden)}</p>}
              {on && <Choose title="Mode at startup" of={[`MNT${n}_DEFLT_MODE`, 'MNT_DEFLT_MODE', 'MNT_MODE']} />}
              {on && <ParamRow title="Full stick turns it at" of={`MNT${n}_RC_RATE`} unit="°/s" min={0} max={90} step={5} decimals={0} />}
            </Card>
          )}
          {on && AXES.map((a) => {
            const turns = !byServo || which(params, outputs, a.outputs[i]!) !== undefined
            return (
              <Card key={a.set} title={a.title}>
                {byServo && <SlotPick title="Servo output" label={`${a.title}: servo output`} page={PAGE} slots={outputs} what={a.outputs[i]!} />}
                {turns && ([[a.least, 'MIN'], [a.most, 'MAX']] as const).map(([to, which]) => {
                  const name = nameOf(params, `MNT${n}_${a.set}_${which}`, `MNT_ANG${which}_${a.older}`), pulse = byServo ? ofOutput(params, outputs, a.outputs[i]!, which) : undefined
                  return (name || pulse) && (
                    <Setting key={which} name={to}>
                      {name && <ParamNumber name={name} label={`${to} (${name})`} unit="°" min={-a.end} max={a.end} step={5} decimals={0} width={84} {...old(`MNT${n}_${a.set}_${which}`, 100)} />}
                      <Pulse name={pulse} label={to} />
                    </Setting>
                  )
                })}
                {byServo && <Reversed title="Reverse the servo" name={ofOutput(params, outputs, a.outputs[i]!, 'REVERSED', 'REV')} />}
                {turns && <Choose title="Radio channel" of={`MNT_RC_IN_${a.input}`} words={OLD_CHANNELS} width={200} />}
                {turns && params.has('MNT1_TYPE') && <SlotPick title="Radio channel" label={`${a.title}: radio channel`} what={a.options[i]!} {...channel} />}
                {turns && a.steady && <ParamRow title={a.steady} of={`MNT_STAB_${a.input}`} tick />}
              </Card>
            )
          })}
          {(newer || older) && (
            <Card title="Shutter">
              <p className="about">Takes a picture when a mission, a switch on the radio or this computer asks for one.</p>
              <Choose title="Fired by" of={['CAM1_TYPE', 'CAM_TRIGG_TYPE']} />
              {hiddenCamera && <p className="about">{hiddenText(hiddenCamera)}</p>}
              {shutter === 1 && <SlotPick title="Servo output" label="Shutter: servo output" page={PAGE} slots={outputs} what={CAMERA_OUTPUT} />}
              {shutterServo && <Setting name="Servo limits"><Pulse name={ofOutput(params, outputs, CAMERA_OUTPUT, 'MIN')} label="Servo limits, least" /><Pulse name={ofOutput(params, outputs, CAMERA_OUTPUT, 'MAX')} label="Servo limits, most" /></Setting>}
              {shutter === 2 && <SlotPick title="Relay" label="Shutter: relay" page={PAGE} slots={relays} what={CAMERA_RELAY} />}
              {shutterServo && <Setting name="Pushed"><Pulse name={nameOf(params, 'CAM1_SERVO_ON', 'CAM_SERVO_ON')} label="Pushed" /></Setting>}
              {shutterServo && <Setting name="Not pushed"><Pulse name={nameOf(params, 'CAM1_SERVO_OFF', 'CAM_SERVO_OFF')} label="Not pushed" /></Setting>}
              {shutter === 2 && <Choose title="Pushed" of={['CAM1_RELAY_ON', 'CAM_RELAY_ON']} words={worded('Relay off', 'Relay on')} width={130} />}
              {(shutterServo || shutter === 2) && <ParamRow title="Held for" of={['CAM1_DURATION', 'CAM_DURATION']} unit="s" min={0} max={5} step={0.1} decimals={2} {...old('CAM1_DURATION', 10)} />}
              {shutter !== 0 && <SlotPick title="Radio channel" label="Shutter: radio channel" what={CAMERA_OPTION} {...channel} />}
            </Card>
          )}
          {on && (
            <Card title="Angles">
              {angles('Neutral: down, lean, turn', 'NEUTRAL')}
              <p className="about">Where it points in Neutral mode, such as straight ahead.</p>
              {angles('Retracted: down, lean, turn', 'RETRACT')}
              <p className="about">Where it points in Retracted mode, such as up out of the way to land.</p>
            </Card>
          )}
        </div>
        <NeedsReboot names={(p) => /^(MNT\d?|CAM1?)_/.test(p)} always={[`MNT${n}_TYPE`, 'MNT_TYPE', 'CAM1_TYPE', 'CAM_TRIGG_TYPE']}>The flight controller only looks for the gimbal and the camera as it starts.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
