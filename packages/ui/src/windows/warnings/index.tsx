import { defaultText, formatWarnings, newWarning, parseWarnings, warningColors, type Warning } from '@tpn/core/warnings/warnings.ts'
import { Button, Checkbox, Field, IconButton, NumberField, Select, type Option } from '../../components/index.ts'
import { useSetting } from '../../stores/index.ts'
import { ListFooter, ReadingCells, useReadings } from '../checklist/cells.tsx'
import { countOf, useStored, type StoredList } from '../checklist/stored.ts'

export const warningList: StoredList<Warning> = { file: 'warnings.xml', one: 'warning', many: 'warnings', parse: parseWarnings, format: formatWarnings, first: [] }


/** Warning Manager. TP Warnings/WarningsManager.cs. */
export default function WarningManager() {
  const [list, save] = useStored(warningList)
  const [speak, setSpeak] = useSetting('speechenable', false)
  const readings = useReadings(false)
  return (
    <>
      {list.length === 0 ? <p className="t2">No warnings yet. Add one to hear, say, that the battery is low or the vehicle is far away.</p> : (
        <div className="rows-box">
          <table className="rows" style={{ minWidth: 900 }}>
            <colgroup><col style={{ width: 210 }} /><col style={{ width: 108 }} /><col style={{ width: 76 }} /><col style={{ width: 136 }} /><col /><col style={{ width: 92 }} /><col style={{ width: 84 }} /></colgroup>
            <thead><tr><th>When</th><th /><th>Limit</th><th>Then</th><th>What it says, or the color</th><th>Again after</th><th /></tr></thead>
            <tbody>{list.map((w, i) => <Rows key={i} warning={w} readings={readings} onChange={(n) => save(n ? list.map((o, j) => (j === i ? n : o)) : list.filter((_, j) => j !== i))} />)}</tbody>
          </table>
        </div>
      )}
      <ListFooter list={warningList} add="Add a warning" onAdd={() => save([...list, newWarning()])}>
        <span className="t3 s12">{countOf(warningList, list.length)}</span>
        <Checkbox checked={speak} onChange={setSpeak} tip="Speech, as on CONFIG's Planner page. Without it they are only shown on the HUD">Speak them</Checkbox>
      </ListFooter>
    </>
  )
}
const actions: Option<Warning['type']>[] = [{ value: 'SpeakAndText', label: 'say it' }, { value: 'Coloring', label: 'color the reading' }]
const colors: Option<Warning['color']>[] = warningColors.map((c) => ({ value: c, label: c === 'NoColor' ? 'No color' : c, hint: c !== 'NoColor' && <i className="swatch" style={{ background: c.toLowerCase() }} /> }))
function Rows({ warning, readings, onChange }: { warning: Warning; readings: readonly Option<string>[]; onChange(w: Warning | undefined): void }) {
  const chain: Warning[] = []
  for (let w: Warning | undefined = warning; w; w = w.and) chain.push(w)
  const put = (n: number, to: Warning | undefined) =>
    onChange([...chain.slice(0, n), ...(to ? [to] : []), ...chain.slice(n + 1)].reduceRight<Warning | undefined>((and, w) => ({ ...w, and }), undefined))
  return chain.map((w, n) => {
    const says = w.type === 'SpeakAndText'
    return (
      <tr key={n} className={n ? 'and' : undefined}>
        <ReadingCells name={w.name} condition={w.condition} limit={w.limit} options={readings} never="never" onChange={(x) => put(n, { ...w, ...x })} />
        {n ? <td className="t3" colSpan={3}>too</td> : <>
          <td><Select onCard small width="100%" label="Then" options={actions} value={w.type} onChange={(type) => put(0, type === 'Coloring' ? { ...w, type, text: '', repeat: 0, color: w.color === 'NoColor' ? 'Red' : w.color } : { ...w, type, text: defaultText, repeat: 10, color: 'NoColor' })} /></td>
          <td>{says
            ? <Field onCard small width="100%" aria-label="What it says" data-tip="With {name}, {value} and {warning}, the limit" value={w.text} onChange={(text) => put(0, { ...w, text })} />
            : <Select onCard small width="100%" label="Color" options={colors} value={w.color} onChange={(color) => put(0, { ...w, color })} />}</td>
          <td>{says && <NumberField onCard small width="100%" aria-label="Again after" unit="s" min={0} max={3600} value={w.repeat} onChange={(s) => put(0, { ...w, repeat: Math.round(s) })} />}</td>
        </>}
        <td><span className="ends">
          {n === chain.length - 1 && chain[0]!.type === 'SpeakAndText' && <Button size="small" variant="ghost" tip="Only when another reading is past a limit too" onClick={() => put(n, { ...w, and: { ...newWarning(), repeat: 0 } })}>And</Button>}
          <IconButton icon="x" label={n ? 'Delete the condition' : 'Delete the warning'} onClick={() => (n ? put(n, undefined) : onChange(undefined))} />
        </span></td>
      </tr>
    )
  })
}
