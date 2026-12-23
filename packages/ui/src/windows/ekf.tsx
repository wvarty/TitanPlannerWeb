import './status.css'
import { cx, Icon } from '../components/index.ts'
import { useField, useSelectedKey } from '../stores/index.ts'
import { Gauge } from './Gauge.tsx'
import { NoVehicle } from './NoVehicle.tsx'
import { EKF_LIMITS, ekfErrors, ekfEstimates, ekfFaults } from './thresholds.ts'
import { showWindow } from './WindowHost.tsx'

export const showEkf = (): void => showWindow('ekf')
const Innovation = ({ field, name }: { field: string; name: string }) => <Gauge name={name} value={useField(field, 0)} max={1} limits={EKF_LIMITS} decimals={2} />

/** How far the estimator finds its sensors from what it expects, which of its estimates are good, and what is wrong with it. TP EKFStatus.cs. */
export default function EkfStatus() {
  const flags = useField('ekfflags', 0)
  if (useSelectedKey() === undefined) return <NoVehicle />
  const wrong = ekfFaults(flags)
  return (
    <div className="col g10 status-page">
      {wrong.length > 0 && <div className="card fx g8 rd b" role="alert"><Icon name="warn" size={15} />{wrong.join(' · ')}</div>}
      <div className="card" style={{ gap: 10 }}>{ekfErrors.map(([field, name]) => <Innovation key={field} field={field} name={name} />)}</div>
      <ul className="card ekf-lights" aria-label="Estimates">
        {ekfEstimates(flags).map((e) => <li key={e.name} className={e.light} aria-label={`${e.name}: ${{ good: 'good', bad: 'missing', off: 'not in use' }[e.light]}`}><i className={cx(e.light)} />{e.name}</li>)}
      </ul>
    </div>
  )
}
