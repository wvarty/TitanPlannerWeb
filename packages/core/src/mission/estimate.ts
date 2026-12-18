/**
 * How far and how long a mission is to fly, and how far along it a vehicle is.
 * TP ExtLibs/Utilities/Mission/MissionEstimate.cs and Utilities/MissionProgress.cs.
 */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import type { VehicleClass } from '../state/current-state.ts'
import { hasLocation, isBookmark, isJump, isLand, isLoiter, isNode, isTakeoff, jumpCount, jumpTags, jumpTarget, knownHome, missionGraph, orbitOf } from './flight.ts'
import { bearing, distance, newpos, type LatLngAlt } from './geodesy.ts'
import type { MissionItem } from './item.ts'
import { plainFrame } from './items.ts'
import { missionSegments } from './segments.ts'

/** What there is to know of a vehicle, in meters and seconds. */
export interface FlightSpeeds {
  vehicle: VehicleClass
  /** For loiters without a radius; negative is counterclockwise. */
  loiterRadius: number
  /** Between waypoints, until the mission changes it */
  speed: number
  /** Up and down on the way: a plane circles until it is at a height, and a copter's legs wait for it. */
  climbRate: number
  sinkRate: number
  /** Straight up and down, to take off and to land; the last of the way down is slower. */
  hoverClimbRate: number
  hoverSinkRate: number
  landSpeed: number
  landSlowBelow: number
  /** How fast a copter goes round a circle: in degrees a second, and what it may pull */
  circleRate: number
  acceleration: number
  /** A copter's return: the height it climbs to first (0 for none), and the wait over home */
  rtlAltitude: number
  rtlWait: number
  /** 0 for `speed` */
  rtlSpeed: number
  /**
   * RTL_AUTOLAND: whether a plane goes on from a return to launch to the mission's landing sequence, after home (1) or
   * straight to it (2, 4). Undefined where it isn't known: it won't arm with a landing sequence and this off, so it is
   * taken to go there after home.
   */
  rtlAutoland: number | undefined
}

/**
 * From the parameters, by the names they have had (many were in centimeters until 2025), and ArduPilot's defaults for
 * those that aren't known. `param`: a parameter's value.
 */
export function flightSpeeds(vehicle: VehicleClass, loiterRadius: number, param: (name: string) => number | undefined): FlightSpeeds {
  type Names = [name: string, scale: number][]
  const read = (names: Names): number[] => names.flatMap(([name, scale]) => {
    const value = param(name)
    return value === undefined ? [] : [value * scale]
  })
  // 0 is none, where there are others to go by
  const rate = (otherwise: number, ...names: Names): number => read(names).find((v) => v > 0) ?? otherwise
  const value = (otherwise: number, ...names: Names): number => read(names)[0] ?? otherwise
  const speeds: FlightSpeeds = {
    vehicle, loiterRadius, speed: 0, climbRate: 0, sinkRate: 0, hoverClimbRate: 0, hoverSinkRate: 0, landSpeed: 0, landSlowBelow: 0,
    circleRate: 0, acceleration: 0, rtlAltitude: 0, rtlWait: 0, rtlSpeed: 0, rtlAutoland: undefined,
  }
  switch (vehicle) {
    case 'Plane': {
      const autoland = param('RTL_AUTOLAND')
      return {
        ...speeds,
        speed: rate(12, ['AIRSPEED_CRUISE', 1], ['TRIM_ARSPD_CM', 0.01]),
        climbRate: rate(5, ['TECS_CLMB_MAX', 1]),
        sinkRate: rate(5, ['TECS_SINK_MAX', 1]),
        hoverClimbRate: rate(2.5, ['Q_WP_SPD_UP', 1], ['Q_WP_SPEED_UP', 0.01]),
        hoverSinkRate: rate(1.5, ['Q_WP_SPD_DN', 1], ['Q_WP_SPEED_DN', 0.01]),
        landSpeed: rate(0.5, ['Q_LAND_FINAL_SPD', 1], ['Q_LAND_SPEED', 0.01]),
        landSlowBelow: value(6, ['Q_LAND_FINAL_ALT', 1]),
        rtlAutoland: autoland === undefined ? undefined : Math.trunc(autoland),
      }
    }
    case 'Rover':
      return { ...speeds, speed: rate(2, ['WP_SPEED', 1], ['CRUISE_SPEED', 1]), rtlSpeed: rate(0, ['RTL_SPEED', 1]) }
    default: {
      const climbRate = rate(2.5, ['WP_SPD_UP', 1], ['WPNAV_SPEED_UP', 0.01])
      const sinkRate = rate(1.5, ['WP_SPD_DN', 1], ['WPNAV_SPEED_DN', 0.01])
      return {
        ...speeds, climbRate, sinkRate, hoverClimbRate: climbRate, hoverSinkRate: sinkRate,
        speed: rate(10, ['WP_SPD', 1], ['WPNAV_SPEED', 0.01]),
        landSpeed: rate(0.5, ['LAND_SPD_MS', 1], ['LAND_SPEED', 0.01]),
        landSlowBelow: value(10, ['LAND_ALT_LOW_M', 1], ['LAND_ALT_LOW', 0.01]),
        // either way round
        circleRate: rate(20, ['CIRCLE_RATE', 1], ['CIRCLE_RATE', -1]),
        acceleration: rate(2.5, ['WP_ACC', 1], ['WPNAV_ACCEL', 0.01]),
        rtlAltitude: value(15, ['RTL_ALT_M', 1], ['RTL_ALT', 0.01]),
        rtlSpeed: rate(0, ['RTL_SPEED_MS', 1], ['RTL_SPEED', 0.01]),
        rtlWait: value(5, ['RTL_LOIT_TIME', 0.001]),
      }
    }
  }
}

/**
 * How a mission ends. 'circling': in a loiter it doesn't leave by itself, counted as once round; 'repeating': in a jump
 * that repeats forever, counted as once back; 'unknown': it goes on for longer than is worth working out.
 */
export type MissionEnd = 'done' | 'circling' | 'repeating' | 'unknown'
export interface MissionEstimate {
  /** Over the ground */
  meters: number
  seconds: number
  end: MissionEnd
}

// far more than a mission has, with its jumps repeated; and few enough to count as it is edited
const MAX_STEPS = 100000
/**
 * How far the vehicle flies over the ground to fly a mission and how long it takes, from home to its end: the mission is
 * gone through as ArduPilot runs it, along the legs and curves the map draws, round its loiters as often as they ask for,
 * back for each repeat of a jump, and home or to the landing at the end. Climbs and descents aren't distance, only what
 * they have it circle for, but they take a copter time, as its waits do. There is no wind, and no slowing down for turns.
 * Where home isn't known the distance is from the first waypoint.
 */
export function estimateMission(home: LatLngAlt | undefined, items: readonly MissionItem[], vehicle: FlightSpeeds): MissionEstimate {
  return new Flight(home, items, vehicle).fly()
}

class Flight {
  #home: LatLngAlt | undefined
  #items: readonly MissionItem[]
  #vehicle: FlightSpeeds
  /** The map's paths, by the items they are between */
  #legs = new Map<string, LatLngAlt[]>()
  #meters = 0
  #seconds = 0

  // where the vehicle is, the item that took it there, how high over home and how fast
  #at: LatLngAlt | undefined
  #last = -1
  #height = 0
  #speed: number
  #climbRate: number
  #sinkRate: number
  /** The circle it is on, and where on it */
  #circle: { center: LatLngAlt; radius: number; bearing: number } | undefined

  constructor(home: LatLngAlt | undefined, items: readonly MissionItem[], vehicle: FlightSpeeds) {
    this.#home = this.#at = knownHome(home)
    this.#items = items
    this.#vehicle = vehicle
    this.#speed = vehicle.speed
    this.#climbRate = vehicle.climbRate
    this.#sinkRate = vehicle.sinkRate
    for (const { start, end, path } of missionSegments(missionGraph(home, items), vehicle.vehicle, vehicle.loiterRadius)) {
      if (!start || !end || path.length < 2) continue
      // the first of a spline's is the one its own order flies
      const key = `${start.index}-${end.index}`
      if (!this.#legs.has(key)) this.#legs.set(key, path)
    }
  }
  get #isPlane(): boolean {
    return this.#vehicle.vehicle === 'Plane'
  }
  get #isCopter(): boolean {
    return this.#vehicle.vehicle === 'Copter'
  }
  #result(end: MissionEnd): MissionEstimate {
    return { meters: this.#meters, seconds: this.#seconds, end }
  }

  fly(): MissionEstimate {
    const items = this.#items
    const tags = jumpTags(items)
    // each jump counts its repeats through the whole mission
    const repeats = new Map<number, number>()
    let down = false
    let landing = false
    let lastLeg = false
    let steps = 0
    for (let i = 0; i < items.length; i++) {
      if (++steps > MAX_STEPS) return this.#result('unknown')
      const item = items[i]!
      const { command } = item
      if (isJump(command)) {
        const count = jumpCount(item)
        const target = jumpTarget(item, items, tags)
        const run = repeats.get(i) ?? 0
        if (count === 0 || target === undefined || (count > 0 && run >= count)) continue
        repeats.set(i, run + 1)
        lastLeg ||= count < 0
        i = target - 1
        continue
      }
      if (command === MAV_CMD.DO_CHANGE_SPEED) {
        this.#changeSpeed(item)
        continue
      }
      // a loiter at 0, 0 is round where the plane is
      const here = isLoiter(command) && !hasLocation(item)
      if (!isNode(item) && !(here && this.#isPlane && this.#at)) {
        this.#wait(item)
        continue
      }
      // only a takeoff follows being on the ground
      if (down && !isTakeoff(command)) break
      down = false
      if (command === MAV_CMD.DO_FLIGHTTERMINATION || command === MAV_CMD.DO_RALLY_LAND) break

      if (command === MAV_CMD.RETURN_TO_LAUNCH) {
        const start = landing || !this.#isPlane ? -1 : this.#landingStart()
        const autoland = start < 0 ? 0 : (this.#vehicle.rtlAutoland ?? 1)
        const direct = autoland === 2 || autoland === 4
        if (!direct) this.#return(i)
        if (lastLeg) return this.#result('repeating')
        if (direct || autoland === 1) {
          landing = true
          this.#last = -1
          i = start
          continue
        }
        if (this.#isCopter) {
          this.#seconds += this.#vehicle.rtlWait
          this.#descend()
        }
        this.#last = i
        down = true
        continue
      }

      this.#visit(i, item, here, lastLeg)
      if (lastLeg) return this.#result('repeating')
      if (command === MAV_CMD.LOITER_UNLIM) return this.#result('circling')
      down = isLand(command)
    }
    return this.#result('done')
  }

  #changeSpeed({ p1, p2 }: MissionItem): void {
    // -2 is back to the vehicle's own, and -1 leaves it
    const to = (now: number, own: number): number => (p2 > 0 ? p2 : p2 === -2 ? own : now)
    switch (Math.trunc(p1)) {
      // the airspeed and the ground speed
      case 0:
      case 1:
        this.#speed = to(this.#speed, this.#vehicle.speed)
        break
      case 2:
        if (this.#isCopter) this.#climbRate = to(this.#climbRate, this.#vehicle.climbRate)
        break
      case 3:
        if (this.#isCopter) this.#sinkRate = to(this.#sinkRate, this.#vehicle.sinkRate)
        break
    }
  }
  // what has the vehicle stay where it is for a time
  #wait({ command, p1 }: MissionItem): void {
    if (!(p1 > 0)) return
    switch (command) {
      case MAV_CMD.DELAY:
        this.#seconds += p1
        break
      case MAV_CMD.WAYPOINT:
      case MAV_CMD.SPLINE_WAYPOINT:
      case MAV_CMD.LOITER_TIME:
        // a plane's waypoint has none, and it circles for the loiter
        if (!this.#isPlane) this.#seconds += p1
        break
      case MAV_CMD.LOITER_TURNS:
        // without a radius a copter turns on the spot
        if (this.#isCopter) this.#seconds += (p1 * 360) / this.#vehicle.circleRate
        break
    }
  }
  // straight down from where it is to the ground at home's height
  #descend(): void {
    if (this.#height > 0) {
      const slow = Math.min(this.#height, Math.max(0, this.#vehicle.landSlowBelow))
      this.#seconds += (this.#height - slow) / this.#vehicle.hoverSinkRate + slow / this.#vehicle.landSpeed
    }
    this.#height = 0
  }
  // home, a copter up to its height for it first
  #return(index: number): void {
    const { rtlAltitude, climbRate, rtlSpeed, speed } = this.#vehicle
    if (this.#isCopter && rtlAltitude > this.#height) {
      this.#seconds += (rtlAltitude - this.#height) / climbRate
      this.#height = rtlAltitude
    }
    // a plane's and a copter's own speed again, not the mission's
    this.#goTo(index, this.#home, 0, 0, rtlSpeed > 0 ? rtlSpeed : speed)
  }
  // the landing sequence nearest to where the plane is, as it picks one, or -1; one without a position of its own is where
  // the next item is
  #landingStart(): number {
    let nearest = -1
    let least = Infinity
    this.#items.forEach((item, i) => {
      if (item.command !== MAV_CMD.DO_LAND_START) return
      const place = this.#items.slice(i).find((a) => hasLocation(a) && (isNode(a) || isBookmark(a.command)))
      if (!place) return
      const away = this.#at ? distance(this.#at, place) : 0
      if (nearest >= 0 && away >= least) return
      nearest = i
      least = away
    })
    return nearest
  }

  // to an item, and round it for as long as it says; `arriveOnly` for the leg back to what repeats forever
  #visit(index: number, item: MissionItem, here: boolean, arriveOnly: boolean): void {
    const { command } = item
    const place = here && this.#at ? { ...item, lat: this.#at.lat, lng: this.#at.lng } : item
    const orbit = orbitOf(place, this.#vehicle.vehicle, this.#vehicle.loiterRadius)
    // to a landing at the height it is at
    const land = isLand(command)
    const height = land ? this.#height : this.#heightOf(item)
    const climb = height - this.#height
    let leg = 0
    if (!here && hasLocation(item)) leg = this.#goTo(index, item, orbit ?? 0, climb, this.#speed)
    else if (isTakeoff(command) && climb > 0 && (this.#isCopter || command === MAV_CMD.VTOL_TAKEOFF)) this.#seconds += climb / this.#vehicle.hoverClimbRate
    this.#last = here ? -1 : index
    this.#height = height
    if (land) {
      if (this.#isCopter || command === MAV_CMD.VTOL_LAND) this.#descend()
      this.#height = 0
    }
    if (orbit === undefined) {
      this.#circle = undefined
      if (!arriveOnly) this.#wait(item)
      return
    }
    // one on the circle it is on already goes on from where it is
    if (!this.#isOnCircle(place, orbit))
      this.#circle = { center: { lat: place.lat, lng: place.lng, alt: place.alt }, radius: orbit, bearing: distance(this.#at!, place) > 0.01 ? bearing(place, this.#at!) : 0 }
    if (!arriveOnly) this.#goRound(item, leg, climb)
  }
  #goRound({ command, p1 }: MissionItem, leg: number, climb: number): void {
    const circle = this.#circle!
    const radius = Math.abs(circle.radius)
    const round = 2 * Math.PI * radius
    let meters = 0
    let speed = this.#speed
    switch (command) {
      case MAV_CMD.LOITER_UNLIM:
        meters = round
        break
      case MAV_CMD.LOITER_TURNS:
        meters = Math.max(0, p1) * round
        if (this.#isCopter) speed = Math.min(speed, ((this.#vehicle.circleRate * Math.PI) / 180) * radius, Math.sqrt(0.5 * this.#vehicle.acceleration * radius))
        break
      case MAV_CMD.LOITER_TIME:
        meters = Math.max(0, p1) * this.#speed
        break
      case MAV_CMD.LOITER_TO_ALT:
        // what it can't climb or descend on the way there
        meters = Math.max(0, (Math.abs(climb) / (climb > 0 ? this.#climbRate : this.#sinkRate)) * this.#speed - leg)
        break
    }
    if (!Number.isFinite(meters)) return
    this.#go(meters, 0, speed)
    circle.bearing += ((circle.radius < 0 ? -1 : 1) * meters * 360) / round
    this.#at = newpos(circle.center, circle.bearing, radius)
  }

  #go(meters: number, climb: number, speed: number): void {
    this.#meters += meters
    let seconds = meters / speed
    // a copter takes as long as the slower of the two
    if (this.#isCopter && climb !== 0) seconds = Math.max(seconds, Math.abs(climb) / (climb > 0 ? this.#climbRate : this.#sinkRate))
    this.#seconds += seconds
  }
  // from where the vehicle is to a point, or the near side of the circle round it; how far that is
  #goTo(index: number, to: LatLngAlt | undefined, orbit: number, climb: number, speed: number): number {
    const meters = to ? this.#reach(index, to, orbit) : 0
    this.#go(meters, climb, speed)
    return meters
  }
  #reach(index: number, to: LatLngAlt, orbit: number): number {
    if (!this.#at) {
      // the mission starts here, for all that is known
      this.#at = orbit === 0 ? to : newpos(to, 0, Math.abs(orbit))
      return 0
    }
    if (orbit !== 0 && this.#isOnCircle(to, orbit)) return 0

    let meters = 0
    let path = this.#legs.get(`${this.#last}-${index}`)
    const circle = this.#circle
    if (circle && this.#isPlane) {
      const radius = Math.abs(circle.radius)
      // round to where it is headed there, unless that is inside the circle, or all but: it just leaves then
      if (distance(circle.center, to) > radius * 1.05) {
        const off = bearing(circle.center, path?.[0] ?? to)
        const turn = (circle.radius < 0 ? circle.bearing - off : off - circle.bearing) % 360
        const round = turn < 0 ? turn + 360 : turn
        // there already
        if (round < 359.5) meters += (round / 360) * 2 * Math.PI * radius
        this.#at = path?.[0] ?? newpos(circle.center, off, radius)
      } else path = undefined
    }
    // the map's line starts somewhere else for a takeoff that is come back to
    if (path && distance(path[0]!, this.#at) < Math.max(2, Math.abs(circle?.radius ?? 0) * 0.02)) {
      for (let i = 1; i < path.length; i++) meters += distance(path[i - 1]!, path[i]!)
      this.#at = path.at(-1)!
    } else {
      const end = orbit === 0 ? to : newpos(to, distance(this.#at, to) > 0.01 ? bearing(to, this.#at) : 0, Math.abs(orbit))
      meters += distance(this.#at, end)
      this.#at = end
    }
    this.#circle = undefined
    return meters
  }
  #isOnCircle(center: LatLngAlt, radius: number): boolean {
    const circle = this.#circle
    return circle !== undefined && Math.abs(radius - circle.radius) < 0.5 && distance(circle.center, center) < Math.abs(radius) * 0.05
  }
  // over home; over the ground for the terrain's frames, which is near enough for how long a climb takes
  #heightOf(item: MissionItem): number {
    if (plainFrame(item.frame) !== 0) return item.alt
    return this.#home ? item.alt - this.#home.alt : this.#height
  }
}

/**
 * The length of the leg to each point the route passes in the mission's order, the first point's 0: from home, without
 * jumps, and not what it only points at or marks (an ROI, a landing sequence's start). `along` is the distance to the
 * waypoint the vehicle is on its way to; to the last point before it where it has no position, such as a takeoff.
 */
export function missionLegs(home: LatLngAlt | undefined, items: readonly MissionItem[], waypoint: number): { legs: number[]; /** the waypoint each ends at, 0 for home */ ends: number[]; along: number } {
  let last = knownHome(home)
  const legs = last ? [0] : [], ends = last ? [0] : []
  let along = 0
  items.forEach((item, i) => {
    if (!isNode(item)) return
    const point = hasLocation(item) ? item : item.command === MAV_CMD.RETURN_TO_LAUNCH ? knownHome(home) : undefined
    if (!point) return
    const length = last ? distance(last, point) : 0
    legs.push(length)
    ends.push(i + 1)
    last = point
    if (i + 1 <= waypoint) along += length
  })
  return { legs, ends, along }
}
