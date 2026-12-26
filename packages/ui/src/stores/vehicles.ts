import { useMemo } from 'react'
import { create } from 'zustand'
import type { FastState, LinkInfo, StatusMessage, VehicleInfo, VehicleKey } from '@tgcs/core/api/link.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { MAV_COMPONENT, MAV_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'
import { toast } from '../components/toasts.ts'
import { link } from './clients.ts'

/** The mirror of what the link host knows. Nothing here is written by the interface. */
export const useLinks = create<{ links: Record<string, LinkInfo> }>(() => ({ links: {} }))
export const useVehicles = create<{
  vehicles: Record<VehicleKey, VehicleInfo>
  /** the one commands go to */
  selected: VehicleKey | undefined
}>(() => ({ vehicles: {}, selected: undefined }))
type Fields = Record<string, unknown>
const useStates = create<{ states: Record<VehicleKey, Fields> }>(() => ({ states: {} }))
const useMessageStore = create<{ messages: Record<VehicleKey, readonly StatusMessage[]> }>(() => ({ messages: {} }))
const useParamStore = create<{ params: Record<VehicleKey, ReadonlyMap<string, Param>> }>(() => ({ params: {} }))

const nothing: Fields = {}
const noMessages: readonly StatusMessage[] = []
const noParams: ReadonlyMap<string, Param> = new Map()
const keptMessages = 1000

export const useSelectedKey = (): VehicleKey | undefined => useVehicles((s) => s.selected)
export const useSelectedVehicle = (): VehicleInfo | undefined => useVehicles((s) => (s.selected === undefined ? undefined : s.vehicles[s.selected]))
export const useLinkList = (): LinkInfo[] => {
  const links = useLinks((s) => s.links)
  return useMemo(() => Object.values(links), [links])
}
export const useVehicleList = (): VehicleInfo[] => {
  const vehicles = useVehicles((s) => s.vehicles)
  return useMemo(() => Object.values(vehicles).sort((a, b) => a.sysid - b.sysid || a.compid - b.compid), [vehicles])
}

/**
 * One field of CurrentState, by TP's name, in SI units. The component renders again only when this field changes.
 * The selected vehicle's, unless another is named.
 */
export function useField<T = number>(name: string): T | undefined
export function useField<T>(name: string, fallback: T, vehicle?: VehicleKey): T
export function useField<T>(name: string, fallback?: T, vehicle?: VehicleKey): T | undefined {
  const selected = useSelectedKey()
  const key = vehicle ?? selected
  return useStates((s) => ((key === undefined ? nothing : s.states[key] ?? nothing)[name] as T | undefined) ?? fallback)
}
/** Every field, for a page that lists them (Status). It renders again with every change. */
export function useAllFields(vehicle?: VehicleKey): Readonly<Fields> {
  const selected = useSelectedKey()
  const key = vehicle ?? selected
  return useStates((s) => (key === undefined ? nothing : s.states[key] ?? nothing))
}
/** A field now, for an event handler. */
export const readField = <T = number>(name: string, vehicle = useVehicles.getState().selected): T | undefined =>
  (vehicle === undefined ? undefined : (useStates.getState().states[vehicle]?.[name] as T | undefined))
/** The height above home in meters, whatever Alt AMSL shows (core aboveHome). */
export const readAboveHome = (vehicle: VehicleKey): number => (readField('alt', vehicle) ?? 0) + (readField('altoffsethome', vehicle) ?? 0)
/** Every field now. */
export const readFields = (vehicle: VehicleKey): Readonly<Fields> => useStates.getState().states[vehicle] ?? nothing
export const onFields = (cb: () => void): (() => void) => useStates.subscribe(cb)

/** Oldest first. */
export function useMessages(vehicle?: VehicleKey): readonly StatusMessage[] {
  const selected = useSelectedKey()
  const key = vehicle ?? selected
  return useMessageStore((s) => (key === undefined ? noMessages : s.messages[key] ?? noMessages))
}
export const readMessages = (vehicle: VehicleKey): readonly StatusMessage[] => useMessageStore.getState().messages[vehicle] ?? noMessages

/** The vehicle's parameters as they are on it, by name. */
export function useParams(vehicle?: VehicleKey): ReadonlyMap<string, Param> {
  const selected = useSelectedKey()
  const key = vehicle ?? selected
  return useParamStore((s) => (key === undefined ? noParams : s.params[key] ?? noParams))
}
export function useParam(name: string, vehicle?: VehicleKey): Param | undefined {
  const selected = useSelectedKey()
  const key = vehicle ?? selected
  return useParamStore((s) => (key === undefined ? undefined : s.params[key]?.get(name)))
}

/** How many parameters of a vehicle are known now. */
export const readParamCount = (vehicle: VehicleKey): number => useParamStore.getState().params[vehicle]?.size ?? 0
/** A parameter now, for an event handler or a drawing. */
export const readParam = (name: string, vehicle = useVehicles.getState().selected): Param | undefined =>
  (vehicle === undefined ? undefined : useParamStore.getState().params[vehicle]?.get(name))

const fast = new Map<VehicleKey, { current: FastState | undefined }>()
/**
 * The latest attitude, position and speeds, outside React: read `.current` inside requestAnimationFrame. The same
 * object for a vehicle every time, so it can be kept.
 */
export function fastRef(vehicle: VehicleKey): { readonly current: FastState | undefined } {
  let ref = fast.get(vehicle)
  if (!ref) fast.set(vehicle, (ref = { current: undefined }))
  return ref
}

const names = <T extends Record<string, number>>(e: T) => new Map(Object.entries(e).map(([k, v]) => [v, k]))
const typeNames = names(MAV_TYPE)
const componentNames = names(MAV_COMPONENT)
const sentence = (s: string) => {
  const t = s.replaceAll('_', ' ').toLowerCase()
  return t.charAt(0).toUpperCase() + t.slice(1)
}
/** TP ConnectionControl.cmb_sysid_Format: an autopilot by its airframe, anything else by its component. */
export function vehicleName(v: VehicleInfo): string {
  if (v.canNode) return `${v.compid} ${v.versionString}`
  if (v.radio) return `TitanLRS ${v.radio}`
  return sentence(v.compid === 1 ? typeNames.get(v.type) ?? `Type ${v.type}` : componentNames.get(v.compid)?.replace(/^(MAV_)?COMP_ID_/, '') ?? `Component ${v.compid}`)
}
const wings = new Set<number>([MAV_TYPE.FIXED_WING, MAV_TYPE.VTOL_TAILSITTER_DUOROTOR, MAV_TYPE.VTOL_TAILSITTER_QUADROTOR, MAV_TYPE.VTOL_TILTROTOR])
export const isPlane = (v: VehicleInfo): boolean => wings.has(v.type)

// The selection is the interface's, and every window has the same one. The link host has no event for it, so the windows
// tell each other; a reloaded window remembers its own.
const peers = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('tgcs:selected')
const remembered = 'tgcs:selected'
function setSelected(key: VehicleKey | undefined): void {
  useVehicles.setState({ selected: key })
  if (key === undefined) sessionStorage.removeItem(remembered)
  else sessionStorage.setItem(remembered, key)
}
/** Makes a vehicle the one commands go to, in every window. */
export async function selectVehicle(key: VehicleKey): Promise<void> {
  await link.call('vehicle.select', { vehicle: key })
  setSelected(key)
  peers?.postMessage(key)
}
/**
 * The first vehicle to appear is the selected one, and so is the only one left when the person has taken the selected one's
 * link away. Later ones are not: otherwise only a person moves the commands to another aircraft, or a connect away from one
 * that is left behind (connect.ts).
 * A TitanLRS radio is not chosen here, as it starts before the aircraft; the connect chooses it when it is all there is.
 * @returns the one it chose
 */
export function selectIfNone(): VehicleInfo | undefined {
  const { selected, vehicles } = useVehicles.getState()
  const list = Object.values(vehicles).filter((v) => !v.canNode && !v.radio)
  const first = list.find((v) => v.compid === 1) ?? list[0]
  if (selected !== undefined || !first || new Set(list.map((v) => v.sysid + v.linkId)).size !== 1) return undefined
  selectVehicle(first.key).catch(console.error)
  return first
}

async function loadParams(key: VehicleKey): Promise<void> {
  const list = await link.call('params.list', { vehicle: key })
  useParamStore.setState((s) => ({ params: { ...s.params, [key]: new Map(list.map((p) => [p.name, p])) } }))
}
async function loadVehicle(v: VehicleInfo): Promise<void> {
  // the events that arrive meanwhile are newer than the answer
  const [state, messages] = await Promise.all([link.call('vehicle.state', { vehicle: v.key }), link.call('vehicle.messages', { vehicle: v.key }), loadParams(v.key)])
  useStates.setState((s) => ({ states: { ...s.states, [v.key]: { ...state, ...s.states[v.key] } } }))
  useMessageStore.setState((s) => {
    const since = s.messages[v.key] ?? noMessages
    const old = since[0] ? messages.filter((m) => m.time < since[0]!.time) : messages
    return { messages: { ...s.messages, [v.key]: [...old, ...since].slice(-keptMessages) } }
  })
}
/** Whether it is a new one. */
function addVehicle(v: VehicleInfo): boolean {
  const known = v.key in useVehicles.getState().vehicles
  useVehicles.setState((s) => ({ vehicles: { ...s.vehicles, [v.key]: v } }))
  if (!known) loadVehicle(v).catch(console.error)
  return !known
}
const without = <T>(map: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _, ...rest } = map
  return rest
}
function clear(): void {
  useLinks.setState({ links: {} })
  useVehicles.setState({ vehicles: {}, selected: undefined })
  useStates.setState({ states: {} })
  useMessageStore.setState({ messages: {} })
  useParamStore.setState({ params: {} })
  fast.clear()
}

/** Starts the mirror. Called once, by the app. */
export function followLinkHost(): void {
  let next: ReturnType<typeof setTimeout> | undefined
  link.on('link', (l) => {
    useLinks.setState((s) => ({ links: { ...s.links, [l.id]: l } }))
    // a log stopped with a live aircraft there gives way to it (core Link.parked), and the commands go back to it
    if (l.state === 'playback' && l.vehicles.length === 0 && useVehicles.getState().selected === undefined) selectIfNone()
  })
  link.on('linkRemoved', ({ id }) => useLinks.setState((s) => ({ links: without(s.links, id) })))
  link.on('vehicle', (v) => {
    if (addVehicle(v)) selectIfNone()
  })
  link.on('vehicleRemoved', ({ key }) => {
    useVehicles.setState((s) => ({ vehicles: without(s.vehicles, key) }))
    useStates.setState((s) => ({ states: without(s.states, key) }))
    useMessageStore.setState((s) => ({ messages: without(s.messages, key) }))
    useParamStore.setState((s) => ({ params: without(s.params, key) }))
    fast.delete(key)
    // its link was taken away, as a lost one stays until it is dismissed. With several left the person chooses which is next;
    // the only one left is it. The rest of a link's vehicles go right after the first.
    if (useVehicles.getState().selected === key) setSelected(undefined)
    if (useVehicles.getState().selected === undefined) {
      clearTimeout(next)
      next = setTimeout(() => {
        const left = selectIfNone()
        if (left) toast({ title: `Switched to ${vehicleName(left)} ${left.sysid}`, text: 'The only vehicle left' })
      }, 100)
    }
  })
  link.on('fast', (f) => {
    ;(fastRef(f.key) as { current: FastState | undefined }).current = f
  })
  link.on('state', ({ key, changed }) => useStates.setState((s) => ({ states: { ...s.states, [key]: { ...s.states[key], ...changed } } })))
  link.on('message', (m) => useMessageStore.setState((s) => ({ messages: { ...s.messages, [m.vehicle]: [...(s.messages[m.vehicle] ?? noMessages), m].slice(-keptMessages) } })))
  link.on('params', ({ key, changed }) => {
    if (changed === 'all') return void loadParams(key).catch(console.error)
    useParamStore.setState((s) => {
      const params = new Map(s.params[key])
      for (const p of changed) params.set(p.name, p)
      return { params: { ...s.params, [key]: params } }
    })
  })
  peers?.addEventListener('message', (e: MessageEvent<VehicleKey | null>) => {
    if (e.data === null) {
      const { selected } = useVehicles.getState()
      if (selected !== undefined) peers.postMessage(selected)
    } else setSelected(e.data)
  })

  link.onAttach((restarted) => {
    const before = restarted ? null : sessionStorage.getItem(remembered)
    clear()
    void (async () => {
      const [links, vehicles] = await Promise.all([link.call('link.list', {}), link.call('vehicle.list', {})])
      useLinks.setState((s) => ({ links: { ...Object.fromEntries(links.map((l) => [l.id, l])), ...s.links } }))
      for (const v of vehicles) addVehicle(v)
      if (before !== null && before in useVehicles.getState().vehicles) setSelected(before)
      else {
        peers?.postMessage(null)
        selectIfNone()
      }
    })().catch(console.error)
  })
}
