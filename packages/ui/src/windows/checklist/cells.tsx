import './lists.css'
import { useMemo, type ReactNode } from 'react'
import { fieldInfo, nameAndUnit, stringCompareTo } from '@tgcs/core/state/field-info.ts'
import { comparisons, readingNames, type ConditionType } from '@tgcs/core/warnings/conditions.ts'
import { Button, Combobox, NumberField, Select, type Option } from '../../components/index.ts'
import { useSettingsFrom, useUnits } from '../../stores/index.ts'
import { exportList, importList, type StoredList } from './stored.ts'

/** Custom fields by the vehicle's names for them. */
export function useCustomNames(): ReadonlyMap<string, string> {
  const kept = useSettingsFrom('customfield')
  return useMemo(() => new Map(Object.entries(kept).map(([k, v]) => [k, v.toUpperCase()])), [kept])
}
/** What can be looked at, by what it is called; its name in TP's files is found too. `text`: words as well as numbers. */
export function useReadings(text: boolean): Option<string>[] {
  const units = useUnits(), custom = useCustomNames()
  return useMemo(() => (text ? Object.keys(fieldInfo).filter((n) => fieldInfo[n]!.type !== 'object') : [...readingNames])
    .filter((n) => !n.startsWith('customfield') || custom.has(n))
    .map((n) => ({ value: n, label: nameAndUnit(n, units, custom), hint: n }))
    .sort((a, b) => stringCompareTo(a.label, b.label) || stringCompareTo(a.value, b.value)), [text, units, custom])
}
/** TP ReadingCells.cs: the reading, how it compares and with what. `never`: what NONE is called here. */
export function ReadingCells({ name, condition, limit, options, never, extra = [], onChange }: {
  name: string; condition: ConditionType; limit: number; options: readonly Option<string>[]; never: string; extra?: readonly Option<string>[]
  onChange(change: { name?: string; condition?: ConditionType; limit?: number }): void
}) {
  // one from an older file stays until another is picked
  const all = [...extra, ...options], list = all.some((o) => o.value === name) ? all : [{ value: name, label: name }, ...all]
  return (
    <>
      <td><Combobox onCard small label="Reading" options={list} value={name} width="100%" onChange={(n) => onChange({ name: n })} /></td>
      <td><Select onCard small label="Comparison" width="100%" value={condition} options={[...comparisons.map((c) => ({ value: c.type as ConditionType, label: c.text })), { value: 'NONE' as ConditionType, label: never }]} onChange={(c) => onChange({ condition: c })} /></td>
      <td>{condition !== 'NONE' && <NumberField onCard small aria-label="Limit" width="100%" value={limit} min={-99999} max={99999} onChange={(l) => onChange({ limit: Math.round(l * 100) / 100 })} />}</td>
    </>
  )
}
export function ListFooter<T>({ list, add, onAdd, children }: { list: StoredList<T>; add: string; onAdd(): void; children?: ReactNode }) {
  return (
    <div className="fx g8 wrap">
      <Button onClick={onAdd}>{add}</Button>
      <span className="grow" />
      {children}
      <Button variant="ghost" size="small" tip={`Reads a ${list.file}, such as Titan Planner's`} onClick={() => void importList(list)}>Import…</Button>
      <Button variant="ghost" size="small" onClick={() => void exportList(list)}>Export…</Button>
    </div>
  )
}
