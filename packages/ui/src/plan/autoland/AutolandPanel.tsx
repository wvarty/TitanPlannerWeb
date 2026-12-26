import './autoland.css'
import { holdForObstacle, type AutolandParams } from '@tgcs/core/mission/autoland.ts'
import type { Unit } from '@tgcs/core/util/units.ts'
import { Button, Checkbox, EmptyState, KeyValue, Labeled, NumberField, Tag } from '../../components/index.ts'
import { useSetting, useUnits } from '../../stores/index.ts'
import { usePlan } from '../context.ts'
import { NumberCell } from '../survey/cells.tsx'
import { change, convert, loiterRadius, remove, select, selectedOf, sequencesOf, useAutoland } from './state.ts'

/** TP Controls/Autoland/AutolandPanel.cs. Simple mode has the two that differ from field to field. */
export function AutolandPanel() {
  const p = usePlan()
  const units = useUnits()
  const { drag } = useAutoland()
  const [advanced, setAdvanced] = useSetting('autoland_advanced', false)
  const s = selectedOf(p, sequencesOf(p))
  if (!s) return <EmptyState icon="plan" title="No autoland is selected">Click a landing box on the map.</EmptyState>
  const layout = drag?.key === s.key ? drag.layout : s.layout
  const { params } = layout
  const set = (c: Partial<AutolandParams>) => { change(s, layout.land, { ...params, ...c }) }
  const text = (meters: number, unit: Unit, decimals: number) => `${Number((meters * unit.multiplier).toFixed(decimals))} ${unit.name}`
  const radius = loiterRadius(p)
  const notes = [...layout.warnings, ...layout.advisories]
  return (
    <div className="autoland">
      <div className="fx"><Tag tone="good">Editing</Tag></div>
      <div className="two">
        <Labeled label="Landing heading">
          <NumberField value={Number(params.heading.toFixed(1)) % 360} min={-1} max={360} decimals={1} unit="°" onCard onChange={(v) => { set({ heading: (v + 360) % 360 }) }} />
        </Labeled>
        <Labeled label="Obstacle height">
          <NumberField value={Number((layout.obstacleHeight * units.alt.multiplier).toFixed(0))} min={0} max={10_000} step={5} unit={units.alt.name} onCard
            onChange={(v) => { set({ holdAlt: holdForObstacle(params, v / units.alt.multiplier) }) }} />
        </Labeled>
      </div>
      <Checkbox checked={advanced} onChange={setAdvanced}>Advanced mode</Checkbox>
      {advanced ? (
        <div className="col">
          <NumberCell name="Hold altitude" unit={units.alt} min={1} max={10_000} value={params.holdAlt} onChange={(holdAlt) => { set({ holdAlt }) }} />
          <NumberCell name="Pre-approach angle" unit="°" min={0.5} max={30} step={0.5} decimals={1} value={params.preApproach} onChange={(preApproach) => { set({ preApproach }) }} />
          <NumberCell name="Final approach angle" unit="°" min={0.5} max={30} step={0.5} decimals={1} value={params.finalApproach} onChange={(finalApproach) => { set({ finalApproach }) }} />
          <NumberCell name="Loiter time" unit="s" min={0} max={3600} step={5} value={params.loiterTime} onChange={(loiterTime) => { set({ loiterTime }) }} />
          <NumberCell name="Downwind offset" unit={units.dist} min={1} max={100_000} step={10} value={params.downwindOffset} onChange={(downwindOffset) => { set({ downwindOffset }) }} />
          <NumberCell name="Box length" unit={units.dist} min={1} max={100_000} step={5} value={params.boxLength} onChange={(boxLength) => { set({ boxLength }) }} />
          <NumberCell name="Box width" unit={units.dist} min={1} max={100_000} value={params.boxWidth} onChange={(boxWidth) => { set({ boxWidth }) }} />
          <KeyValue name="Landing zone start">{text(layout.zoneAlt, units.alt, 1)}</KeyValue>
        </div>
      ) : null}
      <div className="col">
        <KeyValue name="Base leg">{text(layout.baseAlt, units.alt, 1)}, {text(layout.baseDistance, units.dist, 0)} out</KeyValue>
        {advanced ? <KeyValue name="Loiter radius">{text(params.loiterRadius, units.dist, 0)} ({radius.from})</KeyValue> : <>
          <KeyValue name="Hold altitude">{text(params.holdAlt, units.alt, 1)}</KeyValue>
          <KeyValue name="Pre-approach">{params.preApproach.toFixed(1)}°</KeyValue>
          <KeyValue name="Final approach">{params.finalApproach.toFixed(1)}°</KeyValue>
        </>}
      </div>
      {notes.length > 0 && <div className="notes" role="status">{notes.join('\n')}</div>}
      {advanced && <Button size="small" onClick={() => void convert(s)}>Convert to waypoints</Button>}
      <div className="fx g8">
        <Button variant="primary" onClick={() => { select(undefined) }}>Done</Button>
        <Button variant="danger-text" onClick={() => { remove(s) }}>Remove sequence</Button>
      </div>
    </div>
  )
}
