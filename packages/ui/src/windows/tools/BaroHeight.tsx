import { useEffect, useRef, useState } from 'react'
import { Button, Labeled, NumberField } from '../../components/index.ts'
import { link, useParams, useSelectedVehicle } from '../../stores/index.ts'
import { NoVehicle } from '../NoVehicle.tsx'
import { groundPressure } from './run.ts'

/** Near the ground the pressure falls by this much for each meter up. */
const PASCALS_PER_METER = 11.1

/** Shifts the height the barometer gives, by the ground pressure it is worked out from. TP Controls/BaroHeight.cs. */
export default function BaroHeight() {
  const v = useSelectedVehicle()
  return v ? <Shift key={v.key} vehicle={v.key} /> : <NoVehicle />
}
function Shift({ vehicle }: { vehicle: string }) {
  const params = useParams(vehicle)
  const name = groundPressure((n) => params.has(n))
  const now = params.get(name)?.value
  // what it was as the first shift was made, which "Put back" writes
  const was = useRef<number>(undefined)
  const [shift, setShift] = useState(0)
  const [said, setSaid] = useState<{ text: string; bad?: boolean }>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const write = async (meters: number, done: string) => {
    setSaid({ text: 'Setting' })
    const [r] = await link.call('params.write', { vehicle, values: [{ name, value: was.current! + meters * PASCALS_PER_METER }] }).catch((e: unknown) => [{ ok: false, error: String(e) }])
    setSaid(r?.ok ? { text: done } : { text: `The vehicle didn't take it${r?.error ? `: ${r.error}` : ''}`, bad: true })
  }
  const change = (meters: number) => {
    was.current ??= now
    setShift(meters)
    clearTimeout(timer.current)
    // once it is left alone, as while its arrow is held
    timer.current = setTimeout(() => void write(meters, `Shifted by ${meters} m`), 400)
  }
  return (
    <div className="col g12">
      <Labeled label="Shift"><NumberField aria-label="Shift" value={shift} onChange={change} min={-100} max={100} step={1} decimals={0} unit="m" width={130} disabled={now === undefined} data-tip={name} /></Labeled>
      <p className="s12 t2" role="status">
        {now === undefined ? 'The vehicle has no GND_ABS_PRESS or BARO1_GND_PRESS.' : said ? <span className={said.bad ? 'rd' : ''}>{said.text}</span> : `${name} is ${now.toFixed(0)} Pa`}
      </p>
      <div className="fx g8"><Button disabled={was.current === undefined || shift === 0} onClick={() => {
        clearTimeout(timer.current)
        setShift(0)
        void write(0, 'As it was')
      }}>Put back</Button></div>
    </div>
  )
}
