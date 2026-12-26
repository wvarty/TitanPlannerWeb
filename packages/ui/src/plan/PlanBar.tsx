import { ALT_MODES } from '@tgcs/core/mission/items.ts'
import type { MissionType } from '@tgcs/core/mission/item.ts'
import { Button, Checkbox, IconButton, LinkButton, NumberField, Segmented, Select, Tag } from '../components/index.ts'
import { useTouch } from '../stores/form.ts'
import { useTouchPlan } from './touch-plan.ts'
import { useSetting } from '../stores/index.ts'
import { Icon } from '../theme/Icon.tsx'
import { editor, usePlan } from './context.ts'
import type { MissionProfile } from '@tgcs/core/mission/profile.ts'
import { addBelow, choosePlan, clearAll, verifyHeights } from './edit.ts'
import { setPlanSettings } from './state.ts'
import { PLAN_NAMES, problemText } from './table-cells.ts'

/** What is over the table. TP FlightPlanner.Table.cs ShowPlanSettings says which plan has which of them. */
export function PlanBar({ profile }: { profile: MissionProfile | undefined }) {
  const plan = usePlan(), touch = useTouch(), open = useTouchPlan((s) => s.settings)
  const { type, settings: s, units, vehicle, vehicleClass } = plan
  // by the maintainer beside the map on a new install: TP's is under it
  const [docking, setDocking] = useSetting('FP_docking', 'Right')
  const meters = (label: string, value: number, unit: { name: string; multiplier: number }, width: number, tip: string, set: (v: number) => void, min?: number) => (
    <label className="fx g6 s12 t2 nw" data-tip={tip}>{label}
      <NumberField value={value * unit.multiplier} decimals={2} width={width} unit={unit.name} min={min} style={{ height: 28 }} onChange={(v) => set(v / unit.multiplier)} aria-label={label} />
    </label>
  )
  // what the terrain profile under the map shows in red counts here as well
  const problems = [
    ...editor.problems(s.altWarning).filter((p) => p.kind !== 'absolute').map(problemText),
    ...(profile?.outsideFence.length ? [`Outside fence: ${profile.outsideFence.map((p) => p.label).join(', ')}`] : []),
    ...(profile?.conflict ? [`Below terrain ${(profile.conflict.meters * units.alt.multiplier).toFixed(0)} ${units.alt.name}`] : []),
  ]
  // which plan the list and the map's clicks are of: TP's SegmentBox at the head of its table bar
  const kind = (
    <Segmented value={type} label="Plan" look="accent" options={PLAN_NAMES.map((label, i) => {
      const value = i as MissionType
      // no mark on a changed one, by the maintainer: its tip says it
      return vehicle && editor.isChanged(value) ? { value, label, tip: 'Not written to the vehicle yet' } : { value, label }
    })} onChange={choosePlan} />
  )
  // Beside the map the panel is narrow, and it is over all the rest, across the panel; under the map there is room for it at the
  // head of the bar, where it takes no height of its own
  const beside = touch || docking === 'Right'
  return (
    <>
    {beside && <div className="plan-kind">{kind}
      {touch && <IconButton icon="gear" label="Plan settings" filled pressed={open} onClick={() => useTouchPlan.setState({ settings: !open })} />}
    </div>}
    <div className="plan-bar">
      {!beside && <div className="plan-kind inline">{kind}</div>}
      {type !== 2 && meters('WP Radius', s.wpRadius, units.dist, 76, type === 1 ? 'The radius a circle placed on the map starts with' : 'How near the vehicle has to come to a waypoint', (wpRadius) => setPlanSettings({ wpRadius }), 0)}
      {type === 0 && (!vehicle || vehicleClass === 'Plane') && meters('Loiter Radius', s.loiterRadius, units.dist, 76, 'The radius of a circle that has none of its own', (loiterRadius) => setPlanSettings({ loiterRadius }))}
      {type !== 1 && meters('Default Alt', s.defaultAlt, units.alt, 80, 'The altitude of what is added to the plan', (defaultAlt) => setPlanSettings({ defaultAlt }))}
      {type !== 1 && <Select value={s.altMode} width={104} small label="Altitude frame" options={ALT_MODES.map(({ mode, name }) => ({ value: mode, label: name }))} onChange={(altMode) => setPlanSettings({ altMode })} />}
      {type !== 1 && <Checkbox small checked={s.verifyHeight} onChange={(verifyHeight) => setPlanSettings({ verifyHeight })} tip="Keep what is added or dragged Default Alt above the terrain">Verify Height</Checkbox>}
      {type === 0 && vehicleClass === 'Copter' && <Checkbox small checked={s.spline} onChange={(spline) => setPlanSettings({ spline })} tip="Add spline waypoints">Spline</Checkbox>}
      {type === 0 && meters('Alt Warn', s.altWarning, units.alt, 66, 'Write stops for a waypoint lower than this', (altWarning) => setPlanSettings({ altWarning }))}
      {type !== 1 && editor.rows.some((r) => r.checked) && <Button size="small" onClick={() => void verifyHeights()}>Verify WP Height</Button>}
      <span className="grow" />
      {type === 0 && editor.rows.length > 0 && (problems.length === 0 ? <Tag tone="good"><Icon name="check" size={12} />Checked</Tag>
        : <span data-tip={problems.slice(0, 12).join('\n')}><Tag tone="caution"><Icon name="warn" size={12} />{problems.length === 1 ? problems[0] : `${problems.length} problems`}</Tag></span>)}
      <LinkButton className="s12" data-tip="Add a row below the selected one" onClick={() => void addBelow()}>Add</LinkButton>
      <LinkButton className="s12" disabled={editor.rows.length === 0} onClick={clearAll}>Clear All</LinkButton>
      {/* the picture of where it goes: under the map, or beside it */}
      {!touch && <IconButton icon={docking === 'Right' ? 'dockfoot' : 'dockside'} label="Switch Docking" onClick={() => setDocking(docking === 'Right' ? 'Bottom' : 'Right')} />}
    </div>
    </>
  )
}
