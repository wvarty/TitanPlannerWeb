/**
 * The open parameter tables: what was changed in each and not written yet, kept while its page is left. One for each place
 * a table shows and each vehicle, so that one vehicle's changes never go to another, as TP's do.
 */
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import type { VehicleInfo, VehicleKey } from '@tgcs/core/api/link.ts'
import type { ParamMeta } from '@tgcs/core/params/metadata.ts'
import { ParamList, type Param } from '@tgcs/core/params/param.ts'
import { ParamTable } from '@tgcs/core/params/table.ts'
import { useLinks, useParams, useSelectedVehicle, useVehicles } from '../stores/index.ts'
import { useFavorites } from './favorites.ts'
import { useMeta } from './meta.ts'

export class OpenTable {
  readonly list = new ParamList()
  readonly table: ParamTable
  /** grows with every change of what it shows */
  version = 0
  /** Write Params is at work */
  writing = false
  #from: ReadonlyMap<string, Param> | undefined
  #meta: (name: string) => ParamMeta | undefined = () => undefined
  readonly #listeners = new Set<() => void>()

  constructor() {
    this.table = new ParamTable(this.list, (name) => this.#meta(name))
    this.table.onChange(() => this.changed())
  }
  readonly subscribe = (cb: () => void): (() => void) => {
    this.#listeners.add(cb)
    return () => void this.#listeners.delete(cb)
  }
  changed(): void {
    this.version++
    for (const cb of this.#listeners) cb()
  }
  setMeta(meta: (name: string) => ParamMeta | undefined): void {
    if (this.#meta === meta) return
    this.#meta = meta
    this.changed()
  }
  /** The vehicle's parameters as they are now. */
  setParams(params: ReadonlyMap<string, Param>): void {
    if (this.#from === params) return
    this.#from = params
    this.list.replaceAll(params.values(), params.size)
    this.table.refreshed()
  }
  setFavorites(names: ReadonlySet<string>): void {
    for (const n of this.table.favorites) if (!names.has(n)) this.table.setFavorite(n, false)
    for (const n of names) if (!this.table.favorites.has(n)) this.table.setFavorite(n, true)
  }
  setWriting(on: boolean): void {
    this.writing = on
    this.changed()
  }
}

const open = new Map<string, { vehicle: VehicleKey | undefined; table: OpenTable }>()
function tableFor(place: string, vehicle: VehicleKey | undefined): OpenTable {
  const id = `${place} ${vehicle ?? ''}`
  let o = open.get(id)
  if (!o) open.set(id, (o = { vehicle, table: new OpenTable() }))
  return o.table
}
useVehicles.subscribe(({ vehicles }) => {
  for (const [id, { vehicle }] of open) if (vehicle !== undefined && !(vehicle in vehicles)) open.delete(id)
})

/** The table of a place for the selected vehicle; with none, the one a file is opened in. */
export function useOpenTable(place: string): OpenTable {
  const vehicle = useSelectedVehicle()
  const params = useParams()
  const meta = useMeta()
  const favorites = useFavorites()
  const t = tableFor(place, vehicle?.key)
  useSyncExternalStore(t.subscribe, () => t.version)
  useLayoutEffect(() => t.setMeta(meta), [t, meta])
  useLayoutEffect(() => {
    if (vehicle) t.setParams(params)
  }, [t, vehicle, params])
  useEffect(() => t.setFavorites(favorites), [t, favorites])
  return t
}

/** Whether a vehicle can be written to: its link is open, and is neither a log nor one that only reads. */
export const isOnline = (v: VehicleInfo | undefined): v is VehicleInfo => {
  const link = v && useLinks.getState().links[v.linkId]
  return link?.state === 'open' && !link.readOnly
}
export function useOnline(v: VehicleInfo | undefined): boolean {
  return useLinks((s) => v !== undefined && s.links[v.linkId]?.state === 'open' && !s.links[v.linkId]?.readOnly)
}
