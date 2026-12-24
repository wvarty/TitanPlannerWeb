import './preflight.css'
import { useMemo } from 'react'
import { create } from 'zustand'
import { checkText, isTicked, type Check, type Values } from '@tpn/core/preflight/checklist.ts'
import { Button, cx, EmptyState, Tick } from '../../components/index.ts'
import { useAllFields, useParams, useSelectedKey, useUnits } from '../../stores/index.ts'
import { useDisplay } from '../../stores/display.ts'
import { Icon } from '../../theme/Icon.tsx'
import { checklist } from '../../windows/checklist/index.tsx'
import { colorNamed } from '../../windows/checklist/colors.ts'
import { useStored } from '../../windows/checklist/stored.ts'
import { showWindow } from '../../windows/WindowHost.tsx'

/** Ticked by hand, for each vehicle, until Clear Ticks or the app closes. */
const useHand = create<{ ticked: ReadonlySet<string> }>(() => ({ ticked: new Set() }))

/** The PreFlight tab. TP Controls/PreFlight/CheckListControl.cs. */
export default function PreFlight() {
  const [list] = useStored(checklist)
  const edit = useDisplay().displayPreFlightTabEdit
  const fields = useAllFields(), params = useParams(), units = useUnits(), vehicle = useSelectedKey()
  const ticked = useHand((s) => s.ticked)
  const values = useMemo((): Values => ({ read: (n) => fields[n], param: (n) => params.get(n)?.value, units }), [fields, params, units])
  const key = (c: Check, i: number) => JSON.stringify([vehicle, i, c.description])
  const rows = list.map((c, i) => ({ c, key: key(c, i), byHand: c.condition === 'NONE', on: c.condition === 'NONE' ? ticked.has(key(c, i)) : isTicked(c, values) }))
  const done = rows.filter((r) => r.on).length
  const toggle = (k: string) => useHand.setState((s) => {
    const next = new Set(s.ticked)
    if (!next.delete(k)) next.add(k)
    return { ticked: next }
  })
  const hand = rows.filter((r) => r.byHand && r.on).map((r) => r.key)
  const clear = () => useHand.setState((s) => ({ ticked: new Set([...s.ticked].filter((k) => !hand.includes(k))) }))
  return (
    <div className="preflight col grow g6">
      <div className="fx g8">
        <span className="h3 grow">Before the flight</span>
        {list.length > 0 && <span className={cx('n s14', done === list.length ? 'gn' : 'yl')}>{done} of {list.length}</span>}
        {list.length > 0 && <Button size="small" disabled={hand.length === 0} tip="Untick the checks ticked by hand, for the next flight" onClick={clear}>Clear Ticks</Button>}
        {edit && <Button size="small" onClick={() => showWindow('checklist')}>Edit</Button>}
      </div>
      {list.length === 0 ? <EmptyState icon="list" title="No checks yet" /> : (
        <div className="checks scroll" role="list" aria-label="Preflight checklist">
          {rows.map(({ c, key: k, byHand, on }) => {
            const text = checkText(c, values), color = colorNamed(on ? c.trueColor : c.falseColor)
            const what = <><span className="grow" style={on && !byHand ? undefined : { color }}>{c.description}</span><span className="n s14" style={{ color: color === 'var(--t1)' ? 'var(--t2)' : color }}>{text}</span></>
            return byHand ? (
              <div role="listitem" key={k}>
                <label className="check"><input type="checkbox" checked={on} onChange={() => toggle(k)} /><Tick on={on} />{what}</label>
              </div>
            ) : (
              <div role="listitem" key={k} className="check" aria-label={`${c.description}: ${on ? 'ticked' : 'not ticked'}${text ? `, ${text}` : ''}`}>
                <span className={on ? 'gn' : 'yl'}><Icon name={on ? 'check' : 'warn'} size={16} stroke={on ? 3 : 1.7} /></span>{what}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
