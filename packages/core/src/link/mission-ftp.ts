/**
 * Missions as files: @MISSION/mission.dat, fence.dat and rally.dat. TP ExtLibs/ArduPilot/missionpck.cs.
 * https://github.com/ArduPilot/ardupilot/blob/master/libraries/AP_Filesystem/AP_Filesystem_Mission.cpp
 */
import { LOCATION_COMMANDS } from '../mavlink/generated/enums.ts'
import { decodePayload, encodePayload, messageByName, type MavMessages } from '../mavlink/payload.ts'
import type { MissionItem, MissionType } from '../mission/item.ts'
import { itemFromWire } from './link.ts'

export const MISSION_FILES = ['@MISSION/mission.dat', '@MISSION/fence.dat', '@MISSION/rally.dat'] as const
const MAGIC = 0x763d
const HEADER = 10
const def = messageByName('MISSION_ITEM_INT')!

export function unpackMission(data: Uint8Array): { items: MissionItem[]; type: number; start: number } {
  if (data.length < HEADER) throw new Error('The mission file is too short')
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const magic = v.getUint16(0, true)
  if (magic !== MAGIC) throw new Error(`Invalid Magic ${magic}`)
  const count = v.getUint16(8, true), there = Math.floor((data.length - HEADER) / def.length)
  if (there !== count) throw new Error(`Bad Item count ${count} vs ${there}`)
  const items = Array.from({ length: count }, (_, i) =>
    itemFromWire(decodePayload(def, data.subarray(HEADER + i * def.length, HEADER + (i + 1) * def.length)) as unknown as MavMessages['MISSION_ITEM_INT'], true))
  return { items, type: v.getUint16(2, true), start: v.getUint16(6, true) }
}

export function packMission(items: readonly MissionItem[], type: MissionType, start = 0): Uint8Array {
  const out = new Uint8Array(HEADER + items.length * def.length)
  const v = new DataView(out.buffer)
  v.setUint16(0, MAGIC, true)
  v.setUint16(2, type, true)
  v.setUint16(6, start, true)
  v.setUint16(8, items.length, true)
  items.forEach((item, seq) => {
    const k = LOCATION_COMMANDS.has(item.command) ? 1e7 : 1
    out.set(encodePayload(def, {
      seq, frame: item.frame, command: item.command, current: 0, autocontinue: 1, param1: item.p1, param2: item.p2, param3: item.p3, param4: item.p4,
      x: Math.trunc(item.lat * k), y: Math.trunc(item.lng * k), z: item.alt, mission_type: type,
    }), HEADER + seq * def.length)
  })
  return out
}
