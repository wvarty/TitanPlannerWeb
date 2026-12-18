/** TP ConfigRadioOutput.cs. */
import { useEffect, useRef, useState } from 'react'
import { isReceived } from '@tpn/core/setup/channels.ts'
import { center, findOffset, isMotorFunction, LEAST, MOST, mostOffset, spread, testPath, type ServoRange, type ServoTest } from '@tpn/core/setup/servo-row.ts'
import { surfacesOf } from '@tpn/core/setup/surfaces.ts'
import { Button, Checkbox, LinkButton, NumberField, showError, showMessage, Slider } from '../../../components/index.ts'
import { ParamCheck, ParamSelect, useParamValue } from '../../../params/index.ts'
import { link, useField, useParams, useSelectedKey, useSelectedVehicle } from '../../../stores/index.ts'
import { navigate } from '../../../shell/navigation.ts'
import { drive, LeftOver, tellDrive, useFunctions } from './outputs.tsx'
import { PulseBar, SetupPage, Table, Tr, useArmed } from './parts.tsx'

const tests: ServoTest[] = ['Min', 'Trim', 'Max', 'Sweep']
const SETTING = 'ServoOutputTest_Borrowed'
export default function Servos() {
  const key = useSelectedKey() ?? '', v = useSelectedVehicle(), params = useParams(), armed = useArmed(), functions = useFunctions(SETTING)
  const count = (params.get('SERVO_32_ENABLE')?.value ?? 0) > 0 ? 32 : 16
  const [testing, setTesting] = useState<{ servo: number; test: ServoTest }>(), run = useRef(0)
  const stop = () => void link.call('outputs.stop', { vehicle: key }).catch((e: unknown) => showError('Servo Output', e))
  const active = useRef(false)
  useEffect(() => { active.current = testing !== undefined })
  // an output doesn't go on moving once its page is left
  useEffect(() => () => { if (active.current) link.call('outputs.stop', { vehicle: key }).catch(() => undefined) }, [key])
  const start = async (servo: number, test: ServoTest, range: ServoRange) => {
    if (testing?.servo === servo && testing.test === test) return stop()
    if (armed) return void showMessage('Servo Output', 'Disarm the vehicle to test its outputs.')
    if (testing && testing.servo !== servo) return
    const mine = ++run.current
    setTesting({ servo, test })
    try {
      const end = await drive(key, v!.sysid, SETTING, functions, [{ servo, path: testPath(range, test) }], () => undefined)
      if (mine === run.current) await tellDrive(end, 'output')
    } catch (e) { void showError('Servo Output', e) }
    if (mine === run.current) setTesting(undefined)
  }
  const rows = Array.from({ length: count }, (_, i) => i + 1).filter((n) => params.has(`SERVO${n}_FUNCTION`) || params.has(`SERVO${n}_MIN`))
  return (
    <SetupPage title="Servo Output" actions={surfacesOf(params).length > 0 && <Button variant="primary" style={{ marginLeft: 'auto' }} onClick={() => navigate('setup', 'surfaces')}>Check the Surfaces</Button>}>
      <LeftOver setting={SETTING} testing={testing !== undefined} />
      <Table label="Servo outputs" columns="22px minmax(96px,1fr) minmax(134px,1.6fr) 30px 70px 70px 70px minmax(70px,1fr) 112px 204px" least={1010} heads={['#', 'Now', 'Function', 'Rev', 'Min', 'Trim', 'Max', '', 'Equidistant', 'Test']}>
        {rows.map((n) => <Servo key={`${key}${n}`} n={n} f={functions.get(n) ?? 0} testing={testing?.servo === n ? testing.test : undefined} blocked={armed || (testing !== undefined && testing.servo !== n)} onTest={(t, r) => void start(n, t, r)} />)}
      </Table>
    </SetupPage>
  )
}
function Servo({ n, f, testing, blocked, onTest }: { n: number; f: number; testing: ServoTest | undefined; blocked: boolean; onTest(t: ServoTest, r: ServoRange): void }) {
  const now = useField(`ch${n}out`, 0), s = `SERVO${n}`
  const min = useParamValue(`${s}_MIN`, 250), trim = useParamValue(`${s}_TRIM`, 250), max = useParamValue(`${s}_MAX`, 250)
  const range = { min: min.value ?? 1100, trim: trim.value ?? 1500, max: max.value ?? 1900 }
  const [even, setEven] = useState(() => (findOffset(range) ?? 0) > 0)
  const offset = even ? Math.trunc((range.max - range.min) / 2) : undefined
  const set = (r: ServoRange) => { for (const [p, v] of [[trim, r.trim], [min, r.min], [max, r.max]] as const) if (p.value !== v) void p.set(v) }
  const setTrim = (v: number) => set(offset === undefined ? { ...range, trim: v } : spread(v, offset))
  const field = (p: typeof min, name: string, change: (v: number) => void, disabled = false) => <NumberField aria-label={`${name} of output ${n}`} value={p.value} min={LEAST} max={MOST} step={10} decimals={0} width={70} changed={p.writing} disabled={disabled || !p.param} onChange={change} />
  const motor = isMotorFunction(f)
  return <Tr label={`Output ${n}`} off={f === 0} cells={[<span className="t3" key="n">{n}</span>, <><PulseBar value={now} label={`Output ${n} now`} marks={[range.min, range.max]} min={LEAST} max={MOST} /><span className="n" style={{ width: 34 }}>{isReceived(now) ? now : '–'}</span></>,
    testing ? <span className="t2">Being tested</span> : <ParamSelect name={`${s}_FUNCTION`} label={`Function of output ${n}`} width={150} />, <ParamCheck key="r" name={`${s}_REVERSED`} label={`Reverse output ${n}`} />,
    field(min, 'Min', (v) => void min.set(v), even), field(trim, 'Trim', setTrim), field(max, 'Max', (v) => void max.set(v), even),
    <Slider key="s" label={`Trim of output ${n}, slider`} value={range.trim} min={LEAST} max={MOST} step={10} disabled={!trim.param} onChange={setTrim} />,
    <><Checkbox checked={even} label={`Equidistant, output ${n}`} tip="Keep Min and Max the same distance from Trim" onChange={(on) => { setEven(on); if (on) set(center(range)) }} />
      {offset !== undefined && <NumberField aria-label={`Offset of output ${n}, µs`} value={offset} min={0} max={mostOffset(range.trim)} step={10} decimals={0} width={78} onChange={(v) => set(spread(range.trim, v))} />}</>,
    motor ? <LinkButton onClick={() => navigate('setup', 'motors')}>Motor Setup</LinkButton> : tests.map((t) => <Button key={t} size="small" variant={testing === t ? 'danger' : 'default'} disabled={blocked} aria-label={testing === t ? `Stop testing output ${n}` : `Test output ${n}: ${t}`} onClick={() => onTest(t, range)}>{testing === t ? 'Stop' : t}</Button>)]} />
}
