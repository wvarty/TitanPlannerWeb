import type { OutputState } from '@tgcs/core/api/outputs.ts'
import { useUnits } from '../../stores/index.ts'

export function GpsText({ gps }: { gps: OutputState['gps'] }) {
  const unit = useUnits().alt
  return gps ? <span className="n s14 sel-text">{gps.lat.toFixed(7)}, {gps.lng.toFixed(7)}, {(gps.alt * unit.multiplier).toFixed(1)} {unit.name}</span> : <span className="t3">None yet</span>
}
