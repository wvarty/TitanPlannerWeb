import './Tools.css'
import { useEffect, useState } from 'react'
import type { SensorValues } from '@tgcs/core/state/sensors.ts'
import { Button, cx, EmptyState, Field, Icon, showError } from '../components/index.ts'
import { isTouch, useTouch } from '../stores/form.ts'
import { useField, useSelectedKey } from '../stores/index.ts'
import { appWindows, inOwnWindow } from '../windows/registry.ts'
import { closeWindow, showWindow } from '../windows/WindowHost.tsx'
import { toolList, type ToolRow } from './list.ts'
import { focusSearch, SEARCH_ID } from './open.ts'
import { sensorRows } from './sensors.ts'

/** Every tool of the planner, with the vehicle's sensors beside them. TP temp.cs, temp.Layout.cs (Ctrl+F). */
export default function Tools() {
  const [search, setSearch] = useState('')
  const connected = useSelectedKey() !== undefined
  // it comes after the dialog has looked for what to focus
  useEffect(() => { if (!isTouch()) focusSearch() }, [])
  const { groups, shown, all } = toolList(appWindows, search)
  const touch = useTouch(), [part, setPart] = useState<string>()
  const chosen = touch && !search.trim() ? (groups.find((g) => g.group === part) ?? groups[0])?.group : undefined
  return (
    <div className="tools">
      <div className="tools-list">
        <div className="fx g12">
          <Field
            id={SEARCH_ID} icon="search" clearable value={search} onChange={setSearch} placeholder="Search tools" aria-label="Search tools" width={380}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault()
              e.stopPropagation()
              // the first press clears the search, the next closes the window
              if (search) setSearch('')
              else if (inOwnWindow) window.close()
              else closeWindow('tools')
            }}
          />
          <span className="s12 t3" role="status">{search.trim() ? `${shown} of ${all}` : `${all} tools`}</span>
        </div>
        {chosen && <div className="tparts" role="group" aria-label="Groups">{groups.map((g) => <button key={g.group} type="button" className={cx('tpart', g.group === chosen && 'on')} aria-pressed={g.group === chosen} onClick={() => setPart(g.group)}>{g.group}</button>)}</div>}
        {shown === 0 ? <EmptyState icon="search" title={`No tools match “${search.trim()}”.`} /> : (
          <div className="tools-scroll"><div className="tools-groups">
            {groups.filter((g) => chosen === undefined || g.group === chosen).map(({ group, rows }) => (
              <section key={group} aria-label={group}>
                <h3 className="cap">{group}</h3>
                {rows.map((r) => <Tool key={r.id} row={r} connected={connected} />)}
              </section>
            ))}
          </div></div>
        )}
      </div>
      <Sensors />
    </div>
  )
}
const NOT_ARMED = new Set(['reboot-vehicle', 'safety-switch', 'force-accel', 'force-compass', 'restore-parameters', 'arm-and-takeoff', 'lock-up-autopilot'])
function Tool({ row, connected }: { row: ToolRow; connected: boolean }) {
  const [busy, setBusy] = useState(false)
  const press = async () => {
    const { run } = row.window
    if (!run) return showWindow(row.id)
    setBusy(true)
    try {
      await run()
    } catch (e) {
      await showError(row.title, e)
    } finally {
      setBusy(false)
    }
  }
  // a finger comes down on what was not meant: what stops an aircraft in the air is off while it is armed
  const armed = useField('armed', false), inFlight = isTouch() && armed && NOT_ARMED.has(row.id)
  const off = (row.needsVehicle && !connected) || inFlight
  return (
    <div className="tool" data-tip={row.text}>
      <span className="b el grow">{row.title}{inFlight && <span className="t2 s12"> Off while it is armed</span>}</span>
      <Button size="small" variant={row.danger ? 'danger-text' : 'default'} busy={busy} disabled={off} aria-label={`${row.press}: ${row.title}`} {...(off ? { tip: inFlight ? 'Off while it is armed' : 'Connect to a vehicle first' } : {})} onClick={() => void press()}>{row.press}</Button>
    </div>
  )
}

const none: Pick<SensorValues, 'Value' | 'seen'> = { Value: 0, seen: false }
function Sensors() {
  const enabled = useField('sensors_enabled', none), present = useField('sensors_present', none), health = useField('sensors_health', none)
  const key = useSelectedKey()
  return (
    <aside className="tools-sensors" aria-label="Sensors">
      {!key || !present.seen ? <EmptyState icon="plug" title="Sensors">{key ? 'The vehicle has not reported its sensors yet.' : "Connect to see the vehicle's sensors."}</EmptyState> : (
        <table className="s12">
          <thead><tr className="s11 t2"><th scope="col"><span className="h3">Sensors</span></th><th scope="col">Enabled</th><th scope="col">Present</th><th scope="col">Healthy</th></tr></thead>
          <tbody>
            {sensorRows(enabled.Value, present.Value, health.Value).map((s) => (
              <tr key={s.name} className={s.state === 'absent' || s.state === 'off' ? 't3' : s.state === 'bad' ? 'yl' : ''}>
                <th scope="row" className={s.state === 'ok' || s.state === 'bad' ? 'b' : ''}>{s.name}</th>
                <td><Mark on={s.enabled} /></td>
                <td><Mark on={s.present} /></td>
                <td>{s.state === 'bad' ? <Icon name="warn" size={14} label="Not healthy" /> : <Mark on={s.present && s.healthy} none={!s.present} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </aside>
  )
}
const Mark = ({ on, none: unknown }: { on: boolean; none?: boolean }) => (on ? <Icon name="check" size={14} label="Yes" /> : <span aria-label={unknown ? 'Not present' : 'No'}>–</span>)
