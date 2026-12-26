import { useMemo } from 'react'
import { create } from 'zustand'
import { isTicked, type Check, type Values } from '@tgcs/core/preflight/checklist.ts'
import { useAllFields, useParams, useSelectedKey, useUnits } from '../../stores/index.ts'
import { checklist } from '../../windows/checklist/index.tsx'
import { useStored } from '../../windows/checklist/stored.ts'

/** Ticked by hand, for each vehicle, until Clear Ticks or the app closes. */
export const useHand = create<{ ticked: ReadonlySet<string> }>(() => ({ ticked: new Set() }))

/** The checklist as it stands for the vehicle now. */
export function usePreflight() {
  const [list] = useStored(checklist)
  const fields = useAllFields(), params = useParams(), units = useUnits(), vehicle = useSelectedKey()
  const ticked = useHand((s) => s.ticked)
  const values = useMemo((): Values => ({ read: (n) => fields[n], param: (n) => params.get(n)?.value, units }), [fields, params, units])
  const key = (c: Check, i: number) => JSON.stringify([vehicle, i, c.description])
  const rows = list.map((c, i) => ({ c, key: key(c, i), byHand: c.condition === 'NONE', on: c.condition === 'NONE' ? ticked.has(key(c, i)) : isTicked(c, values) }))
  return { list, rows, values, done: rows.filter((r) => r.on).length, count: rows.length }
}
