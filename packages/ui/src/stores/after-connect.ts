/** What a connect goes on with in the background, by the options of CONFIG's Titan GCS page. TP MainV2.cs doConnect, VehicleParamLoader.cs. */
import { create } from 'zustand'
import { isTouch } from './form.ts'
import type { VehicleInfo, VehicleKey } from '@tgcs/core/api/link.ts'
import { MAV_AUTOPILOT, MAV_COMPONENT, MAV_PROTOCOL_CAPABILITY, MAV_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { showMessage } from '../components/dialogs.tsx'
import { checkNewerFirmware } from './newer-firmware.tsx'
import { link } from './clients.ts'
import { readSetting } from './settings.ts'
import { readField, readParam, useLinks, useVehicles } from './vehicles.ts'

/** Whether the connect itself waits for the parameters, or they follow once it is done. */
export const paramsInBackground = (): boolean => readSetting('Params_BG', isTouch())

/** The download under way that no window shows: a phone and a tablet say so under their top bar. */
export const useParamDownload = create<{ now: { percent: number } | undefined }>(() => ({ now: undefined }))
async function download(vehicle: VehicleKey): Promise<void> {
  const now = { percent: -1 }
  useParamDownload.setState({ now })
  const mine = () => useParamDownload.getState().now
  let shown = now
  try {
    await link.call('params.refresh', { vehicle }, { onProgress: ({ percent }) => { if (mine() === shown) useParamDownload.setState({ now: (shown = { percent }) }) } })
  } finally {
    if (mine() === shown) useParamDownload.setState({ now: undefined })
  }
}

/** Whether another vehicle of a link gets its parameters by itself: an autopilot that has MAVFTP, which takes nothing from the commands under way. */
export function eligible(v: VehicleInfo, gcs: number): boolean {
  return v.compid === MAV_COMPONENT.MAV_COMP_ID_AUTOPILOT1 && v.sysid !== 0 && v.sysid !== gcs && v.type !== MAV_TYPE.GCS && v.autopilot !== MAV_AUTOPILOT.INVALID && !v.canNode
    && (v.capabilities & MAV_PROTOCOL_CAPABILITY.FTP) !== 0
}

const open = (linkId: string) => useLinks.getState().links[linkId]?.state === 'open'

/** TP MainV2.cs WarnOfDistantRallyPoints: the rally points are further apart than RALLY_LIMIT_KM allows, where that is set; 0 is no limit. */
export function rallyWarning(points: readonly { lat: number; lng: number }[], limit: number): string | undefined {
  if (!(limit > 0)) return undefined
  let furthest = 0
  for (const a of points) for (const b of points) furthest = Math.max(furthest, distanceOf(a, b) / 1000)
  return furthest > limit ? `Warning rally points are located greater than RALLY_LIMIT_KM ${furthest.toFixed(2)} > ${limit}` : undefined
}

/** links whose connect has finished with the vehicle it selected, unless it was told to leave the parameters */
const ready = new Set<string>()
const tried = new Set<VehicleKey>()
let working = false
/** Every vehicle of a link that was connected without them gets its parameters by itself. */
export const loadInBackground = (linkId: string): void => void ready.add(linkId)

export async function afterConnect(vehicle: VehicleInfo, getParams: boolean): Promise<void> {
  const { key, linkId } = vehicle
  // TP: in the background, beside the rest
  void checkNewerFirmware(vehicle)
  if (getParams) {
    if (paramsInBackground()) await download(key).catch((e: unknown) => console.warn('The parameters were not downloaded', e))
    ready.add(linkId)
  }
  // on until it is turned off, by the maintainer; TP starts with it off
  if (readSetting('loadwpsonconnect', true) && open(linkId))
    await link.call('mission.read', { vehicle: key, type: 0 }).catch((e: unknown) => console.warn('The mission was not read', e))
  // The rally points and the fence, for the maps, where the vehicle has any: TP MainV2.cs ReadRallyAndFence. Its parameters are
  // asked of the link host: this window's own list of them comes a moment after the connect, and until then says that it has none
  if (!open(linkId)) return
  const has = new Map((await link.call('params.list', { vehicle: key }).catch(() => [])).map((p) => [p.name, p.value]))
  const total = (name: string) => Math.trunc(has.get(name) ?? 0)
  if (total('RALLY_TOTAL') > 0 && open(linkId)) {
    const points = await link.call('mission.read', { vehicle: key, type: 2 }).catch((e: unknown) => void console.warn('The rally points were not read', e))
    const warning = points && rallyWarning(points, has.get('RALLY_LIMIT_KM') ?? 0)
    if (warning) void showMessage('Rally Points', warning)
  }
  if (total('FENCE_TOTAL') > 1 && has.has('FENCE_ACTION') && open(linkId)) {
    await link.call('mission.read', { vehicle: key, type: 1 }).catch((e: unknown) => {
      console.warn(e)
      if (open(linkId)) void showMessage('Error', 'Failed to get fence point')
    })
  }
}

/** One vehicle at a time, and none while the one being flown is still getting its own. The main window does this. */
async function next(): Promise<void> {
  if (working || !readSetting('param_background_others', true)) return
  const gcs = readSetting('gcsid', 255)
  const v = Object.values(useVehicles.getState().vehicles).find((x) =>
    ready.has(x.linkId) && open(x.linkId) && !useLinks.getState().links[x.linkId]?.readOnly && !tried.has(x.key) && x.paramCount === 0 && readParam('SYSID_THISMAV', x.key) === undefined && eligible(x, gcs))
  if (!v || readField<boolean>('connected', v.key) === false) return
  working = true
  tried.add(v.key)
  try {
    await download(v.key)
  } catch (e) {
    console.warn(`The parameters of vehicle ${v.sysid} were not downloaded`, e)
  } finally {
    working = false
  }
}
export function loadOthers(): void {
  link.on('linkRemoved', ({ id }) => {
    ready.delete(id)
    for (const key of [...tried]) if (key.startsWith(`${id}/`)) tried.delete(key)
  })
  setInterval(() => void next(), 1000)
}
