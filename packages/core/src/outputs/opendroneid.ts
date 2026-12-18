/** Remote ID: what the ground station tells a vehicle's transmitter. TP ExtLibs/ArduPilot/OpenDroneID.cs; https://mavlink.io/en/services/opendroneid.html */
import { MAV_ODID_DESC_TYPE, MAV_ODID_OPERATOR_ID_TYPE, MAV_ODID_OPERATOR_LOCATION_TYPE } from '../mavlink/generated/enums.ts'
import type { MavMessages } from '../mavlink/generated/messages.ts'

export interface RemoteIdIdentity {
  uasId: string
  uasIdType: number
  uaType: number
  operatorId: string
  operatorIdType: number
  selfIdType: number
  selfId: string
}
export interface OperatorPlace { lat: number; lng: number; altEllipsoid: number }
type Sent = { [N in 'OPEN_DRONE_ID_BASIC_ID' | 'OPEN_DRONE_ID_SYSTEM' | 'OPEN_DRONE_ID_SELF_ID' | 'OPEN_DRONE_ID_OPERATOR_ID' | 'OPEN_DRONE_ID_SYSTEM_UPDATE']: [N, MavMessages[N]] }
export type RemoteIdMessage = Sent[keyof Sent]

const bytes = (s: string, size: number): number[] => {
  const b = [...new TextEncoder().encode(s)].slice(0, size)
  return [...b, ...new Array<number>(size - b.length).fill(0)]
}
/** Seconds since 2019 */
export const remoteIdTime = (ms: number): number => Math.trunc(ms / 1000) - 1_546_300_800
/** A UK operator ID without the secret part its owner was given with it, which must not be sent. */
export const publicOperatorId = (id: string, type: number): string =>
  type === MAV_ODID_OPERATOR_ID_TYPE.CAA ? (/^\s*(GBR[0-9a-z]{13})\W?[0-9a-z]{0,3}\s*$/i.exec(id)?.[1] ?? id) : id
export const EMERGENCY_TEXT = 'Pilot Emergency Status'

/** The messages that go in turn. Without the operator's GPS its place is 0, 0, which says it isn't known. */
export function remoteIdMessages(i: RemoteIdIdentity, at: OperatorPlace | undefined, emergency: boolean, sysid: number, ms: number): RemoteIdMessage[] {
  const to = { target_system: sysid, target_component: 0, id_or_mac: new Array<number>(20).fill(32) }
  const place = { operator_latitude: Math.round((at?.lat ?? 0) * 1e7), operator_longitude: Math.round((at?.lng ?? 0) * 1e7), operator_altitude_geo: at?.altEllipsoid ?? 0, timestamp: remoteIdTime(ms) }
  return [
    ['OPEN_DRONE_ID_BASIC_ID', { ...to, id_type: i.uasIdType, ua_type: i.uaType, uas_id: bytes(i.uasId, 20) }],
    ['OPEN_DRONE_ID_SYSTEM', { ...to, operator_location_type: MAV_ODID_OPERATOR_LOCATION_TYPE.LIVE_GNSS, classification_type: 0, ...place, area_count: 1, area_radius: 0, area_ceiling: -1000, area_floor: -1000, category_eu: 0, class_eu: 0 }],
    ['OPEN_DRONE_ID_SELF_ID', { ...to, description_type: emergency ? MAV_ODID_DESC_TYPE.EMERGENCY : i.selfIdType, description: (emergency ? EMERGENCY_TEXT : i.selfId).slice(0, 23) }],
    ['OPEN_DRONE_ID_OPERATOR_ID', { ...to, operator_id_type: i.operatorIdType, operator_id: publicOperatorId(i.operatorId, i.operatorIdType).slice(0, 20) }],
  ]
}
export const remoteIdUpdate = (at: OperatorPlace, sysid: number, ms: number): RemoteIdMessage => ['OPEN_DRONE_ID_SYSTEM_UPDATE', {
  target_system: sysid, target_component: 0, operator_latitude: Math.round(at.lat * 1e7), operator_longitude: Math.round(at.lng * 1e7), operator_altitude_geo: at.altEllipsoid, timestamp: remoteIdTime(ms),
}]
