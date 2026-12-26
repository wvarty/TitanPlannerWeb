import './preflight.css'
import { checkText } from '@tgcs/core/preflight/checklist.ts'
import { Button, cx, EmptyState, Tick } from '../../components/index.ts'
import { useDisplay } from '../../stores/display.ts'
import { Icon } from '../../theme/Icon.tsx'
import { colorNamed } from '../../windows/checklist/colors.ts'
import { useHand, usePreflight } from './checks.ts'
import { showWindow } from '../../windows/WindowHost.tsx'

/** The PreFlight tab. TP Controls/PreFlight/CheckListControl.cs. */
export default function PreFlight() {
  const edit = useDisplay().displayPreFlightTabEdit
  const { list, rows, done, values } = usePreflight()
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
