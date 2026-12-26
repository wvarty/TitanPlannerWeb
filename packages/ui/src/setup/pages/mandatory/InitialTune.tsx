/** TP ConfigInitialParams.cs. */
import { useState } from 'react'
import { afterTune, batteryTypes, initialTune, tuneDefaults, tuneError, type TuneInput } from '@tgcs/core/setup/initial-tune.ts'
import type { Write } from '@tgcs/core/setup/types.ts'
import { Button, Card, Checkbox, NumberField, Select, showMessage } from '../../../components/index.ts'
import { link, useParams, useSelectedKey, useSelectedVehicle } from '../../../stores/index.ts'
import { About, isPlaneFirmware, LinkTo, Said, Setting, SetupPage, Table, Tr } from './parts.tsx'

const show = (v: number) => `${Number(Math.fround(v).toPrecision(6))}`
export default function InitialTune() {
  const key = useSelectedKey() ?? '', vehicle = useSelectedVehicle(), params = useParams(), plane = isPlaneFirmware(vehicle?.firmware)
  const [input, setInput] = useState<TuneInput>(tuneDefaults), [kind, setKind] = useState<keyof typeof batteryTypes>('LiPo')
  const [list, setList] = useState<Write[]>(), [off, setOff] = useState<ReadonlySet<string>>(new Set()), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ ok: boolean; text: string }>(), [asked, setAsked] = useState(0)
  const major = /(\d+)\.\d+/.exec(vehicle?.versionString ?? '')?.[1], v = { plane, major: major === undefined ? undefined : Number(major), params }
  const set = (o: Partial<TuneInput>) => { setInput({ ...input, ...o }); setList(undefined) }
  const num = (what: 'prop' | 'cells' | 'cellMax' | 'cellMin', name: string, unit: string, step: number, decimals: number) => <Setting name={name}><NumberField aria-label={name} value={input[what]} min={0} max={100} step={step} decimals={decimals} unit={unit} width={110} onChange={(x) => set({ [what]: x })} /></Setting>
  const calculate = () => {
    const wrong = tuneError(input)
    if (wrong) return void showMessage('Initial Tune Params', wrong)
    setSaid(undefined)
    setOff(new Set())
    setList(initialTune(input, v))
  }
  const there = list?.filter((w) => params.has(w.name)) ?? [], absent = list?.filter((w) => !params.has(w.name)) ?? []
  const differs = (w: Write) => Math.fround(w.value) !== Math.fround(params.get(w.name)!.value), ticked = there.filter((w) => differs(w) && !off.has(w.name))
  const write = async () => {
    setBusy(true)
    setAsked(ticked.length)
    try {
      const r = await link.call('params.write', { vehicle: key, values: ticked }), failed = r.filter((x) => !x.ok)
      setSaid(failed.length === 0 ? { ok: true, text: `${r.length} ${r.length === 1 ? 'parameter was' : 'parameters were'} written.` } : { ok: false, text: `Not written: ${failed.map((f) => `${f.name}${f.error ? ` (${f.error})` : ''}`).join(', ')}.` })
    } catch (e) { setSaid({ ok: false, text: String(e) }) }
    setBusy(false)
  }
  return (
    <SetupPage title="Initial Tune Params" actions={<LinkTo href={plane ? 'https://ardupilot.org/plane/docs/quadplane-vtol-tuning-process.html' : 'https://ardupilot.org/copter/docs/tuning-process-instructions.html'}>Read the Guide</LinkTo>}>
      <About>Calibrate the sensors and the radio, set the frame type and test the motors. Set up the battery monitor, and check that the voltage it shows is right. Of the new values the gyro filter can be left at 20 at first: a higher one is for small props.</About>
      <div className="cards" style={{ '--least': '330px' } as React.CSSProperties}>
        <div className="col g12">
          <Card title="Props and battery">{num('prop', 'Airscrew size', 'inch', 1, 1)}
            <Setting name="Battery"><Select label="Battery chemistry" width={110} value={kind} options={(Object.keys(batteryTypes) as (keyof typeof batteryTypes)[]).map((k) => ({ value: k, label: k === 'LiPoHV' ? 'LiPo HV' : k }))} onChange={(k) => { setKind(k); set(batteryTypes[k]) }} /></Setting>
            {num('cells', 'Battery cell count', 'cells', 1, 0)}{num('cellMax', 'Battery cell full', 'V', 0.05, 2)}{num('cellMin', 'Battery cell empty', 'V', 0.05, 2)}</Card>
          <Card title="Options"><Checkbox checked={input.tmotor} onChange={(x) => set({ tmotor: x })}>T-Motor Flame ESC</Checkbox>{!plane && v.major === 4 && <Checkbox checked={input.suggested} onChange={(x) => set({ suggested: x })}>Suggested settings (failsafe, fence)</Checkbox>}
            <div><Button variant="primary" onClick={calculate}>Calculate</Button></div></Card>
        </div>
        <div className="col g12" style={{ minWidth: 0 }}>
          {!list ? <About>Calculate shows the new values here beside the vehicle&apos;s. Nothing is written until you press Write.</About> : <>
            <Table label="New values" columns="28px minmax(150px,1.6fr) 1fr 1fr" heads={['', 'Parameter', 'On the vehicle', 'New']}>
              {there.map((w) => <Tr key={w.name} label={w.name} off={!differs(w)} cells={[differs(w) && <Checkbox key="t" label={`Write ${w.name}`} checked={!off.has(w.name)} onChange={(x) => { const n = new Set(off); if (x) n.delete(w.name); else n.add(w.name); setOff(n) }} />, <b key="n">{w.name}</b>, show(params.get(w.name)!.value), <b key="v" className={differs(w) ? 'gn' : ''}>{differs(w) ? show(w.value) : 'The same'}</b>]} />)}
            </Table>
            {absent.length > 0 && <About>Not on this vehicle: {absent.map((w) => w.name).join(', ')}.</About>}
            <div className="fx g10"><span className="t2 grow">{ticked.length} ticked</span><Button variant="danger" disabled={ticked.length === 0} busy={busy} onClick={() => void write()}>Write the ticked ones</Button></div>
            {said && <Said tone={said.ok ? 'good' : 'bad'}>{said.text}</Said>}
            {said?.ok && asked > 0 && <Card title="After the first flight"><ol className="about" style={{ paddingLeft: 18 }}>{afterTune(v).map((t) => <li key={t}>{t}</li>)}</ol></Card>}
          </>}
        </div>
      </div>
    </SetupPage>
  )
}
