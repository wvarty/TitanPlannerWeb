import './params.css'
import { useState } from 'react'
import { formatParam, type ParamDifference } from '@tgcs/core/params/files.ts'
import { Button, Dialog, Tick, VirtualTable, type Column } from '../components/index.ts'
import { ask } from '../components/dialogs.tsx'

const ROW = 34
function CompareDialog({ file, total, differences, onAnswer }: { file: string; total: number; differences: readonly ParamDifference[]; onAnswer(a: ParamDifference[] | null): void }) {
  // all ticked, as TP has them
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const toggle = (d: ParamDifference) => {
    const next = new Set(off)
    if (!next.delete(d.name)) next.add(d.name)
    setOff(next)
  }
  const [selected, select] = useState<string>()
  const columns: Column<ParamDifference>[] = [
    { id: 'use', header: '', width: 26, render: (d) => <button type="button" role="checkbox" className="tick" tabIndex={-1} aria-checked={!off.has(d.name)} aria-label={`Use ${d.name}`} onClick={() => toggle(d)}><Tick on={!off.has(d.name)} /></button> },
    { id: 'name', header: 'Parameter', width: 220, grow: true, render: (d) => <span className="id">{d.name}</span>, sort: (d) => d.name },
    { id: 'value', header: 'On the vehicle', width: 150, align: 'right', render: (d) => <span className="n s14">{formatParam(d.value)}</span>, sort: (d) => d.value },
    { id: 'new', header: 'In the file', width: 150, align: 'right', render: (d) => <span className="n s14 gn">{formatParam(d.newValue)}</span>, sort: (d) => d.newValue },
  ]
  const ticked = differences.length - off.size
  return (
    <Dialog
      title="Compare Parameters" subtitle={`${file}, ${differences.length.toLocaleString('en')} of ${total.toLocaleString('en')} differ`} width={760} onClose={() => onAnswer(null)}
      footer={<>
        <Button variant="primary" data-autofocus disabled={ticked === 0} onClick={() => onAnswer(differences.filter((d) => !off.has(d.name)))}>Continue</Button>
        <Button onClick={() => onAnswer(null)}>Cancel</Button>
        <span className="grow" />
        <span className="t2 s12">{ticked.toLocaleString('en')} ticked</span>
        <Button disabled={off.size === 0} onClick={() => setOff(new Set())}>Check All</Button>
        <Button disabled={ticked === 0} onClick={() => setOff(new Set(differences.map((d) => d.name)))}>Uncheck All</Button>
      </>}
    >
      <div className="tb param-compare" style={{ height: Math.min(440, 30 + ROW * Math.max(differences.length, 3) + 2) }}>
        <VirtualTable
          rows={differences} columns={columns} rowKey={(d) => d.name} label="Parameters that differ" rowHeight={ROW} selected={selected} onSelect={(d) => select(d.name)}
          onActivate={toggle} rowClass={(d) => (off.has(d.name) ? 'off' : undefined)} empty={<p className="none t2">Nothing differs</p>}
        />
      </div>
    </Dialog>
  )
}
/** The parameters of a file that differ, to pick from: the ones that were left ticked, or null. TP Controls/paramcompare.cs. */
export const pickDifferences = (file: string, total: number, differences: readonly ParamDifference[]): Promise<ParamDifference[] | null> =>
  ask((done) => <CompareDialog file={file} total={total} differences={differences} onAnswer={done} />)
