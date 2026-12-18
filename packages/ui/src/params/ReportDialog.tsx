import './params.css'
import { useState } from 'react'
import { Button, Checkbox, Dialog } from '../components/index.ts'
import { ask } from '../components/dialogs.tsx'
import type { Section } from './report.ts'

export interface ReportAnswer {
  /** the second button was pressed, not OK */
  second: boolean
  /** by section: whether its choice was ticked */
  chosen: boolean[]
}
function ReportDialog({ title, message, sections, second, onAnswer }: { title: string; message: string; sections: readonly Section[]; second: string | undefined; onAnswer(a: ReportAnswer | undefined): void }) {
  const [chosen, setChosen] = useState(() => sections.map(() => true))
  const answer = (other: boolean) => onAnswer({ second: other, chosen })
  return (
    <Dialog
      title={title} width={560} onClose={() => onAnswer(undefined)}
      footer={<>
        <Button variant="primary" data-autofocus onClick={() => answer(false)}>OK</Button>
        {second !== undefined && <Button onClick={() => answer(true)}>{second}</Button>}
      </>}
    >
      <div className="col g12 param-report">
        {message !== '' && <p>{message}</p>}
        {sections.map((s, i) => s.rows.length > 0 && (
          <section key={s.title} className="col g6" aria-label={s.title}>
            <h3 className="h3">{`${s.title} (${s.rows.length.toLocaleString('en')})`}</h3>
            {s.choice !== undefined && <Checkbox checked={chosen[i] ?? true} onChange={(on) => setChosen(chosen.map((c, j) => (j === i ? on : c)))}>{s.choice}</Checkbox>}
            {s.note !== undefined && <p className="t2 s12">{s.note}</p>}
            <div className="tb list sel-text">
              <table aria-label={s.title}>
                <thead><tr>{s.columns.map((c, j) => <th key={c} scope="col" className={j > 0 && c !== 'Why' ? 'r' : undefined}>{c}</th>)}</tr></thead>
                <tbody>{s.rows.map((r) => <tr key={r[0]}>{r.map((c, j) => <td key={j} className={j === 0 ? 'id' : s.columns[j] === 'Why' ? undefined : 'n r'}>{c}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
/** One window with a table for each thing to say or to decide. Undefined when it was closed without a button. TP Controls/ParamReportDialog.cs. */
export const showReport = (title: string, message: string, sections: readonly Section[], second?: string): Promise<ReportAnswer | undefined> =>
  ask((done) => <ReportDialog title={title} message={message} sections={sections} second={second} onAnswer={done} />)
