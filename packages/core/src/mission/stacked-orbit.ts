/**
 * A stacked orbit: several aircraft circling one point, one above the other from a floor altitude up by a fixed
 * separation. The lowest aircraft takes the floor, the next lowest the slot above and so on, so none has to pass another's
 * level to reach its own. Everything here is in meters. TP Utilities/StackedOrbit.cs.
 */
import { formatFixed } from './dotnet.ts'
import { followsTerrain, plainFrame, toAsl } from './items.ts'

/** The least separation: each aircraft's altitude comes from its own baro and GPS. */
export const MIN_SEPARATION = 10
/** A separation under this is warned about. */
export const WARN_SEPARATION = 20
/** The least height of every slot above the ground at the center (a Terrain floor's height). */
export const MIN_CLEARANCE = 30
/** Shares of the separation: a gap cut by more than the first is warned about, one under the second blocks the plan. */
const WARN_GAP_LOSS = 0.1
const MIN_GAP_SHARE = 0.5

export interface OrbitAircraft {
  /** What the operator knows it by, for the messages */
  name: string
  sysid: number
  /** Where it is now, above sea level */
  amsl: number
  /** The height above sea level its relative altitudes count from */
  homeAmsl: number
}
export interface OrbitSlot<A extends OrbitAircraft = OrbitAircraft> {
  aircraft: A
  /** 0 is the floor */
  index: number
  /** The altitude to command, in the plan's frame */
  target: number
  /** The same above sea level, NaN where it can't be known */
  targetAmsl: number
}
export interface OrbitPlan<A extends OrbitAircraft = OrbitAircraft> {
  frame: number
  floor: number
  separation: number
  slots: OrbitSlot<A>[]
  /** Any of them, and it can't be sent */
  errors: string[]
  warnings: string[]
}
type FormatAltitude = (meters: number) => string
const inMeters: FormatAltitude = (m) => `${formatFixed(m, 0)} m`

/** `groundAmsl`: the ground under the orbit's center, NaN where it isn't known. */
export function planStackedOrbit<A extends OrbitAircraft>(aircraft: readonly A[], frame: number, floor: number, separation: number, groundAmsl = NaN, alt: FormatAltitude = inMeters): OrbitPlan<A> {
  const errors: string[] = []
  const warnings: string[] = []
  const terrain = followsTerrain(frame)
  const absolute = plainFrame(frame) === 0
  // by where they are now: sea level is the one datum they all share
  const slots = [...aircraft].sort((a, b) => a.amsl - b.amsl || a.sysid - b.sysid).map((a, index): OrbitSlot<A> => {
    const target = floor + index * separation
    return { aircraft: a, index, target, targetAmsl: terrain && Number.isNaN(groundAmsl) ? NaN : toAsl(target, frame, a.homeAmsl, groundAmsl) }
  })

  if (slots.length === 0) errors.push('No aircraft are selected.')
  if (!(separation > 0)) errors.push('The separation has to be more than zero.')
  else if (separation < MIN_SEPARATION) errors.push(`The separation (${alt(separation)}) is under the least allowed, ${alt(MIN_SEPARATION)}.`)
  else if (separation < WARN_SEPARATION) warnings.push(`The separation (${alt(separation)}) leaves little room for the aircraft's altitude errors.`)

  if (absolute) {
    // a height above home typed with Absolute selected would put the stack in the ground
    const field = Math.max(...slots.map((s) => s.aircraft.homeAmsl))
    if (slots.length > 0 && !(floor > field)) errors.push(`The floor (${alt(floor)} above sea level) is not above the field (${alt(field)}).`)
  } else if (!terrain && !(floor > 0)) errors.push('The floor has to be more than zero.')

  if (terrain) {
    // above the ground under each aircraft, which it follows round the circle
    if (!(floor >= MIN_CLEARANCE)) errors.push(`The floor (${alt(floor)} above the ground) is under ${alt(MIN_CLEARANCE)}.`)
  } else if (!Number.isNaN(groundAmsl) && slots.length > 0) {
    // the lowest slot above sea level: in Relative each counts from its own aircraft's home
    const lowest = slots.reduce((a, b) => (b.targetAmsl < a.targetAmsl ? b : a))
    if (!(lowest.targetAmsl - groundAmsl >= MIN_CLEARANCE))
      errors.push(`${lowest.aircraft.name}'s slot (${alt(lowest.targetAmsl)} above sea level) is less than ${alt(MIN_CLEARANCE)} above the ground at the center (${alt(groundAmsl)}).`)
  }

  if (!absolute && !terrain && separation > 0)
    // each aircraft counts its altitude from its own home, so homes at different heights close the gaps
    slots.slice(1).forEach((upper, i) => {
      const lower = slots[i]!
      const gap = upper.targetAmsl - lower.targetAmsl
      const names = `${lower.aircraft.name} and ${upper.aircraft.name}`
      if (gap < separation * MIN_GAP_SHARE) errors.push(`Home heights differ: ${names} would be ${alt(gap)} apart, not ${alt(separation)}. Use Absolute.`)
      else if (separation - gap > separation * WARN_GAP_LOSS) warnings.push(`Home heights differ: ${names} will be ${alt(gap)} apart, not ${alt(separation)}.`)
    })
  return { frame, floor, separation, slots, errors, warnings }
}

/**
 * The order to command the aircraft in: those climbing from the top down, then those descending from the bottom up. Each
 * moves away from the ones still waiting, so a stack sent part way is still in order.
 */
export function sendOrder<A extends OrbitAircraft>({ slots }: OrbitPlan<A>): OrbitSlot<A>[] {
  const climbs = (s: OrbitSlot): boolean => !(s.targetAmsl < s.aircraft.amsl)
  return [...slots.filter(climbs).reverse(), ...slots.filter((s) => !climbs(s))]
}

/**
 * For a retry: the aircraft still to go that would pass a level the stack already holds. Each climbs or descends from
 * where it is to its slot, and must neither cross the level of an aircraft already in the stack nor start within half a
 * separation of it. The levels share one datum (above sea level, or above the ground for Terrain); one not known (NaN)
 * can't be checked and counts as a conflict. A message for each conflict.
 */
export function retryConflicts(remaining: readonly { name: string; now: number; target: number }[], taken: readonly { name: string; level: number }[], separation: number, alt: FormatAltitude = inMeters): string[] {
  return remaining.flatMap(({ name, now, target }) => {
    if (Number.isNaN(now) || Number.isNaN(target)) return [`${name}'s height isn't known, so its way to its slot can't be checked.`]
    const low = Math.min(now, target) - separation / 2
    const high = Math.max(now, target) + separation / 2
    return taken.flatMap((held) =>
      Number.isNaN(held.level) ? [`${held.name}'s level isn't known, so ${name}'s way to its slot can't be checked.`]
        : held.level >= low && held.level <= high ? [`${name} would pass ${held.name} at ${alt(held.level)}.`] : [])
  })
}
