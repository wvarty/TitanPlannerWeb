import type { PlanEntry } from '../plan/context.ts'
import type { MapMenuItem } from '@tgcs/plugins'
import { added, press, type Held } from './store.ts'

/** Insert > Advanced on the PLAN screen. An item's own menu is listed after it, "Name: part". */
export const pluginPlanEntries = (): PlanEntry[] => added('planMenu').flatMap((c) => {
  const flat = (m: Held<MapMenuItem>, before: string): PlanEntry[] => m.items ? m.items.flatMap((i) => flat(i, `${before}${m.label}: `))
    : [{ id: `plugin:${c.plugin}:${before}${m.label}`, label: before + m.label, in: ['advanced'], run: (_, at) => { press(c, m.onSelect, { lat: at.lat, lng: at.lng }) } }]
  return flat(c.value as Held<MapMenuItem>, '')
})
