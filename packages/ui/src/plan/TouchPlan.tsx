import './touch-plan.css'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { bearing, distance } from '@tgcs/core/state/geo.ts'
import { ALT_MODES } from '@tgcs/core/mission/items.ts'
import type { MissionProfile } from '@tgcs/core/mission/profile.ts'
import { Button, cx, Icon, IconButton, Select } from '../components/index.ts'
import { useTouchPlan } from './touch-plan.ts'
import { useMiddle } from './touch-map.ts'
import { useForm } from '../stores/form.ts'
import { useCanSend } from '../shell/touch/sheets.tsx'
import { useTouchState } from '../shell/touch/state.ts'
import { chooseCommand, optionsFor } from './cells.tsx'
import { editor, plan, usePlan } from './context.ts'
import { addHere, pickRow } from './edit.ts'
import { PlanBar } from './PlanBar.tsx'
import { PlanList } from './PlanList.tsx'
import { PlanMap } from './PlanMap.tsx'
import { setPlanSettings } from './state.ts'
import { readPlan, writePlan } from './transfer.tsx'

/** The map, and the list under it or beside it. spec/reference/mobile/html/Plan.html, PlanAdd.html, TabletPlan.html */
export function TouchPlan({ profile }: { profile: MissionProfile | undefined }) {
  const { adding, settings } = useTouchPlan(), { upright } = useForm(), ask = useTouchState((s) => s.ask), v = usePlan().vehicle, can = useCanSend(v)
  const [tall, setTall] = useState(false)
  useEffect(() => () => useTouchPlan.setState({ adding: false }), [])
  const { type } = editor, what = ['Waypoint', 'Fence Circle', 'Rally Point'][type]!, number = editor.rows.length + 1
  return (
    <div className="tplan" data-upright={upright || undefined} data-tall={(tall && !adding) || undefined}>
      <div className="tplan-map"><PlanMap profile={profile} /></div>
      <div className="tplan-side">
        {adding ? <Adding what={what} number={number} /> : <div className={cx('tplan-list', settings && 'settings')}>
          {upright && <button type="button" className="tgrip" aria-expanded={tall} aria-label={tall ? 'Lower the list' : 'Pull the list up'} onClick={() => setTall(!tall)}><i /></button>}
          <PlanBar profile={profile} />
          <PlanList />
        </div>}
        {!ask && (adding ? (
          <div className="trow">
            <button type="button" className="tcmd" onClick={() => useTouchPlan.setState({ adding: false })}>Done</button>
            <button type="button" className="tcmd main tplan-add" onClick={() => void addMiddle()}><Icon name="plus" size={20} />Add {what} {number}</button>
          </div>
        ) : (
          <div className="trow">
            <button type="button" className="tcmd" onClick={() => { setTall(false); useTouchPlan.setState({ adding: true }) }}><Icon name="plus" size={18} />Add</button>
            <button type="button" className="tcmd" disabled={!can} onClick={() => void readPlan()}><Icon name="dl" size={18} />Read</button>
            <button type="button" className="tcmd write" disabled={!can} onClick={() => void writePlan()}><Icon name="ul" size={18} />Write</button>
          </div>
        ))}
      </div>
    </div>
  )
}

const useNext = create<{ command: string }>(() => ({ command: 'WAYPOINT' }))
async function addMiddle(): Promise<void> {
  const c = plan().map?.getCenter()
  if (!c) return
  const before = new Set(editor.rows.map((r) => r.key))
  await addHere({ lat: c.lat, lng: c.lng })
  const row = editor.rows.find((r) => !before.has(r.key))
  const { command } = useNext.getState()
  if (row && editor.type === 0 && command !== 'WAYPOINT') await chooseCommand(row.key, command)
  if (row) pickRow(row.key)
}
/** What the next one is: how far from the last, which command, how high. */
function Adding({ what, number }: { what: string; number: number }) {
  const { units, settings: s, type } = usePlan(), at = useMiddle(), { command } = useNext()
  const last = editor.rows.findLast((r) => r.lat !== 0 || r.lng !== 0), n = last ? editor.index(last.key) + 1 : 0
  const from = last ?? editor.home, alt = Math.round(s.defaultAlt * units.alt.multiplier)
  const a = from && { lat: from.lat, lng: from.lng, alt: 0 }, b = at && { ...at, alt: 0 }
  const step = (by: number) => setPlanSettings({ defaultAlt: Math.max(0, alt + by) / units.alt.multiplier })
  return (
    <section className="tplan-adding" aria-label={`Add ${what}`}>
      <div className="fx g8">
        <span className="col grow"><span className="h1">{what} {number}</span><span className="t2 n">{a && b ? `${(distance(a, b) * units.dist.multiplier).toFixed(0)} ${units.dist.name} from ${last ? n : 'home'}, ${Math.round((bearing(a, b) + 360) % 360)}°` : 'Move the map under the mark'}</span></span>
        {type === 0 && <Select label="Command" width={170} value={command} options={optionsFor(editor.commands)} onChange={(c) => useNext.setState({ command: c })} />}
      </div>
      {type !== 1 && <div className="fx g8">
        <IconButton icon="minus" label="Lower" filled iconSize={22} disabled={alt <= 0} onClick={() => step(-10)} /><span className="tnum n">{alt} {units.alt.name}</span><IconButton icon="plus" label="Higher" filled iconSize={22} onClick={() => step(10)} />
        <Select label="Altitude frame" value={s.altMode} options={ALT_MODES.map(({ mode, name }) => ({ value: mode, label: name }))} onChange={(altMode) => setPlanSettings({ altMode })} />
      </div>}
      <Button onClick={() => editor.undo()} disabled={!editor.canUndo}><Icon name="undo" size={18} />Undo</Button>
    </section>
  )
}
