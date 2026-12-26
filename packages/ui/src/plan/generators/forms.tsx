/** The questions TP asks one after the other, in one window. */
import { useState } from 'react'
import { canWrite } from '@tgcs/core/grid/circles.ts'
import type { Unit } from '@tgcs/core/util/units.ts'
import { Button, Dialog, Field, Labeled, Select, showMessage } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { NumberCell } from '../survey/cells.tsx'

export interface Ask {
  name: string
  value: number
  unit?: string | Unit
  min: number
  max: number
  decimals?: number
  hint?: string
  /** Not a number but one of these */
  choices?: { value: number; label: string }[]
}
export type Answers<K extends string> = Record<K, number>
/** SI in and out. `make` adds the rows; what it throws is shown and the window stays. */
export function askNumbers<K extends string>(title: string, asks: Record<K, Ask>, make: (a: Answers<K> & { text: string }) => void, words?: { label: string }): Promise<void> {
  return ask<void>((done) => <Form title={title} asks={asks} make={make as (a: Record<string, number> & { text: string }) => void} words={words} done={() => { done() }} />)
}
function Form({ title, asks, make, words, done }: { title: string; asks: Record<string, Ask>; make(a: Record<string, number> & { text: string }): void; words: { label: string } | undefined; done(): void }) {
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries(Object.entries(asks).map(([k, a]) => [k, a.value])))
  const [text, setText] = useState('')
  const go = () => {
    try {
      make({ ...values, text } as Record<string, number> & { text: string })
      done()
    } catch (e) {
      void showMessage(title, e instanceof Error ? e.message : String(e))
    }
  }
  const unwritten = words && text !== '' && !canWrite(text)
  return (
    <Dialog title={title} width={380} onClose={done} footer={<><Button variant="primary" disabled={words !== undefined && (text.trim() === '' || unwritten === true)} onClick={go}>Add to Mission</Button><Button onClick={done}>Cancel</Button></>}>
      {words && <Labeled label={words.label} error={unwritten ? 'There is no letter for one of these' : undefined}><Field value={text} onChange={setText} onCard data-autofocus /></Labeled>}
      {Object.entries(asks).map(([key, a]) => {
        const set = (v: number) => { setValues((all) => ({ ...all, [key]: v })) }
        return a.choices
          ? <div className="kv" key={key}><span className="k">{a.name}</span><Select label={a.name} value={values[key]} options={a.choices} onChange={set} onCard width={176} /></div>
          : <NumberCell key={key} name={a.name} value={values[key] ?? a.value} onChange={set} min={a.min} max={a.max} decimals={a.decimals ?? 0} {...(a.unit !== undefined && { unit: a.unit })} hint={a.hint} />
      })}
    </Dialog>
  )
}
