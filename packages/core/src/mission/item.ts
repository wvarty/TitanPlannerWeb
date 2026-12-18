/** A mission, fence or rally item. TP Locationwp: position in degrees for commands that have one, raw numbers otherwise. */
export interface MissionItem {
  /** MAV_CMD */
  command: number
  /** MAV_FRAME */
  frame: number
  p1: number
  p2: number
  p3: number
  p4: number
  lat: number
  lng: number
  alt: number
}
/** MAV_MISSION_TYPE */
export type MissionType = 0 | 1 | 2
