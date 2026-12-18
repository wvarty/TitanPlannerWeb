/** Mission items compared, and what their altitudes mean. TP Utilities/PlanItems.cs and MissionAltitude.cs, FlightPlanner.cs altmode. */
import { MAV_FRAME } from '../mavlink/generated/enums.ts'
import { roundAway } from './dotnet.ts'
import type { MissionItem } from './item.ts'

export const newItem = (command = 0, values: Partial<MissionItem> = {}): MissionItem =>
  ({ command, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT, p1: 0, p2: 0, p3: 0, p4: 0, lat: 0, lng: 0, alt: 0, ...values })

// a parameter that isn't set can be NaN
const near = (a: number, b: number, within: number): boolean => (Number.isNaN(a) ? Number.isNaN(b) : Math.abs(a - b) <= within)
/** The same frame either way an item is sent. */
export function plainFrame(frame: number): number {
  switch (frame) {
    case MAV_FRAME.GLOBAL_INT: return MAV_FRAME.GLOBAL
    case MAV_FRAME.GLOBAL_RELATIVE_ALT_INT: return MAV_FRAME.GLOBAL_RELATIVE_ALT
    case MAV_FRAME.GLOBAL_TERRAIN_ALT_INT: return MAV_FRAME.GLOBAL_TERRAIN_ALT
    default: return frame
  }
}
const agree = (a: MissionItem, b: MissionItem, degrees: number, alt: number, p: number): boolean =>
  a.command === b.command && near(a.lat, b.lat, degrees) && near(a.lng, b.lng, degrees) && near(a.alt, b.alt, alt)
  && near(a.p1, b.p1, p) && near(a.p2, b.p2, p) && near(a.p3, b.p3, p) && near(a.p4, b.p4, p)

/**
 * Whether they have the same items, as near as the way to a vehicle and back leaves them. `frames`: whether an item's
 * altitude frame counts: a fence and rally points are written in one.
 */
export const sameItems = (a: readonly MissionItem[], b: readonly MissionItem[], frames: boolean): boolean =>
  a.length === b.length && a.every((x, i) => agree(x, b[i]!, 1e-6, 0.02, 0.01) && (!frames || plainFrame(x.frame) === plainFrame(b[i]!.frame)))
/** Whether one is the other, but for what text loses: an edit of any size makes them differ. */
export const identicalItems = (a: readonly MissionItem[], b: readonly MissionItem[]): boolean =>
  a.length === b.length && a.every((x, i) => x.frame === b[i]!.frame && agree(x, b[i]!, 1e-9, 1e-3, 1e-4))

/** TP altmode: the frames the planner offers. */
export type AltMode = 0 | 3 | 10
export const ALT_MODES: readonly { mode: AltMode; name: string }[] = [
  { mode: 3, name: 'Relative' }, { mode: 0, name: 'Absolute' }, { mode: 10, name: 'Terrain' },
]
/** An item's frame as one of them; undefined for a frame that isn't an altitude's. */
export function altModeOf(frame: number): AltMode | undefined {
  const plain = plainFrame(frame)
  return plain === 0 || plain === 3 || plain === 10 ? plain : undefined
}

export const followsTerrain = (frame: number): boolean => plainFrame(frame) === MAV_FRAME.GLOBAL_TERRAIN_ALT
/**
 * The height above sea level an altitude in the frame flies at: the altitude itself (GLOBAL), above the ground under it
 * (TERRAIN, counted from home when the ground isn't known), or above home (the others).
 */
export function toAsl(alt: number, frame: number, homeAsl: number, groundAsl?: number): number {
  switch (plainFrame(frame)) {
    case MAV_FRAME.GLOBAL: return alt
    case MAV_FRAME.GLOBAL_TERRAIN_ALT: return (groundAsl === undefined || Number.isNaN(groundAsl) ? homeAsl : groundAsl) + alt
    default: return homeAsl + alt
  }
}
/**
 * The altitude that flies `above` over the ground there, in whole display units, where all the altitudes are in them.
 * TP FlightPlanner.cs VerifiedAltitude.
 */
export function verifiedAltitude(mode: AltMode, ground: number, above: number, home: number): number {
  return mode === 10 ? above : roundAway(ground + above - (mode === 3 ? home : 0))
}
