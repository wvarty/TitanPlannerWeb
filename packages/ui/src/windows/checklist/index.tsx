import type { ReactNode } from 'react'
import { defaultChecklist, formatChecklist, newCheck, PARAM, parseChecklist, type Check } from '@tgcs/core/preflight/checklist.ts'
import { Combobox, Field, IconButton, Button, type Option } from '../../components/index.ts'
import { ListFooter, ReadingCells, useReadings } from './cells.tsx'
import { colorNamed, netColors } from './colors.ts'
import { countOf, useStored, type StoredList } from './stored.ts'

export const checklist: StoredList<Check> = { file: 'checklist.xml', one: 'check', many: 'checks', parse: parseChecklist, format: formatChecklist, first: defaultChecklist }
const extra: readonly Option<string>[] = [{ value: PARAM, label: 'A parameter', hint: PARAM }]
const colors: Option<string>[] = netColors.map((c) => ({ value: c, label: c, hint: <i className="swatch" style={{ background: colorNamed(c) }} /> }))

/** Preflight Checklist: the checks of the PreFlight tab. TP Controls/PreFlight/CheckListEditor.cs. */
export default function ChecklistEditor() {
  const [list, save] = useStored(checklist)
  const readings = useReadings(true)
  const change = (i: number, c: Check) => save(list.map((o, j) => (j === i ? c : o)))
  const move = (i: number, by: number) => {
    const next = [...list]
    next.splice(i + by, 0, ...next.splice(i, 1))
    save(next)
  }
  return (
    <>
      <p className="t2 s12">{"{value} is the reading and {trigger} the limit. A parameter is the one whose name is in the check's name, in braces: Battery {BATT_CAPACITY}."}</p>
      {list.length === 0 ? <p className="t2">No checks yet.</p> : (
        <div className="rows-box">
          <table className="rows" style={{ minWidth: 1010 }}>
            <colgroup><col /><col style={{ width: 130 }} /><col style={{ width: 180 }} /><col style={{ width: 108 }} /><col style={{ width: 76 }} /><col style={{ width: 104 }} /><col style={{ width: 104 }} /><col style={{ width: 128 }} /></colgroup>
            <thead><tr><th>Check</th><th>What it shows</th><th>Ticked when</th><th /><th>Limit</th><th>Ticked</th><th>Not ticked</th><th /></tr></thead>
            <tbody>{list.map((c, i) => <Rows key={i} check={c} readings={readings} onChange={(n) => change(i, n)} ends={<>
              <IconButton icon="up" label="Move it up" disabled={i === 0} onClick={() => move(i, -1)} />
              <IconButton icon="down" label="Move it down" disabled={i === list.length - 1} onClick={() => move(i, 1)} />
              <IconButton icon="x" label="Delete the check" onClick={() => save(list.filter((_, j) => j !== i))} />
            </>} />)}</tbody>
          </table>
        </div>
      )}
      <ListFooter list={checklist} add="Add a check" onAdd={() => save([...list, newCheck()])}><span className="t3 s12">{countOf(checklist, list.length)}</span></ListFooter>
    </>
  )
}
function Rows({ check, readings, onChange, ends }: { check: Check; readings: readonly Option<string>[]; onChange(c: Check): void; ends: ReactNode }) {
  const chain: Check[] = []
  for (let c: Check | undefined = check; c; c = c.and) chain.push(c)
  /** the check with its n-th condition replaced, or without it and those after it */
  const put = (n: number, to: Check | undefined) => {
    const next = chain.slice(0, n)
    const rest = to ? [to, ...chain.slice(n + 1)] : chain.slice(n + 1)
    onChange([...next, ...rest].reduceRight<Check | undefined>((and, c) => ({ ...c, and }), undefined)!)
  }
  const last = chain.length - 1
  return chain.map((c, n) => (
    <tr key={n} className={n ? 'and' : undefined}>
      {n ? <td className="t3" style={{ textAlign: 'right' }} colSpan={2}>and</td> : <>
        <td><Field onCard small width="100%" aria-label="Check" placeholder="What to check" value={c.description} onChange={(description) => put(0, { ...c, description })} /></td>
        <td><Field onCard small width="100%" aria-label="What it shows" value={c.text} onChange={(text) => put(0, { ...c, text })} /></td>
      </>}
      <ReadingCells name={c.name} condition={c.condition} limit={c.limit} options={readings} extra={extra} never="by hand" onChange={(x) => put(n, { ...c, ...x })} />
      {n ? <td colSpan={2} /> : <>
        <td><Combobox onCard small width="100%" label="Color when ticked" options={colors} value={c.trueColor} onChange={(trueColor) => put(0, { ...c, trueColor })} /></td>
        <td><Combobox onCard small width="100%" label="Color when not ticked" options={colors} value={c.falseColor} onChange={(falseColor) => put(0, { ...c, falseColor })} /></td>
      </>}
      <td><span className="ends">
        {n === last && c.condition !== 'NONE' && <Button size="small" variant="ghost" tip="Only when another reading is past a limit too" onClick={() => put(n, { ...c, and: newCheck() })}>And</Button>}
        {n ? <IconButton icon="x" label="Delete the condition" onClick={() => put(n, undefined)} /> : ends}
      </span></td>
    </tr>
  ))
}
