/** What a connect goes on with in the background, by the options of CONFIG's TitanPlanner page. TP MainV2.cs doConnect, VehicleParamLoader.cs. */
import type { VehicleInfo, VehicleKey } from '@tpn/core/api/link.ts'
import { MAV_AUTOPILOT, MAV_COMPONENT, MAV_PROTOCOL_CAPABILITY, MAV_TYPE } from '@tpn/core/mavlink/generated/enums.ts'
import { showMessage } from '../components/dialogs.tsx'
import { checkNewerFirmware } from './newer-firmware.tsx'
import { link } from './clients.ts'
import { readSetting } from './settings.ts'
import { readField, readParam, useLinks, useVehicles } from './vehicles.ts'

/** Whether the connect itself waits for the parameters, or they follow once it is done. */
export const paramsInBackground = (): boolean => readSetting('Params_BG', false)

/** Whether another vehicle of a link gets its parameters by itself: an autopilot that has MAVFTP, which takes nothing from the commands under way. */
export function eligible(v: VehicleInfo, gcs: number): boolean {
  return v.compid === MAV_COMPONENT.MAV_COMP_ID_AUTOPILOT1 && v.sysid !== 0 && v.sysid !== gcs && v.type !== MAV_TYPE.GCS && v.autopilot !== MAV_AUTOPILOT.INVALID && !v.canNode
    && (v.capabilities & MAV_PROTOCOL_CAPABILITY.FTP) !== 0
}

const total = (name: string, vehicle: VehicleKey) => Math.trunc(readParam(name, vehicle)?.value ?? 0)
const open = (linkId: string) => useLinks.getState().links[linkId]?.state === 'open'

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
    if (paramsInBackground()) await link.call('params.refresh', { vehicle: key }).catch((e: unknown) => console.warn('The parameters were not downloaded', e))
    ready.add(linkId)
  }
  if (readSetting('loadwpsonconnect', false) && open(linkId))
    await link.call('mission.read', { vehicle: key, type: 0 }).catch((e: unknown) => console.warn('The mission was not read', e))
  // the rally points and the fence, for the maps, where the vehicle has any
  if (total('RALLY_TOTAL', key) > 0 && open(linkId)) await link.call('mission.read', { vehicle: key, type: 2 }).catch((e: unknown) => console.warn('The rally points were not read', e))
  if (total('FENCE_TOTAL', key) > 1 && readParam('FENCE_ACTION', key) && open(linkId)) {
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
    await link.call('params.refresh', { vehicle: v.key })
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
