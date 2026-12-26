/** TP ConfigTradHeli4.cs, with what ConfigTradHeli.cs has for older firmware. */
import { useEffect, useRef } from 'react'
import { isReceived } from '@tgcs/core/setup/channels.ts'
import { Button, Card, showError } from '../../../components/index.ts'
import { ParamCheck, ParamNumber, ParamSelect, useMeta, writeParam } from '../../../params/index.ts'
import { link, useParams, useSelectedKey } from '../../../stores/index.ts'
import { About, ParamRow, PulseBar, Said, Setting, SetupPage, Table, Tr, usePulses, type RowProps } from './parts.tsx'

const positions = ['H_SW_H3_SV1_POS', 'H_SW_H3_SV2_POS', 'H_SW_H3_SV3_POS'], autorotation = ['H_RSC_AROT_IDLE', 'H_RSC_AROT_RAMP', 'H_RSC_AROT_RUNUP']
type Line = [title: string, of: string | string[], more?: Partial<RowProps>]
const swash: Line[] = [['Type', ['H_SW_TYPE', 'H_SWASH_TYPE']], ['Servo 1 is at', [positions[0]!, 'H_SV1_POS'], { indent: true }], ['Servo 2 is at', [positions[1]!, 'H_SV2_POS'], { indent: true }], ['Servo 3 is at', [positions[2]!, 'H_SV3_POS'], { indent: true }],
  ['Collective direction', 'H_SW_COL_DIR'], ['Phase angle', ['H_SW_PHANG', 'H_SW_H3_PHANG', 'H_PHANG']], ['Even out the servos', 'H_SW_LIN_SVO', { tick: true }], ['Flybar', 'H_FLYBAR_MODE'], ['Most cyclic', 'H_CYC_MAX'], ['Blade pitch at that', 'H_CYC_ANG_MAX', { indent: true }]]
const rotor: Line[] = [['Idle throttle', 'H_RSC_IDLE'], ['Throttle comes up in', 'H_RSC_RAMP_TIME'], ['Rotor is at full speed after', 'H_RSC_RUNUP_TIME'], ['Too slow to fly below', 'H_RSC_CRITICAL'], ['Throttle changes at most by', 'H_RSC_SLEWRATE', { unit: '%/s' }], ['Cool the engine for', 'H_RSC_CLDWN_TIME']]
const governor: Line[] = [['Rotor speed', 'H_RSC_GOV_RPM'], ['Setpoint', 'H_RSC_GOV_SETPNT'], ['Works within', 'H_RSC_GOV_RANGE'], ['Lets go below', 'H_RSC_GOV_DISGAG'], ['Torque as it speeds up', 'H_RSC_GOV_TORQUE'], ['Compensation for the air', 'H_RSC_GOV_COMP'], ['Droop', 'H_RSC_GOV_DROOP'], ['Feedforward', ['H_RSC_GOV_FF', 'H_RSC_GOV_TCGAIN']]]
const curve: Line[] = [['Lowest', 'H_RSC_THRCRV_0'], ['25 %', 'H_RSC_THRCRV_25'], ['Middle', 'H_RSC_THRCRV_50'], ['75 %', 'H_RSC_THRCRV_75'], ['Highest', 'H_RSC_THRCRV_100']]
const stabilize: Line[] = [['Lowest', ['IM_STB_COL_1', 'IM_STAB_COL_1']], ['40 %', ['IM_STB_COL_2', 'IM_STAB_COL_2']], ['60 %', ['IM_STB_COL_3', 'IM_STAB_COL_3']], ['Highest', ['IM_STB_COL_4', 'IM_STAB_COL_4']]]
const motor: Line[] = [['Motor speed', 'H_TAIL_SPEED', { indent: true }], ['Motor comes up in', 'H_TAIL_RAMP_TIME', { indent: true }]], gyro: Line[] = [['Gyro gain', 'H_GYR_GAIN', { indent: true }], ['Gyro gain in Acro', 'H_GYR_GAIN_ACRO', { indent: true }]]
const direct: Line[] = ([['Trim', 'H_YAW_TRIM'], ['Motor runs from', 'H_DDFP_SPIN_MIN'], ['Motor runs up to', 'H_DDFP_SPIN_MAX'], ['Thrust curve', 'H_DDFP_THST_EXPO'], ['Make up for its battery', 'H_DDFP_BAT_IDX'], ['Full at', 'H_DDFP_BAT_V_MAX'], ['Empty at', 'H_DDFP_BAT_V_MIN']] as Line[]).map(([a, b]) => [a, b, { indent: true }])
const other: Line[] = [['Options', 'H_OPTIONS'], ['Move the servos at startup', 'H_SV_TEST'], ['Softer collective in Acro', 'IM_ACRO_COL_EXP']]
const collective = ['H_COL_MIN', 'H_COL_ANG_MIN', 'H_COL_MAX', 'H_COL_ANG_MAX', 'H_COL_MID', 'H_COL_ZERO_THRST', 'H_COL_LAND_MIN', 'H_COL_HOVER', 'H_HOVER_LEARN', 'H_LAND_COL_MIN']
const known = new Set([...[swash, rotor, governor, curve, stabilize, motor, gyro, direct, other].flat().flatMap(([, of]) => of), ...collective, ...autorotation, 'H_SV_MAN', 'H_RSC_MODE', 'H_RSC_SETPOINT', 'H_RSC_AROT_ENBL', 'H_TAIL_TYPE', 'H_COL2YAW', 'H_COLYAW'])
const Lines = ({ of }: { of: readonly Line[] }) => of.map(([title, names, more]) => <ParamRow key={title} title={title} of={names} {...more} />)

export default function Heli() {
  const key = useSelectedKey() ?? '', params = useParams(), meta = useMeta(), outs = usePulses('out', 8)
  const whole = (n: string) => Math.round(params.get(n)?.value ?? -1)
  // a mode or type this page doesn't know, as of another firmware, has everything shown
  const mode = whole('H_RSC_MODE'), isMode = (...m: number[]) => m.includes(mode) || mode < 1 || mode > 5
  const tail = whole('H_TAIL_TYPE'), isTail = (...t: number[]) => t.includes(tail) || tail < 0 || tail > 5
  // what wasn't in use isn't listed: the vehicle is asked for it once it is. Reading changes nothing.
  const missing = [...(whole('H_SW_TYPE') === 0 ? positions : []), ...(whole('H_RSC_AROT_ENBL') === 1 ? autorotation : [])].filter((n) => !params.has(n)).join()
  const asked = useRef(new Set<string>())
  useEffect(() => {
    const names = missing.split(',').filter((n) => n && !asked.current.has(key + n))
    if (names.length === 0) return
    names.forEach((n) => asked.current.add(key + n))
    link.call('params.readNames', { vehicle: key, names }).catch((e: unknown) => showError('Heli Setup', e))
  }, [key, missing])
  const manual = meta('H_SV_MAN')?.values?.all ?? []
  const rest = [...params.keys()].filter((n) => /^(H|IM)_/.test(n) && !n.endsWith('_H3_ENABLE') && !known.has(n)).sort()
  const swashLines = swash.filter(([, of]) => !(Array.isArray(of) && positions.includes(of[0]!)) || params.has('H_SWASH_TYPE') || whole('H_SW_TYPE') === 0)
  return (
    <SetupPage title="Heli Setup" warning="Remove the main and tail blades before setting up.">
      <div className="cards" style={{ '--least': '380px' } as React.CSSProperties}>
        <Card title="Swashplate"><Lines of={swashLines} /></Card>
        <Card title="Collective">
          {([['Lowest', 'H_COL_MIN', 'H_COL_ANG_MIN'], ['Highest', 'H_COL_MAX', 'H_COL_ANG_MAX']] as const).map(([t, a, b]) => <Setting key={t} name={t}><ParamNumber name={a} label={`${t} collective`} unit="µs" width={100} />{params.has(b) && <ParamNumber name={b} label={`Blade pitch at the ${t.toLowerCase()} collective`} width={100} />}</Setting>)}
          <ParamRow title="Middle" of="H_COL_MID" unit="µs" /><ParamRow title="Pitch without lift" of="H_COL_ZERO_THRST" /><ParamRow title="Least on the ground" of={['H_COL_LAND_MIN', 'H_LAND_COL_MIN']} /><ParamRow title="To hover" of="H_COL_HOVER" /><ParamRow title="Learn it in flight" of="H_HOVER_LEARN" indent />
        </Card>
      </div>
      {params.has('H_SV_MAN') && <Card title="Manual servo mode">
        <div className="fx g8 wrap">{manual.length === 0 ? <ParamRow title="Mode" of="H_SV_MAN" /> : manual.map((m) => <Button key={m.value} aria-pressed={whole('H_SV_MAN') === m.value} variant={whole('H_SV_MAN') === m.value ? 'accent' : 'default'} onClick={() => void writeParam('H_SV_MAN', m.value)}>{m.name}</Button>)}</div>
        {whole('H_SV_MAN') > 0 && <Said tone="caution">The servos are moved by hand. Set Manual servo mode to Disabled to fly: the helicopter doesn&apos;t arm until then.</Said>}
      </Card>}
      <h3 className="n">Servos</h3>
      <Table label="Servos" columns="24px minmax(130px,1.2fr) minmax(170px,1.5fr) 92px 92px 92px 70px" least={760} heads={['#', 'Position', 'Function', 'Min', 'Trim', 'Max', 'Reversed']}>
        {outs.map((v, i) => {
          const s = `SERVO${i + 1}`
          return params.has(`${s}_FUNCTION`) && <Tr key={s} cells={[i + 1, <><PulseBar value={v} label={`Output ${i + 1}`} marks={[params.get(`${s}_MIN`)?.value ?? 0, params.get(`${s}_MAX`)?.value ?? 0]} /><span className="n">{isReceived(v) ? v : 'No signal'}</span></>,
            <ParamSelect name={`${s}_FUNCTION`} label={`Function of output ${i + 1}`} width={170} />, ...['MIN', 'TRIM', 'MAX'].map((w) => <ParamNumber key={w} name={`${s}_${w}`} label={`${w} of output ${i + 1}`} width={88} unit="" />), <ParamCheck key="r" name={`${s}_REVERSED`} label={`Reverse output ${i + 1}`} />]} />
        })}
      </Table>
      <h3 className="n">Rotor and tail</h3>
      <div className="cards" style={{ '--least': '380px' } as React.CSSProperties}>
        <Card title="Rotor speed"><ParamRow title="Mode" of="H_RSC_MODE" />{isMode(2) && <ParamRow title="Throttle for the governor" of="H_RSC_SETPOINT" indent />}<Lines of={rotor} /><ParamRow title="Autorotation" of="H_RSC_AROT_ENBL" tick />
          {whole('H_RSC_AROT_ENBL') === 1 && <><ParamRow title="Idle throttle" of={autorotation[0]!} indent /><ParamRow title="Throttle comes back in" of={autorotation[1]!} indent /><ParamRow title="Rotor is at full speed after" of={autorotation[2]!} indent /></>}</Card>
        {isMode(3, 4) && params.has('H_RSC_THRCRV_0') && <Card title="Throttle curve"><Lines of={curve} /></Card>}
        {isMode(4) && [...params.keys()].some((n) => n.startsWith('H_RSC_GOV')) && <Card title="Governor"><Lines of={governor} /></Card>}
        <Card title="Collective in Stabilize"><Lines of={stabilize} /></Card>
        <Card title="Tail"><ParamRow title="Type" of="H_TAIL_TYPE" />{isTail(2, 5) && <Lines of={motor} />}{isTail(1) && <Lines of={gyro} />}{isTail(3, 4) && <Lines of={direct} />}<ParamRow title="Yaw with the collective" of={['H_COL2YAW', 'H_COLYAW']} /></Card>
        <Card title="Other settings"><Lines of={other} />{rest.map((n) => <ParamRow key={n} title={meta(n)?.humanName ?? n} of={n} />)}{rest.length === 0 && <About>Nothing else.</About>}</Card>
      </div>
    </SetupPage>
  )
}
