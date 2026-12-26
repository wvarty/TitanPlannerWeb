import { useMemo, useState } from 'react'
import type { OsdSlot, OsdSlotChange } from '@tgcs/core/api/osd.ts'
import { SLOT_TYPES } from '@tgcs/core/osd/describe.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { Button, Combobox, Dialog, NumberField, Select, showMessage } from '../../../components/index.ts'
import { link } from '../../../stores/index.ts'

const types = SLOT_TYPES.map((label, value) => ({ value: value as number, label }))
/** Which parameters screens 5 and 6 show. TP OsdTuningSlotProvider.cs and its form. */
export function Slots({ vehicle, slots, params, value, onDone, onClose }: {
  vehicle: string; slots: readonly OsdSlot[]; params: ReadonlyMap<string, Param>; value(name: string): number | undefined; onDone(): void; onClose(): void
}) {
  const first = (s: OsdSlot): OsdSlotChange => {
    const of = (what: string, otherwise: number) => value(`OSD${s.screen}_PARAM${s.index}_${what}`) ?? otherwise
    return { screen: s.screen, index: s.index, name: s.name, type: of('TYPE', 0), min: of('MIN', 0), max: of('MAX', 1), increment: of('INCR', 0.001) }
  }
  const [rows, setRows] = useState(() => slots.map(first))
  const [at, setAt] = useState<string>()
  const changed = rows.filter((r, i) => r.name !== '' && JSON.stringify(r) !== JSON.stringify(first(slots[i]!)))
  const bad = changed.find((r) => !params.has(r.name))
  const names = useMemo(() => [...params.keys()].map((name) => ({ value: name, label: name })), [params])
  const set = (i: number, change: Partial<OsdSlotChange>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...change } : r)))
  const write = async () => {
    setAt('Setting OSD Params')
    try {
      const results = await link.call('osd.setSlots', { vehicle, slots: changed }, { onProgress: (p) => setAt(p.text) })
      const wrong = results.filter((r) => !r.ok)
      if (wrong.length > 0) void showMessage('Error', wrong.map((r) => `Screen ${r.screen} Slot ${r.index}: Update Failed${r.error ? ` (${r.error})` : ''}`).join('\n'))
      onDone()
    } catch (e) {
      void showMessage('Error', e instanceof Error ? e.message : String(e))
    }
    setAt(undefined)
  }
  return (
    <Dialog title="Screen 5 and 6 Parameters" width={860} onClose={at === undefined ? onClose : () => undefined} footer={<>
      <Button variant="danger" busy={at !== undefined} disabled={changed.length === 0 || bad !== undefined} onClick={() => void write()}>Write and Refresh</Button>
      <Button onClick={onClose} disabled={at !== undefined}>Close</Button>
      <span className="grow t2" role="status">{at ?? (bad ? `The vehicle has no ${bad.name}` : changed.length > 0 ? `${changed.length} changed` : '')}</span>
    </>}>
      <p className="t2">Each of the two screens has nine places for a parameter, to change it with the sticks.</p>
      <div className="osd-slots">
        {['Slot', 'Parameter', 'Type', 'Least', 'Most', 'Step'].map((h) => <span key={h} className="cap">{h}</span>)}
        {rows.map((r, i) => {
          const label = `Screen ${r.screen} slot ${r.index}`, fixed = r.type !== 0
          return [
            <span key={`${label}s`} className="n">{r.screen}, {r.index}</span>,
            <Combobox key={`${label}p`} label={`${label} parameter`} value={r.name} options={names} width="100%" onChange={(name) => set(i, { name: name.toUpperCase() })} />,
            <Select key={`${label}t`} label={`${label} type`} value={r.type} options={types} width="100%" onChange={(type) => set(i, { type })} />,
            <NumberField key={`${label}a`} aria-label={`${label} least`} value={r.min} disabled={fixed} width="100%" onChange={(min) => set(i, { min })} />,
            <NumberField key={`${label}b`} aria-label={`${label} most`} value={r.max} disabled={fixed} width="100%" onChange={(max) => set(i, { max })} />,
            <NumberField key={`${label}c`} aria-label={`${label} step`} value={r.increment} disabled={fixed} width="100%" onChange={(increment) => set(i, { increment })} />,
          ]
        })}
      </div>
    </Dialog>
  )
}
