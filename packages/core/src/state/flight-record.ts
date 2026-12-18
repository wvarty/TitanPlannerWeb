/** One flight (or drive, or dive) from arming to disarming. TP ExtLibs/ArduPilot/FlightRecord.cs. */
import { MAV_SEVERITY } from '../mavlink/generated/enums.ts'
import { alert, duration, gpsFixName, isAircraft, isMissionComplete, round, type VehicleKind } from './flight-info.ts'

/**
 * A vehicle's state at one moment of a flight, SI. The position is only for the distance from where the flight
 * started: FlightRecord keeps it and never reports it.
 */
export interface FlightSample {
  /** ms since 1970 */
  time: number
  /** a packet came from the vehicle lately; without one the rest is stale and not read */
  linkOk: boolean
  mode: string
  /** above home (a sub's is below 0) */
  altitude: number
  groundSpeed: number
  airSpeed: number
  climbRate: number
  hasPosition: boolean
  lat: number
  lng: number
  roll: number
  pitch: number
  /**
   * CurrentState's counts: seconds in the air (or under way) since it saw the vehicle arm, and meters traveled while
   * armed since the link connected. Both start again at 0 with a new connection.
   */
  timeInAir: number
  distance: number
  /** V, A, percent (0 for unknown) */
  voltage: number
  current: number
  remaining: number
  /** the autopilot's counts since it started (0 or less for unknown) */
  usedMah: number
  usedWh: number
  /** the battery's cells and the lowest one's V, where the battery monitor reports them */
  cells: number
  minCell: number
  gpsFix: number
  satellites: number
  hdop: number
  /** the EKF's largest variance, the largest vibration (m/s/s), the accelerometers' clipping count */
  ekf: number
  vibration: number
  clipping: number
  /** percent of packets received */
  linkQuality: number
  /** the vehicle reports itself in a critical state */
  failsafe: boolean
}
export const emptySample = (time: number, linkOk: boolean): FlightSample => ({
  time, linkOk, mode: '', altitude: 0, groundSpeed: 0, airSpeed: 0, climbRate: 0, hasPosition: false, lat: 0, lng: 0, roll: 0, pitch: 0,
  timeInAir: 0, distance: 0, voltage: 0, current: 0, remaining: 0, usedMah: 0, usedWh: 0, cells: 0, minCell: 0, gpsFix: 0,
  satellites: 0, hdop: 0, ekf: 0, vibration: 0, clipping: 0, linkQuality: 0, failsafe: false,
})

/** Numbers, text, yes or no, or lists of text, by TP's names. */
export type FlightProperties = Record<string, number | string | boolean | string[]>

/** the cost per km over at least this far */
const MIN_DISTANCE_FOR_RATE = 100
/** a position this far from the start is a glitch */
const MAX_HOME_DISTANCE = 500000
const METERS_PER_DEGREE = 111319.5

/**
 * What a count went up by since its last reading; one that fell has started again from 0, with a new connection, and
 * went up by all of it.
 */
const increase = (previous: number, current: number): number => (current >= previous ? current - previous : Math.max(0, current))

/** A number rounded, left out if it isn't one. */
function put(properties: FlightProperties, name: string, value: number, digits: number): void {
  if (Number.isFinite(value)) properties[name] = round(value, digits)
}

// as TP's Guid.NewGuid; only links one flight's events, so it needs no strong randomness
const newId = (): string =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16)
    return (c === 'x' ? r : (r & 3) | 8).toString(16)
  })

/**
 * The state sampled through a flight and the status texts the vehicle sent: its properties at arming, and the summary
 * at its end. Neither has a location; distances and heights are from home. The time in the air, the distance and the
 * battery used are what CurrentState's and the autopilot's counts went up by; the sampling finds the extremes.
 */
export class FlightRecord {
  /** links the flight's events */
  readonly id = newId()
  readonly vehicle: VehicleKind
  /** the vehicle was armed when the link first heard it, so its arming wasn't seen */
  readonly armedBeforeConnect: boolean
  readonly start: number
  readonly #first: FlightSample
  #last: FlightSample
  #lastOk = false
  #lastSeen: number
  #timeInAir = 0
  #lastTimeInAir: number
  #distance = 0
  #lastDistance: number
  #origin: { lat: number; lng: number } | undefined
  #maxHomeDistance = 0
  #maxAltitude = -Infinity
  #minAltitude = Infinity
  #maxGroundSpeed = 0
  #maxAirSpeed = 0
  #maxClimb = 0
  #maxDescent = 0
  #maxTilt = 0
  #startVoltage = 0
  #endVoltage = 0
  #minVoltage = Infinity
  #startRemaining = 0
  #endRemaining = 0
  #startUsedMah = -1
  #endUsedMah = -1
  #startUsedWh = -1
  #endUsedWh = -1
  #maxCurrent = 0
  #maxPower = 0
  #cells = 0
  #minCell = Infinity
  #gpsSeen = false
  #hadFix = false
  #fixLost = false
  #minSatellites = Infinity
  #worstFix = Infinity
  #maxHdop = 0
  #maxEkf = 0
  #maxVibration = 0
  #startClipping = -1
  #endClipping = -1
  #minLinkQuality = Infinity
  #linkLostCount = 0
  #linkLostSeconds = 0
  readonly #modes: string[] = []
  #mode: string | undefined
  #modeChanges = 0
  #failsafe = false
  #missionComplete = false
  readonly #alerts: string[] = []
  #errorMessages = 0

  constructor(vehicle: VehicleKind, first: FlightSample, armedBeforeConnect: boolean) {
    this.vehicle = vehicle
    this.armedBeforeConnect = armedBeforeConnect
    this.start = first.time
    this.#first = first
    this.#last = first
    this.#lastSeen = first.time
    this.#lastTimeInAir = first.timeInAir
    this.#lastDistance = first.distance
    this.add(first)
  }

  /** The time of the last sample with the link up. */
  get lastSeen(): number {
    return this.#lastSeen
  }

  add(sample: FlightSample): void {
    const dt = Math.max(0, (sample.time - this.#last.time) / 1000)
    this.#last = sample
    if (!sample.linkOk) {
      if (this.#lastOk) this.#linkLostCount++
      this.#linkLostSeconds += dt
      this.#lastOk = false
      return
    }
    this.#lastOk = true
    this.#lastSeen = sample.time

    this.#timeInAir += increase(this.#lastTimeInAir, sample.timeInAir)
    this.#lastTimeInAir = sample.timeInAir
    this.#distance += increase(this.#lastDistance, sample.distance)
    this.#lastDistance = sample.distance

    if (sample.hasPosition && !(sample.lat === 0 && sample.lng === 0)) {
      if (!this.#origin) this.#origin = { lat: sample.lat, lng: sample.lng }
      else {
        const north = (sample.lat - this.#origin.lat) * METERS_PER_DEGREE
        const east = (sample.lng - this.#origin.lng) * METERS_PER_DEGREE * Math.cos((this.#origin.lat * Math.PI) / 180)
        const away = Math.sqrt(north * north + east * east)
        if (away < MAX_HOME_DISTANCE) this.#maxHomeDistance = Math.max(this.#maxHomeDistance, away)
      }
    }
    this.#maxAltitude = Math.max(this.#maxAltitude, sample.altitude)
    this.#minAltitude = Math.min(this.#minAltitude, sample.altitude)
    this.#maxGroundSpeed = Math.max(this.#maxGroundSpeed, sample.groundSpeed)
    this.#maxAirSpeed = Math.max(this.#maxAirSpeed, sample.airSpeed)
    this.#maxClimb = Math.max(this.#maxClimb, sample.climbRate)
    this.#maxDescent = Math.max(this.#maxDescent, -sample.climbRate)
    this.#maxTilt = Math.max(this.#maxTilt, Math.abs(sample.roll), Math.abs(sample.pitch))

    if (sample.voltage > 0) {
      if (this.#startVoltage <= 0) this.#startVoltage = sample.voltage
      this.#endVoltage = sample.voltage
      this.#minVoltage = Math.min(this.#minVoltage, sample.voltage)
    }
    if (sample.remaining > 0) {
      if (this.#startRemaining <= 0) this.#startRemaining = sample.remaining
      this.#endRemaining = sample.remaining
    }
    // a new connection reads 0 until the battery's next report
    if (sample.usedMah > 0) {
      if (this.#startUsedMah < 0) this.#startUsedMah = sample.usedMah
      this.#endUsedMah = sample.usedMah
    }
    if (sample.usedWh > 0) {
      if (this.#startUsedWh < 0) this.#startUsedWh = sample.usedWh
      this.#endUsedWh = sample.usedWh
    }
    if (sample.current > 0) {
      this.#maxCurrent = Math.max(this.#maxCurrent, sample.current)
      if (sample.voltage > 0) this.#maxPower = Math.max(this.#maxPower, sample.voltage * sample.current)
    }
    if (sample.cells >= 2 && sample.minCell > 0) {
      this.#cells = sample.cells
      this.#minCell = Math.min(this.#minCell, sample.minCell)
    }
    if (sample.gpsFix >= 1) {
      this.#gpsSeen = true
      this.#minSatellites = Math.min(this.#minSatellites, sample.satellites)
      this.#worstFix = Math.min(this.#worstFix, sample.gpsFix)
      if (sample.gpsFix >= 3) {
        this.#hadFix = true
        if (sample.hdop > 0 && sample.hdop < 50) this.#maxHdop = Math.max(this.#maxHdop, sample.hdop)
      } else if (this.#hadFix) this.#fixLost = true
    }
    this.#maxEkf = Math.max(this.#maxEkf, sample.ekf)
    this.#maxVibration = Math.max(this.#maxVibration, sample.vibration)
    if (this.#startClipping < 0) this.#startClipping = sample.clipping
    this.#endClipping = sample.clipping
    if (sample.linkQuality > 0) this.#minLinkQuality = Math.min(this.#minLinkQuality, sample.linkQuality)
    if (sample.mode && sample.mode !== 'Unknown') {
      if (this.#mode !== undefined && sample.mode !== this.#mode) this.#modeChanges++
      this.#mode = sample.mode
      if (!this.#modes.includes(sample.mode)) this.#modes.push(sample.mode)
    }
    this.#failsafe ||= sample.failsafe
  }

  /** A status text the vehicle sent during the flight. */
  addMessage(severity: number, text: string): void {
    if (severity <= MAV_SEVERITY.ERROR) this.#errorMessages++
    const a = alert(text)
    if (a !== null && !this.#alerts.includes(a)) this.#alerts.push(a)
    this.#missionComplete ||= isMissionComplete(text)
  }

  /** The vehicle's state as it armed: its mode, battery, GPS, EKF, vibration and link. */
  armedProperties(): FlightProperties {
    const first = this.#first
    const p: FlightProperties = {}
    if (first.mode) p.flight_mode = first.mode
    if (first.voltage > 0) put(p, 'battery_voltage_v', first.voltage, 2)
    if (first.remaining > 0) p.battery_remaining_pct = first.remaining
    if (first.cells >= 2 && first.minCell > 0) {
      p.battery_cells = first.cells
      put(p, 'battery_min_cell_v', first.minCell, 3)
    }
    const fix = gpsFixName(first.gpsFix)
    if (fix !== null) p.gps_fix = fix
    if (first.gpsFix >= 1) p.gps_satellites = first.satellites
    if (first.gpsFix >= 3 && first.hdop > 0 && first.hdop < 50) put(p, 'gps_hdop', first.hdop, 2)
    put(p, 'ekf_variance', first.ekf, 3)
    put(p, 'vibration_ms2', first.vibration, 1)
    if (first.linkQuality > 0) p.link_quality_pct = first.linkQuality
    return p
  }

  /**
   * How the flight went, at its end: why it ended (disarmed, the link lost or closed, the app closed), its times,
   * distances, heights and speeds, the battery's use, GPS, EKF, vibration and link at their worst, the modes flown
   * and the alerts.
   */
  summary(endReason: string): FlightProperties {
    const p: FlightProperties = { end_reason: endReason, armed_before_connect: this.armedBeforeConnect }
    const aircraft = isAircraft(this.vehicle)
    const armedSeconds = (this.#lastSeen - this.start) / 1000
    put(p, 'armed_time_s', armedSeconds, 0)
    put(p, aircraft ? 'time_in_air_s' : 'time_moving_s', this.#timeInAir, 0)
    // each time in its units too ("2 min 20 sec"), to read; the seconds are for sums and averages
    p.armed_time = duration(armedSeconds)
    p[aircraft ? 'time_in_air' : 'time_moving'] = duration(this.#timeInAir)

    put(p, 'distance_m', this.#distance, 0)
    if (this.#origin) put(p, 'max_distance_from_home_m', this.#maxHomeDistance, 0)
    if (this.vehicle === 'Sub') put(p, 'max_depth_m', Math.max(0, -this.#minAltitude), 1)
    else if (aircraft) put(p, 'max_altitude_m', this.#maxAltitude, 1)
    put(p, 'max_ground_speed_mps', this.#maxGroundSpeed, 1)
    if (this.#timeInAir > 0) put(p, 'avg_ground_speed_mps', this.#distance / this.#timeInAir, 1)
    if (this.#maxAirSpeed > 0) put(p, 'max_airspeed_mps', this.#maxAirSpeed, 1)
    if (aircraft || this.vehicle === 'Sub') {
      put(p, 'max_climb_rate_mps', this.#maxClimb, 1)
      put(p, 'max_descent_rate_mps', this.#maxDescent, 1)
    }
    if (aircraft) put(p, 'max_tilt_deg', this.#maxTilt, 0)

    if (this.#startVoltage > 0) {
      put(p, 'battery_start_v', this.#startVoltage, 2)
      put(p, 'battery_end_v', this.#endVoltage, 2)
      put(p, 'battery_min_v', this.#minVoltage, 2)
    }
    if (this.#startRemaining > 0) {
      p.battery_start_pct = this.#startRemaining
      p.battery_end_pct = this.#endRemaining
      p.battery_used_pct = Math.max(0, this.#startRemaining - this.#endRemaining)
    }
    const usedMah = this.#startUsedMah >= 0 ? this.#endUsedMah - this.#startUsedMah : 0
    if (usedMah > 0) put(p, 'battery_used_mah', usedMah, 0)
    if (this.#cells >= 2) {
      p.battery_cells = this.#cells
      put(p, 'battery_min_cell_v', this.#minCell, 3)
    }
    // mAh over the time armed: 1 mAh is 3.6 A s
    if (usedMah > 0 && armedSeconds > 0) put(p, 'avg_current_a', (usedMah * 3.6) / armedSeconds, 1)
    if (this.#maxCurrent > 0) put(p, 'max_current_a', this.#maxCurrent, 1)
    if (this.#maxPower > 0) put(p, 'max_power_w', this.#maxPower, 0)
    const energyWh = this.#startUsedWh >= 0 ? this.#endUsedWh - this.#startUsedWh : 0
    if (energyWh > 0) put(p, 'energy_used_wh', energyWh, 1)
    if (this.#distance >= MIN_DISTANCE_FOR_RATE) {
      const km = this.#distance / 1000
      if (energyWh > 0) put(p, 'wh_per_km', energyWh / km, 1)
      if (usedMah > 0) put(p, 'mah_per_km', usedMah / km, 0)
    }

    if (this.#gpsSeen) {
      p.gps_min_satellites = this.#minSatellites
      p.gps_worst_fix = gpsFixName(this.#worstFix) ?? String(this.#worstFix)
      p.gps_fix_lost = this.#fixLost
      if (this.#maxHdop > 0) put(p, 'gps_max_hdop', this.#maxHdop, 2)
    }
    put(p, 'max_ekf_variance', this.#maxEkf, 3)
    put(p, 'max_vibration_ms2', this.#maxVibration, 1)
    if (this.#startClipping >= 0) p.vibration_clipping = Math.max(0, this.#endClipping - this.#startClipping)
    if (this.#minLinkQuality <= 100) p.min_link_quality_pct = this.#minLinkQuality
    p.link_lost_count = this.#linkLostCount
    put(p, 'link_lost_s', this.#linkLostSeconds, 0)
    p.link_lost_time = duration(this.#linkLostSeconds)

    p.flight_modes = [...this.#modes]
    p.mode_changes = this.#modeChanges
    if (this.#mode !== undefined) p.end_mode = this.#mode
    p.failsafe = this.#failsafe
    p.alerts = [...this.#alerts]
    p.error_messages = this.#errorMessages
    p.mission_complete = this.#missionComplete
    return p
  }
}
