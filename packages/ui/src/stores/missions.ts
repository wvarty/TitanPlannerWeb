import { useEffect } from 'react'
import { create } from 'zustand'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import type { MissionItem, MissionType } from '@tgcs/core/mission/item.ts'
import { link } from './clients.ts'
import { useSelectedKey, useVehicles } from './vehicles.ts'

/** An item and its sequence number on the vehicle; a mission's 0 is home. */
export interface KnownItem { seq: number; item: MissionItem }
const none: readonly KnownItem[] = []
const useStore = create<{ items: Record<string, readonly KnownItem[]> }>(() => ({ items: {} }))
const id = (key: VehicleKey, type: number) => `${key} ${type}`
/** the newest question for each: an older answer that comes late is dropped */
const asked = new Map<string, number>()
let following = false

async function load(key: VehicleKey, type: MissionType): Promise<void> {
  const k = id(key, type), n = (asked.get(k) ?? 0) + 1
  asked.set(k, n)
  const items = await link.call('mission.items', { vehicle: key, type })
  if (asked.get(k) === n) useStore.setState((s) => ({ items: { ...s.items, [k]: items } }))
}
function follow(): void {
  if (following) return
  following = true
  link.on('mission', ({ key, type }) => {
    // only what someone looks at is kept
    if (asked.has(id(key, type))) load(key, type as MissionType).catch(console.error)
  })
  useVehicles.subscribe((s, before) => {
    for (const key of Object.keys(before.vehicles)) if (!(key in s.vehicles)) for (const type of [0, 1, 2]) {
      asked.delete(id(key, type))
      useStore.setState((x) => ({ items: Object.fromEntries(Object.entries(x.items).filter(([k]) => k !== id(key, type))) }))
    }
  })
}
/** The vehicle's mission (0), fence (1) or rally points (2) as last read, written or heard. It asks the vehicle for nothing. */
export function useItems(type: MissionType, vehicle?: VehicleKey): readonly KnownItem[] {
  const selected = useSelectedKey()
  const key = vehicle ?? selected
  useEffect(() => {
    follow()
    if (key !== undefined) load(key, type).catch(console.error)
  }, [key, type])
  return useStore((s) => (key === undefined ? none : s.items[id(key, type)] ?? none))
}
