import './airspace.css'
import type { PlaneFacts as Facts } from './traffic.ts'

/** Where it is from the vehicle first, then who it is, then the rest in small. */
export const PlaneFacts = ({ facts: f }: { facts: Facts }) => (
  <div className="plane-facts">
    {f.away && <div className="lead"><b>{f.away}</b>{f.above && <b className="n">{f.above}</b>}</div>}
    <div className="who"><b>{f.name}</b>{f.kind && <span>{f.kind}</span>}</div>
    {f.lines.map((l) => <div key={l} className="more">{l}</div>)}
    {f.risk && <div className={f.risk === 'Danger' ? 'risk bad' : 'risk'}>Collision risk: {f.risk}</div>}
  </div>
)
