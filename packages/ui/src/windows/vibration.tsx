import './status.css'
import { Card, cx } from '../components/index.ts'
import { useField, useSelectedKey } from '../stores/index.ts'
import { Gauge } from './Gauge.tsx'
import { NoVehicle } from './NoVehicle.tsx'
import { clips, VIBRATION_LIMITS, VIBRATION_MAX } from './thresholds.ts'
import { showWindow } from './WindowHost.tsx'

export const showVibration = (): void => showWindow('vibration')
const Axis = ({ field, name }: { field: string; name: string }) => <Gauge name={name} value={useField(field, 0)} max={VIBRATION_MAX} limits={VIBRATION_LIMITS} decimals={0} />
function Clips({ field, name }: { field: string; name: string }) {
  const count = useField(field, 0)
  return <div className="kv"><span className="t2 grow">{name}</span><span className={cx('n s15', count > 0 && 'yl')}>{count}</span></div>
}

/** TP Vibration.cs. */
export default function Vibration() {
  if (useSelectedKey() === undefined) return <NoVehicle />
  return (
    <div className="col g6 status-page">
      <div className="card" style={{ gap: 10 }}>{(['x', 'y', 'z'] as const).map((a) => <Axis key={a} field={`vibe${a}`} name={a.toUpperCase()} />)}</div>
      <Card title="Clipping">{clips.map(([field, name]) => <Clips key={field} field={field} name={name} />)}</Card>
    </div>
  )
}
