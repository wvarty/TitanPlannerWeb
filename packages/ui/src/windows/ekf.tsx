import './status.css'
import { cx, Row } from '../components/index.ts'
import { useField, useSelectedKey } from '../stores/index.ts'
import { Gauge } from './Gauge.tsx'
import { NoVehicle } from './NoVehicle.tsx'
import { EKF_LIMITS, ekfErrors, ekfEstimates } from './thresholds.ts'
import { showWindow } from './WindowHost.tsx'

export const showEkf = (): void => showWindow('ekf')
const Innovation = ({ field, name }: { field: string; name: string }) => <Gauge name={name} value={useField(field, 0)} max={1} limits={EKF_LIMITS} decimals={2} />

/** How far the estimator finds its sensors from what it expects, and what it can tell now. TP EKFStatus.cs. */
export default function EkfStatus() {
  const flags = useField('ekfflags', 0)
  if (useSelectedKey() === undefined) return <NoVehicle />
  return (
    <div className="col g10 status-page">
      <div className="card" style={{ gap: 10 }}>{ekfErrors.map(([field, name]) => <Innovation key={field} field={field} name={name} />)}</div>
      <div className="tb" style={{ flex: 'none' }}>
        <div className="hd cap">What it can tell</div>
        {ekfEstimates(flags).map((e) => <Row key={e.name} height={28}><span className="grow el">{e.name}</span><span className={cx('b', e.wrong ? 'rd' : !e.yes && 't3')}>{e.yes ? 'Yes' : 'No'}</span></Row>)}
      </div>
    </div>
  )
}
