import { useState, type ReactNode } from 'react'
import type { Choice } from '@tgcs/core/params/choices.ts'
import { isBitSet, toggleBit } from '@tgcs/core/params/choices.ts'
import { kindOf, limitsOf, unitOf, type ShownRow } from '@tgcs/core/tuning/changes.ts'
import { Button, Checkbox, confirm, cx, Icon, NumberField, Popover, Select } from '../../../components/index.ts'
import { useShortcut } from '../../../shell/shortcuts.ts'
import type { Waiting } from './use-changes.ts'

/** A set of bits in the room of a list: what is set, and a tick for each once it is opened. */
export function BitsField({ value, type, bits, label, changed, width, onChange }: { value: number; type: number; bits: readonly Choice[]; label: string; changed?: boolean; width?: number | string; onChange(value: number): void }) {
  const [anchor, setAnchor] = useState<Element>()
  const on = bits.filter((b) => isBitSet(value, b.value)).map((b) => b.name)
  const text = on.length === 0 ? 'None' : on.join(', ')
  return (
    <>
      <button type="button" className={cx('fld d bits-fld', changed && 'changed', anchor && 'open')} style={{ width }} aria-haspopup="dialog" aria-expanded={anchor !== undefined} aria-label={`${label}: ${text}`} data-tip={on.length > 1 ? text : undefined}
        onClick={(e) => setAnchor(anchor ? undefined : e.currentTarget)}><span className="el v">{text}</span><Icon name="down" size={14} /></button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(undefined)} role="dialog" label={label} className="menu bits" fit>
          {bits.map((b) => <Checkbox key={b.value} checked={isBitSet(value, b.value)} onChange={() => onChange(toggleBit(value, b.value, type))}>{b.name}</Checkbox>)}
        </Popover>
      )}
    </>
  )
}

const trim = (x: number) => Number(x.toPrecision(7))
/** A row's input: a number, a list, bits or a tick, by what its documentation says. */
export function RowInput({ shown, waiting: w, locked, label, onFocus, big }: { shown: ShownRow; waiting: Waiting; locked?: boolean; label: string; onFocus?: () => void; big?: boolean }) {
  const { param: { name, type }, scale } = shown
  const meta = w.meta(name), kind = kindOf(shown, meta), value = w.value(name) ?? 0, changed = w.changes.has(name)
  const set = (v: number) => w.set([[name, v]], locked)
  if (kind.kind === 'tick') return <Checkbox checked={Math.fround(value) === kind.on} label={label} onChange={(c) => set(c ? kind.on : kind.off)} />
  if (kind.kind === 'bits') return <BitsField value={value} type={type} bits={kind.all} label={label} changed={changed} width="100%" onChange={set} />
  if (kind.kind === 'options') {
    const now = Math.round(value)
    const options = kind.all.map((c) => ({ value: c.value, label: c.name, hint: c.value }))
    return <Select label={label} value={now} onCard changed={changed} width="100%" onChange={set} options={options.some((o) => o.value === now) ? options : [...options, { value: now, label: `${now}`, hint: now }]} />
  }
  const { min, max, step } = limitsOf(shown, meta), unit = unitOf(shown, meta)
  return (
    <NumberField value={trim(value / scale)} onCard changed={changed} width="100%" unit={unit || undefined} min={min} max={max} step={step} outOfRange="mark" aria-label={label} onFocus={onFocus}
      className={big ? 'bigf' : undefined} steppers={big ?? false} onChange={(v) => void (async () => {
        const out = (min !== undefined && v < min) || (max !== undefined && v > max)
        if (out && !(await confirm({ title: 'Out of range', text: `${name} Value out of range\nDo you want to accept the new value?`, action: 'Yes', cancel: 'No' }))) return
        set(trim(v * scale))
      })()} />
  )
}

/** The bar at the foot: Write Params first, then Refresh, the page's own, and how it stands. */
export function Foot({ waiting: w, onWrite, onRefresh, note, children }: { waiting: Waiting; onWrite(): void; onRefresh(): void; note?: string | undefined; children?: ReactNode }) {
  useShortcut('Ctrl+S', 'Write the changed parameters', () => {
    // what is still being typed counts
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setTimeout(onWrite)
  })
  const { text, tone } = w.state
  return (
    <div className="tn-foot">
      <Button variant="danger" onClick={onWrite} disabled={w.changes.size === 0 || w.busy} tip="Send the changes to the vehicle">Write Params</Button>
      <Button onClick={onRefresh} disabled={w.busy}>Refresh</Button>
      {children}
      <span className={cx('b el', tone === 'changed' ? 'gn' : tone === 'wrong' ? 'rd' : 't2')} role="status">{text}</span>
      {note !== undefined && <span className="yl el">{note}</span>}
    </div>
  )
}
