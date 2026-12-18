/** TP Controls/RAW_Sensor.cs. */
import './status.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, Checkbox, Segmented, Select } from '../components/index.ts'
import type { Sample } from '../fly/inspector/graph.ts'
import { LiveGraph, saveCsv, ToolButtons, useGraphTools, type LiveSource } from '../plots/LiveGraph.tsx'
import { PulseBar, usePulses } from '../setup/pages/mandatory/parts.tsx'
import { readField, useField, useSelectedKey, useSetting } from '../stores/index.ts'
import { NoVehicle } from './NoVehicle.tsx'

const lines = [['ax', 'Accel X'], ['ay', 'Accel Y'], ['az', 'Accel Z'], ['gx', 'Gyro X'], ['gy', 'Gyro Y'], ['gz', 'Gyro Z']] as const
const KEPT = 20_000

function Graph({ vehicle }: { vehicle: string }) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const [rate, setRate] = useSetting('CMB_ratesensors', 2)
  const tools = useGraphTools(), roll = useField('roll', 0), pitch = useField('pitch', 0)
  const kept = useRef<{ time: number; values: number[] }[]>([])
  useEffect(() => {
    kept.current = []
    const timer = setInterval(() => {
      const values = lines.map(([f]) => readField(f, vehicle) ?? 0), last = kept.current.at(-1)
      // the vehicle sends them less often than this looks
      if (last?.values.every((v, i) => v === values[i]) && Date.now() - last.time < 1000) return
      kept.current.push({ time: Date.now(), values })
      if (kept.current.length > KEPT) kept.current.splice(0, KEPT / 10)
    }, 20)
    return () => clearInterval(timer)
  }, [vehicle])
  const source = useMemo<LiveSource>(() => {
    const on = lines.flatMap(([f], i) => (off.has(f) ? [] : [i]))
    return {
      id: `${vehicle} ${on.join()}`, file: 'Raw Sensors', names: on.map((i) => lines[i]![1]), units: '',
      samples: (points) => kept.current.slice(-points).map((s): Sample => ({ time: s.time, values: on.map((i) => s.values[i]!) })),
    }
  }, [vehicle, off])
  return (
    <div className="col g8">
      <div className="fx g8 wrap">
        {lines.map(([f, name]) => <Checkbox key={f} checked={!off.has(f)} onChange={(v) => setOff((o) => new Set(v ? [...o].filter((x) => x !== f) : [...o, f]))}>{name}</Checkbox>)}
        <span className="grow" />
        <span className="t2">Roll <b className="n t1">{roll.toFixed(1)}°</b></span><span className="t2">Pitch <b className="n t1">{pitch.toFixed(1)}°</b></span>
        <ToolButtons tools={tools} />
      </div>
      <div className="col" style={{ height: 380 }}><LiveGraph source={source} tools={tools} label="Raw Sensors" /></div>
      <div className="fx g8">
        <span className="t2">Update Speed</span>
        <Select label="Update Speed" small width={130} value={rate} options={[...new Set([-1, 0, 1, 2, 5, 10, 25, 50, 100, rate])].sort((a, b) => a - b).map((v) => ({ value: v, label: v < 0 ? "Vehicle's own" : v === 0 ? 'Off' : `${v} Hz` }))} onChange={setRate} />
        <span className="t3 s12">Accelerometers in mg, gyros in mrad/s. It is asked of every vehicle, as under CONFIG, Planner.</span>
        <span className="grow" />
        <Button onClick={() => void saveCsv(source, KEPT)}>Save CSV</Button>
      </div>
    </div>
  )
}
function Pulses({ way, title, count }: { way: 'in' | 'out'; title: string; count: number }) {
  return (
    <Card title={title}>
      {usePulses(way, count).map((v, i) => <div className="fx g8" key={i}><span className="n t2" style={{ width: 22 }}>{i + 1}</span><PulseBar label={`${title} ${i + 1}`} value={v} /><span className="n" style={{ width: 38, textAlign: 'right' }}>{v || '–'}</span></div>)}
    </Card>
  )
}
export default function RawSensors() {
  const vehicle = useSelectedKey()
  const [tab, setTab] = useState<'sensors' | 'radio'>('sensors')
  if (vehicle === undefined) return <NoVehicle />
  return (
    <div className="col g8">
      <Segmented label="Raw Sensors" value={tab} options={[{ value: 'sensors', label: 'Raw Sensor' }, { value: 'radio', label: 'Radio' }]} onChange={setTab} />
      {tab === 'sensors' ? <Graph vehicle={vehicle} /> : <div className="raw-pulses"><Pulses way="in" title="Radio IN" count={16} /><Pulses way="out" title="Servo/Motor OUT" count={16} /></div>}
    </div>
  )
}
