/**
 * One vehicle's state, by TP's names. TP ExtLibs/ArduPilot/CurrentState.cs.
 * Everything is SI (TP multiplies into display units here; see util/units.ts). Times are ms since 1970.
 */
import { qualityOf } from '../link/recent-loss.ts'
import type { MavFrame } from '../mavlink/frame.ts'
import { MAV_DATA_STREAM, MAV_POWER_STATUS, MAV_SEVERITY } from '../mavlink/generated/enums.ts'
import { Emitter } from '../util/event.ts'
import { SI_UNITS, type DisplayUnits } from '../util/units.ts'
import type { Firmware, VehicleContext } from './context.ts'
import { geoFenceDistance } from './fence-distance.ts'
import { MIN_DATE, NO_VERSION, StateFields } from './fields.ts'
import { classify, round } from './flight-info.ts'
import { emptySample, FlightRecord, type FlightSample } from './flight-record.ts'
import type { LatLngAlt } from './geo.ts'
import { dispatch, isForVehicle } from './handlers.ts'
import { Internals } from './internals.ts'
import { MavlinkSensors } from './sensors.ts'
import { sharedState, type SharedState } from './shared.ts'
import { speechConversion } from './speech.ts'
import { STATE_STRINGS, type StateStrings } from './strings.ts'

/** The settings TP's CurrentState reads, by TP's names. */
export interface StateOptions {
  /** a NAMED_VALUE_FLOAT from any component of the vehicle counts */
  propagateNamedFloats: boolean
  /** status texts of this MAV_SEVERITY or worse go to messageHigh */
  severity: number
  /** don't report a missing RC receiver */
  norcreceiver: boolean
  speechenable: boolean
  speech_armed_only: boolean
  speechmodeenabled: boolean
  speechmode: string
  speechwaypointenabled: boolean
  speechwaypoint: string
  /** the mode and waypoint texts are spoken for the selected vehicle only, its status texts for every one */
  selected: boolean
  /** says a text */
  speak: ((text: string) => void) | undefined
  /** for the numbers in spoken texts */
  units: DisplayUnits
  /** FLTMODE1's Values (MODE1 for a rover) from downloaded parameter metadata, for mode names newer than the built-in ones */
  modeValues: string | undefined
  strings: StateStrings
}

export type VehicleClass = 'Unknown' | 'Copter' | 'Plane' | 'Rover' | 'Tracker'

export interface StateMessage {
  time: number
  message: string
  severity: number
}
/** A REQUEST_DATA_STREAM TP sends. */
export interface StreamRequest {
  /** MAV_DATA_STREAM */
  stream: number
  /** Hz; what -1 means is the link's */
  rate: number
}

const deg2rad = Math.PI / 180
const METERS_PER_DEGREE = 111319.5
const MAX_MESSAGES = 1000
/** the flight is sampled this often for its extremes, and its link is down after this without a packet */
const FLIGHT_SAMPLE_INTERVAL = 200
const FLIGHT_LINK_TIMEOUT = 2000
/**
 * How often the distance is counted and the ground speed under which the vehicle is taken as standing still (both
 * ArduPilot's AP_OSD), and the longest telemetry gap counted at the speed before it.
 */
const DISTANCE_COUNT_SECONDS = 0.1
const STANDING_STILL_SPEED = 0.178
const LONGEST_GAP_SECONDS = 10

const positive = (degrees: number): number => (degrees < 0 ? degrees + 360 : degrees)
const strength = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z)
/** DateTime.Second */
const secondOf = (ms: number): number => ((Math.floor(ms / 1000) % 60) + 60) % 60

/** Meters on a flat earth, as TP's DistToHome and DistFromMovingBase. */
const flatDistance = (from: LatLngAlt, lat: number, lng: number): number => {
  const north = Math.abs(from.lat - lat) * METERS_PER_DEGREE
  const east = Math.abs(from.lng - lng) * METERS_PER_DEGREE * Math.cos(Math.abs(from.lat) * deg2rad)
  return Math.sqrt(north * north + east * east)
}

/**
 * The height above home, in meters. `alt` is what is shown, which Alt AMSL turns into the height above sea level: what is
 * sent, or decided by a height, goes by this one.
 */
export const aboveHome = (s: { alt: number; altoffsethome: number }): number => s.alt + s.altoffsethome

export class CurrentState extends StateFields {
  readonly sensors_enabled = new MavlinkSensors()
  readonly sensors_health = new MavlinkSensors()
  readonly sensors_present = new MavlinkSensors()
  /** the vehicle's status texts, the newest last */
  messages: StateMessage[] = []
  readonly options: StateOptions = {
    propagateNamedFloats: true, severity: 4, norcreceiver: false, speechenable: false, speech_armed_only: false,
    speechmodeenabled: false, speechmode: '', speechwaypointenabled: false, speechwaypoint: '', selected: true, speak: undefined,
    units: SI_UNITS, modeValues: undefined, strings: STATE_STRINGS,
  }
  readonly #vehicle: VehicleContext
  readonly #shared: SharedState
  readonly #x: Internals
  readonly #flightStarted = new Emitter<FlightRecord>()
  readonly #flightEnded = new Emitter<{ flight: FlightRecord; reason: string }>()
  readonly #statusText = new Emitter<{ severity: number; text: string }>()
  readonly #streamsDue = new Emitter<StreamRequest[]>()
  readonly #updated = new Emitter<CurrentState>()

  constructor(vehicle: VehicleContext, shared: SharedState = sharedState) {
    super()
    this.#vehicle = vehicle
    this.#shared = shared
    this.#x = new Internals(vehicle.now())
    this.resetInternals()
  }

  get vehicle(): VehicleContext {
    return this.#vehicle
  }
  get shared(): SharedState {
    return this.#shared
  }

  /** A vehicle armed, or was first heard armed (`armedBeforeConnect`). */
  onFlightStarted(listener: (flight: FlightRecord) => void): () => void {
    return this.#flightStarted.event(listener)
  }
  /** A flight ended, and why: disarmed, disconnected (its link closed or its vehicles cleared) or app_closed. */
  onFlightEnded(listener: (e: { flight: FlightRecord; reason: string }) => void): () => void {
    return this.#flightEnded.event(listener)
  }
  /** A whole status text of this vehicle's. For a gimbal or other component, hand it to the vehicle shown with addComponentText. */
  onStatusText(listener: (e: { severity: number; text: string }) => void): () => void {
    return this.#statusText.event(listener)
  }
  /** TP asks for the streams when they have not been asked for in 38 seconds. Not raised in playback. */
  onStreamsDue(listener: (requests: StreamRequest[]) => void): () => void {
    return this.#streamsDue.event(listener)
  }
  /** After each update (csCallBack). */
  onUpdated(listener: (cs: CurrentState) => void): () => void {
    return this.#updated.event(listener)
  }

  // ---- vehicle

  get firmware(): Firmware {
    return this.#vehicle.firmware
  }
  get vehicleClass(): VehicleClass {
    switch (this.firmware) {
      case 'ArduPlane':
      case 'Ateryx': return 'Plane'
      case 'ArduRover': return 'Rover'
      case 'ArduCopter2':
      case 'ArduSub': return 'Copter' // most mission overlap with copter
      case 'ArduTracker': return 'Tracker'
      default: return 'Unknown'
    }
  }
  get connected(): boolean {
    return this.#vehicle.connected || this.#vehicle.playback
  }
  get prearmstatus(): boolean {
    return this.connected && (this.sensors_health.prearm || !this.sensors_enabled.prearm)
  }
  get KIndex(): number {
    return this.#shared.kIndex
  }

  // ---- attitude and position

  get yaw(): number {
    return this.#x.yaw
  }
  set yaw(v: number) {
    this.#x.yaw = positive(v)
  }
  get groundcourse(): number {
    return this.#x.groundcourse
  }
  set groundcourse(v: number) {
    this.#x.groundcourse = positive(v)
  }
  get alt(): number {
    return this.#x.alt - this.altoffsethome
  }
  set alt(v: number) {
    const x = this.#x
    x.alt = v
    const seconds = (this.datetime - x.lastalt) / 1000
    // check update rate, and ensure time hasn't gone backwards
    if ((seconds >= 0.2 && x.oldalt !== this.alt) || x.lastalt > this.datetime) {
      const rate = (this.alt - x.oldalt) / seconds
      // not if VFR_HUD gives it, which is more accurate
      if (!x.gotVFR) this.climbrate = rate
      this.verticalspeed = Math.abs(rate) === Infinity ? 0 : rate
      x.lastalt = this.datetime
      x.oldalt = this.alt
    }
  }
  get altasl(): number {
    return this.#x.altasl
  }
  set altasl(v: number) {
    this.#x.altasl = v
  }
  get horizondist(): number {
    return 3570 * Math.sqrt(this.alt)
  }
  get altd1000(): number {
    return (this.alt / 1000) % 10
  }
  get altd100(): number {
    return (this.alt / 100) % 10
  }
  get targetaltd100(): number {
    return (this.targetalt / 100) % 10
  }
  get vlen(): number {
    return strength(this.vx, this.vy, this.vz)
  }
  get gpshdopvdop(): string {
    return `HDOP: ${this.gpshdop.toFixed(1)} VDOP: ${this.gpsvdop.toFixed(1)}`
  }
  get satcountB(): number {
    return this.satcount + this.satcount2
  }

  // ---- speeds

  get airspeed(): number {
    return this.#x.airspeed
  }
  set airspeed(v: number) {
    const x = this.#x
    x.airspeed = v
    const seconds = (this.datetime - x.lastairspeedupdate) / 1000
    if ((seconds >= 0.2 && x.oldairspeed !== v) || x.lastairspeedupdate > this.datetime) {
      const rate = (v - x.oldairspeed) / seconds
      x.accelAir = Math.abs(rate) === Infinity ? 0 : rate
      x.lastairspeedupdate = this.datetime
      x.oldairspeed = v
    }
    const min = this.#vehicle.params.value('AIRSPEED_MIN')
    if (min !== undefined) this.lowairspeed = v < min
  }
  get accel_air(): number {
    return this.#x.accelAir
  }
  set accel_air(v: number) {
    this.#x.accelAir = v
  }
  get groundspeed(): number {
    return this.#x.groundspeed
  }
  set groundspeed(v: number) {
    this.#x.groundspeed = v
    const min = this.#vehicle.params.value('AIRSPEED_MIN')
    if (min !== undefined) this.lowgroundspeed = v < min
  }
  get verticalspeed(): number {
    return Number.isNaN(this.#x.verticalspeed) ? 0 : this.#x.verticalspeed
  }
  set verticalspeed(v: number) {
    this.#x.verticalspeed = v
  }
  get verticalspeed_fpm(): number {
    return this.vz * -3.28084 * 60
  }
  get climbrate(): number {
    return this.#x.climbrate
  }
  set climbrate(v: number) {
    this.#x.climbrate = v
  }
  get glide_ratio(): number {
    return Math.sqrt(this.vx * this.vx + this.vy * this.vy) / this.vz
  }

  // ---- sensors

  get accelsq(): number {
    return strength(this.ax, this.ay, this.az) / 1000
  }
  get accelsq2(): number {
    return strength(this.ax2, this.ay2, this.az2) / 1000
  }
  get accelsq3(): number {
    return strength(this.ax3, this.ay3, this.az3) / 1000
  }
  get gyrosq(): number {
    return strength(this.gx, this.gy, this.gz)
  }
  get gyrosq2(): number {
    return strength(this.gx2, this.gy2, this.gz2)
  }
  get gyrosq3(): number {
    return strength(this.gx3, this.gy3, this.gz3)
  }
  get magfield(): number {
    return strength(this.mx, this.my, this.mz)
  }
  get magfield2(): number {
    return strength(this.mx2, this.my2, this.mz2)
  }
  get magfield3(): number {
    return strength(this.mx3, this.my3, this.mz3)
  }
  get sonarrange(): number {
    return this.#x.sonarrange
  }
  set sonarrange(v: number) {
    this.#x.sonarrange = v
  }
  get ter_curalt(): number {
    return this.#x.terCuralt
  }
  set ter_curalt(v: number) {
    this.#x.terCuralt = v
  }
  get ter_alt(): number {
    return this.#x.terAlt
  }
  set ter_alt(v: number) {
    this.#x.terAlt = v
  }
  get QNH(): number {
    const kelvin = 15 + 273.15
    return this.press_abs / Math.exp(Math.log(1 - this.altasl / (153.8462 * kelvin)) / 0.190259)
  }

  // ---- outputs

  /** Percent of the servo's travel from its trim, unless something has set it. */
  #channelPercent(set: number, channel: number, out: number): number {
    if (set !== -1) return set
    const p = this.#vehicle.params
    const min = p.value(`SERVO${channel}_MIN`)
    const trim = p.value(`SERVO${channel}_TRIM`)
    const max = p.value(`SERVO${channel}_MAX`)
    const reversed = p.value(`SERVO${channel}_REVERSED`)
    if (min !== undefined && trim !== undefined && max !== undefined && reversed !== undefined) {
      const diff = out - trim
      return (diff / (diff < 0 ? trim - min : max - trim)) * (reversed === 1 ? -100 : 100)
    }
    return out === 0 ? 0 : ((out - 1500) / 500) * 100
  }
  get ch1percent(): number {
    return this.#channelPercent(this.#x.ch1percent, 1, this.ch1out)
  }
  set ch1percent(v: number) {
    this.#x.ch1percent = v
  }
  get ch3percent(): number {
    return this.#channelPercent(this.#x.ch3percent, 3, this.ch3out)
  }
  set ch3percent(v: number) {
    this.#x.ch3percent = v
  }

  // ---- navigation

  get crit_AOA(): number {
    const v = this.#vehicle.params.value('AOA_CRIT')
    return v === undefined ? 25 : Math.trunc(v)
  }
  get wp_dist(): number {
    return this.#x.wpdist
  }
  set wp_dist(v: number) {
    this.#x.wpdist = v
  }
  get alt_error(): number {
    return this.#x.altError
  }
  set alt_error(v: number) {
    if (this.#x.altError === v) return
    this.#x.altError = v
    this.targetalt = round(this.alt + v)
  }
  get ber_error(): number {
    return this.target_bearing - this.yaw
  }
  get aspd_error(): number {
    return this.#x.aspdError
  }
  set aspd_error(v: number) {
    if (this.#x.aspdError === v) return
    this.#x.aspdError = v
    this.targetairspeed = round(this.airspeed + v)
  }
  /** seconds to the waypoint */
  get tot(): number {
    return this.groundspeed <= 0 ? 0 : Math.trunc(this.wp_dist / this.groundspeed)
  }
  /** seconds to home */
  get toh(): number {
    return this.groundspeed <= 0 ? 0 : Math.trunc(this.DistToHome / this.groundspeed)
  }
  get distTraveled(): number {
    return this.#x.distTraveled
  }
  set distTraveled(v: number) {
    this.#x.distTraveled = v
  }
  /** minutes, with the seconds as its hundredths */
  get timeInAirMinSec(): number {
    return Math.trunc(this.timeInAir / 60) + (this.timeInAir % 60) / 100
  }
  get turnrate(): number {
    return this.groundspeed <= 1 ? 0 : (this.roll * 9.80665) / this.groundspeed
  }
  get turng(): number {
    return 1 / Math.cos(deg2rad * this.roll)
  }
  get radius(): number {
    return this.groundspeed <= 1 ? 0 : (this.groundspeed * this.groundspeed) / (9.80665 * Math.tan(this.roll * deg2rad))
  }

  // ---- messages

  /** the newest status text */
  get message(): string {
    return this.messages.at(-1)?.message ?? ''
  }
  /** The text to warn with, for 10 seconds; '' for none. */
  get messageHigh(): string {
    const now = this.#vehicle.now()
    // a playback moved back has not shown it yet
    if (now > this.#x.messageHighTime + 10000 || now < this.#x.messageHighTime) return ''
    return this.#x.messageHigh.replace(/[^\x20-\x7e]/g, '')
  }
  set messageHigh(v: string | undefined) {
    if (!v || this.messageHigh === v) return
    this.#x.messageHighTime = this.#vehicle.now()
    this.#x.messageHigh = v
    this.messageHighSeverity = MAV_SEVERITY.EMERGENCY
  }
  #listMessage(message: string, severity: number): void {
    this.messages.push({ time: this.#vehicle.now(), message, severity })
    while (this.messages.length > MAX_MESSAGES) this.messages.shift()
  }
  /** Whether a text goes to messageHigh, and as what. TP MAVLinkInterface.cs ProcessStatusText. */
  #highSeverity(severity: number, text: string): number | undefined {
    if (severity <= this.options.severity) return severity
    return /^(Tuning|PreArm|Arm):/.test(text) ? MAV_SEVERITY.EMERGENCY : undefined
  }
  /** A whole status text of this vehicle's, as handle() adds them. */
  addStatusText(severity: number, text: string): void {
    this.#listMessage(text, severity)
    const high = this.#highSeverity(severity, text)
    if (high !== undefined) {
      this.messageHigh = text
      this.messageHighSeverity = high
      // no PreArm messages out loud
      if (this.options.speechenable && !text.startsWith('PreArm:')) this.options.speak?.(text)
    }
    this.#statusText.emit({ severity, text })
  }
  /** A text of another component of the same system (a gimbal), shown under this vehicle with the component's number. */
  addComponentText(compid: number, severity: number, text: string): void {
    const shown = `${compid} : ${text}`
    this.#listMessage(shown, severity)
    const high = this.#highSeverity(severity, text)
    if (high === undefined) return
    this.messageHigh = shown
    this.messageHighSeverity = high
  }

  // ---- battery

  get battery_voltage(): number {
    return this.#x.batteryVoltage
  }
  set battery_voltage(v: number) {
    this.#x.batteryVoltage = v
  }
  get battery_voltage2(): number {
    return this.#x.batteryVoltage2
  }
  set battery_voltage2(v: number) {
    this.#x.batteryVoltage2 = v
  }
  get battery_remaining(): number {
    return this.#x.batteryRemaining
  }
  set battery_remaining(v: number) {
    this.#x.batteryRemaining = v < 0 || v > 100 ? 0 : v
  }
  get current(): number {
    return this.#x.current
  }
  set current(v: number) {
    // -1 centiamp is no sensor. Others may be below zero: recuperation in ArduPlane
    this.#x.current = Math.fround(v) === Math.fround(-0.01) ? 0 : v
  }
  get current2(): number {
    return this.#x.current2
  }
  set current2(v: number) {
    const x = this.#x
    if (x.lastcurrent2 === MIN_DATE) x.lastcurrent2 = this.datetime
    if (v < 0) return
    this.battery_usedmah2 += (v * 1000 * (this.datetime - x.lastcurrent2)) / 3600000
    x.current2 = v
    x.lastcurrent2 = this.datetime
  }
  get watts(): number {
    return this.battery_voltage * this.current
  }
  /** The cost per km of a draw per hour (mA, W) at the ground speed now; 0 at 1 m/s or less, where it runs to infinity. */
  #perKm(perHour: number): number {
    return this.groundspeed <= 1 ? 0 : perHour / (this.groundspeed * 3.6)
  }
  get battery_mahperkm(): number {
    return this.#perKm(this.current * 1000)
  }
  get battery_whperkm(): number {
    return this.#perKm(this.watts)
  }
  get battery_kmleft(): number {
    const perKm = this.battery_mahperkm
    if (!(perKm > 0)) return 0
    return ((100 / (100 - this.battery_remaining)) * this.battery_usedmah - this.battery_usedmah) / perKm
  }

  // ---- places

  get HomeLocation(): LatLngAlt {
    return this.#x.home
  }
  set HomeLocation(v: LatLngAlt) {
    this.#x.home = v
  }
  get HomeAlt(): number {
    return this.HomeLocation.alt
  }
  get PlannedHomeLocation(): LatLngAlt {
    return this.#shared.PlannedHomeLocation
  }
  set PlannedHomeLocation(v: LatLngAlt) {
    this.#shared.PlannedHomeLocation = v
  }
  get TrackerLocation(): LatLngAlt {
    return this.#shared.tracker.lng !== 0 ? this.#shared.tracker : this.HomeLocation
  }
  set TrackerLocation(v: LatLngAlt) {
    this.#shared.tracker = v
  }
  /** the moving base */
  get Base(): LatLngAlt {
    return this.#x.base
  }
  set Base(v: LatLngAlt) {
    const b = this.#x.base
    if (b.lat !== v.lat || b.lng !== v.lng || b.alt !== v.alt) this.#x.base = v
  }
  get Location(): LatLngAlt {
    const l = this.#x.location
    if (l.lat !== this.lat || l.lng !== this.lng || l.alt !== this.altasl)
      this.#x.location = { lat: this.lat, lng: this.lng, alt: this.altasl }
    return this.#x.location
  }
  get gimballat(): number {
    return this.GimbalPoint?.lat ?? 0
  }
  get gimballng(): number {
    return this.GimbalPoint?.lng ?? 0
  }
  get GeoFenceDist(): number {
    return geoFenceDistance(this.#vehicle.fence, this.Location, this.HomeLocation)
  }
  get DistToHome(): number {
    const home = this.TrackerLocation
    if ((this.lat === 0 && this.lng === 0) || home.lat === 0) return 0
    return flatDistance(home, this.lat, this.lng)
  }
  get DistFromMovingBase(): number {
    if (this.lat === 0 && this.lng === 0) return 0
    return flatDistance(this.Base, this.lat, this.lng)
  }
  get ELToMAV(): number {
    const dist = this.DistToHome
    return dist === 0 ? 0 : Math.atan((this.altasl - this.TrackerLocation.alt) / dist) / deg2rad
  }
  get AZToMAV(): number {
    if (this.DistToHome === 0) return 0
    const home = this.TrackerLocation
    const north = (home.lat - this.lat) / Math.cos(Math.abs(home.lat) * deg2rad)
    return positive(90 + Math.atan2(north, this.lng - home.lng) / deg2rad)
  }

  // ---- radio

  get localsnrdb(): number {
    return (this.rssi - this.noise) / 1.9
  }
  get remotesnrdb(): number {
    return (this.remrssi - this.remnoise) / 1.9
  }
  /** Meters the radio could still reach, less a fade margin of 5 dB. */
  get DistRSSIRemain(): number {
    if (this.localsnrdb === 0) return 0
    return this.DistToHome * 2 ** ((Math.min(this.localsnrdb, this.remotesnrdb) - 5) / 6)
  }

  // ---- packets

  /**
   * Takes a packet. Give it every one on the link: those of other vehicles are left out here, but a radio's status
   * counts for every vehicle, and any packet lets a status text go whose last part never came.
   */
  handle(frame: MavFrame): void {
    const v = this.#vehicle
    // the vehicle's clock, which times the distance and the time in the air
    if (frame.sysid === v.sysid && frame.compid === v.compid) this.datetime = v.playback ? frame.time : v.now()
    if (isForVehicle(this, frame)) dispatch(this, frame, this.#x)

    const texts = this.#x.texts
    let whole: string | null = null
    const isText = frame.sysid === v.sysid && frame.compid === v.compid && frame.is('STATUSTEXT')
    const severity = isText ? frame.as('STATUSTEXT').severity : 0
    if (isText) {
      const { id, chunk_seq } = frame.as('STATUSTEXT')
      whole = texts.add(frame.sysid, frame.compid, { severity, text: frame.raw('text'), id, chunk_seq }, v.now())
    }
    // anything older that never got all of its chunks goes ahead of this one
    if (texts.hasPending) for (const late of texts.takeExpired(v.now())) this.addStatusText(late.severity, late.text)
    if (whole !== null) this.addStatusText(severity, whole)
  }

  // ---- the flight going on

  /** The flight going on, null while disarmed. */
  getFlight(): FlightRecord | null {
    return this.#x.flight
  }
  startFlight(armedBeforeConnect: boolean): void {
    const kind = classify(this.#vehicle.aptype)
    if (kind === 'None') return
    const now = this.#vehicle.now()
    const flight = new FlightRecord(kind, this.#flightSampleNow(now, true), armedBeforeConnect)
    this.#x.flightSampled = now
    this.#x.flight = flight
    this.#flightStarted.emit(flight)
  }
  /** Ends the flight going on, if there is one: as the vehicle disarms ("disarmed"), its link closes ("disconnected") or the app does ("app_closed"). */
  endFlight(reason: string): void {
    const flight = this.#x.flight
    if (!flight) return
    this.#x.flight = null
    // the state it disarmed in; a link closing or the app leaves the last one
    if (reason === 'disarmed') flight.add(this.#flightSampleNow(this.#vehicle.now(), true))
    this.#flightEnded.emit({ flight, reason })
  }
  #sampleFlight(now: number): void {
    const x = this.#x
    if (!x.flight || Math.abs(now - x.flightSampled) < FLIGHT_SAMPLE_INTERVAL) return
    x.flightSampled = now
    x.flight.add(this.#flightSampleNow(now, now - this.#vehicle.lastValidPacket < FLIGHT_LINK_TIMEOUT))
  }
  #flightSampleNow(now: number, linkOk: boolean): FlightSample {
    const sample = emptySample(now, linkOk)
    if (!linkOk) return sample
    sample.mode = this.mode
    sample.altitude = this.alt
    sample.groundSpeed = this.groundspeed
    sample.airSpeed = this.airspeed
    sample.climbRate = this.climbrate
    sample.hasPosition = this.lat !== 0 || this.lng !== 0
    sample.lat = this.lat
    sample.lng = this.lng
    sample.roll = this.roll
    sample.pitch = this.pitch
    sample.timeInAir = this.timeSinceArmInAir
    sample.distance = this.distTraveled
    sample.voltage = this.battery_voltage
    sample.current = this.current
    sample.remaining = this.battery_remaining
    sample.usedMah = this.battery_usedmah
    sample.usedWh = this.battery_usedwh
    // the cells, where the monitor reports them: one without sends the battery's voltage in the first
    const cells = [
      this.battery_cell1, this.battery_cell2, this.battery_cell3, this.battery_cell4, this.battery_cell5, this.battery_cell6,
      this.battery_cell7, this.battery_cell8, this.battery_cell9, this.battery_cell10, this.battery_cell11, this.battery_cell12,
      this.battery_cell13, this.battery_cell14,
    ].filter((c) => c > 0)
    if (cells.length >= 2 && cells.every((c) => c >= 2 && c <= 5)) {
      sample.cells = cells.length
      sample.minCell = Math.min(...cells)
    }
    sample.gpsFix = this.gpsstatus
    sample.satellites = this.satcount
    sample.hdop = this.gpshdop
    sample.ekf = this.ekfstatus
    sample.vibration = Math.max(this.vibex, this.vibey, this.vibez)
    sample.clipping = this.vibeclip0 + this.vibeclip1 + this.vibeclip2
    sample.linkQuality = this.linkqualitygcs
    sample.failsafe = this.failsafe
    return sample
  }

  // ---- update

  /** What the passing of time changes. Call it 10 to 20 times a second. TP UpdateCurrentSettings. */
  update(now: number = this.#vehicle.now(), updatenow = false): void {
    const x = this.#x
    const v = this.#vehicle
    if (now > x.lastupdate + 50 || now < x.lastupdate || updatenow) {
      x.lastupdate = now
      if (v.lastValidPacket > 0) {
        const quiet = now - v.lastValidPacket
        // over the last two seconds (RecentLoss), and 100 only with nothing lost: TP's counts fade over minutes and are
        // cut down to a whole number, so one lost packet kept it at 99 for minutes (docs/parity/link-automatic.md)
        const quality = qualityOf(v.packetsNotLost, v.packetsLost)
        // TP MainV2.SerialReader "attenuate the link qualty over time": times 0.8 each second with no packet. TP does
        // it once a second while this sets it back from the counts many times a second, so it shows 100 with a dip
        // each second until 10 s have passed; here it falls as TP meant it to (docs/parity/link-automatic.md).
        this.linkqualitygcs = quiet > 10000 ? 0 : quiet >= 1000 ? Math.trunc(quality * 0.8 ** Math.floor(quiet / 1000)) : quality
      }
      this.#countDistanceTraveled()
      if (secondOf(this.datetime) !== secondOf(x.lastsecondcounter)) {
        x.lastsecondcounter = this.datetime
        // throttle is up, or groundspeed is > 3 m/s
        if ((this.ch3percent > 12 || this.groundspeed > 3) && this.armed) {
          this.timeInAir++
          this.timeSinceArmInAir++
        }
        if (!x.gotwind) this.dowindcalc()
      }
      this.#sampleFlight(now)
      if (this.#streamsDue.size > 0 && v.connected && !v.playback && !(x.lastdata + 8000 > now)) {
        x.lastdata = now + 30000 // prevent flooding
        this.#streamsDue.emit(this.streamRequests())
      }
    }
    this.#updated.emit(this)
  }

  /** The streams TP asks for, at the rates set. */
  streamRequests(): StreamRequest[] {
    return [
      { stream: MAV_DATA_STREAM.EXTENDED_STATUS, rate: this.ratestatus },
      { stream: MAV_DATA_STREAM.POSITION, rate: this.rateposition },
      { stream: MAV_DATA_STREAM.EXTRA1, rate: this.rateattitude },
      { stream: MAV_DATA_STREAM.EXTRA2, rate: this.rateattitude },
      { stream: MAV_DATA_STREAM.EXTRA3, rate: this.ratesensors },
      { stream: MAV_DATA_STREAM.RAW_SENSORS, rate: this.ratesensors },
      { stream: MAV_DATA_STREAM.RC_CHANNELS, rate: this.raterc },
    ]
  }

  /**
   * As ArduPilot's OSD does (AP_OSD::update_stats): every 100 ms, the ground speed times the time since the last
   * count, while armed. Timed by the telemetry's own clock, so a log played back counts as it was flown.
   */
  #countDistanceTraveled(): void {
    const x = this.#x
    const last = x.distTraveledTime
    const seconds = (this.datetime - last) / 1000
    if (last !== MIN_DATE && seconds >= 0 && seconds < DISTANCE_COUNT_SECONDS) return
    x.distTraveledTime = this.datetime
    if (!this.armed || last === MIN_DATE || seconds <= 0 || this.groundspeed < STANDING_STILL_SPEED) return
    // a long gap in the telemetry is not taken as flown at the speed before it
    x.distTraveled += this.groundspeed * Math.min(seconds, LONGEST_GAP_SECONDS)
  }

  /** The wind from air and ground speed, for a vehicle that sends none: a fixed gain observer (Ryan Beall, 8FEB10). */
  dowindcalc(): void {
    const x = this.#x
    const Kw = 0.01
    if (this.airspeed < 1 || this.groundspeed < 1) return
    const level = this.airspeed * Math.cos(this.pitch * deg2rad)
    const heading = this.yaw * deg2rad
    const course = this.groundcourse * deg2rad
    x.windNorth += Kw * (level * Math.cos(heading) - this.groundspeed * Math.cos(course) - x.windNorth)
    x.windEast += Kw * (level * Math.sin(heading) - this.groundspeed * Math.sin(course) - x.windEast)
    this.wind_dir = (Math.atan2(x.windEast, x.windNorth) / deg2rad + 360) % 360
    this.wind_vel = Math.sqrt(x.windEast ** 2 + x.windNorth ** 2)
  }

  /** As a connection starts. TP ResetInternals. */
  resetInternals(): void {
    const x = this.#x
    const rates = this.#shared.rates
    x.lastekfstatusreport = undefined
    this.mode = 'Unknown'
    x.mode = 99999
    this.messages = []
    x.useLocation = false
    this.rateattitude = rates.attitude
    this.rateposition = rates.position
    this.ratestatus = rates.status
    this.ratesensors = rates.sensors
    this.raterc = rates.rc
    this.datetime = MIN_DATE
    this.battery_usedmah = 0
    x.distTraveled = 0
    x.distTraveledTime = MIN_DATE
    this.timeInAir = 0
    this.version = NO_VERSION
    this.voltageflag = MAV_POWER_STATUS.USB_CONNECTED
    this.capabilities = 0
  }

  /** Says one of the user's texts ("{mode}"), if speech is on. */
  say(enabled: boolean, text: string): void {
    const o = this.options
    if (o.speak && o.selected && o.speechenable && enabled && (this.armed || !o.speech_armed_only)) o.speak(speechConversion(this, text))
  }
}

const NOT_STATE = new Set(['options', 'messages', 'vehicle', 'shared'])
let names: readonly string[] | undefined

/**
 * Every public field and getter by TP's name, structured-clone safe. Places, the version and the sensor flags are
 * plain objects, the same ones until they change; uid is in decimal. Left out: `messages`, which has its own event.
 */
export function snapshot(cs: CurrentState): Record<string, unknown> {
  names ??= [
    ...Object.keys(cs),
    ...Object.entries(Object.getOwnPropertyDescriptors(CurrentState.prototype)).flatMap(([n, d]) => (d.get ? [n] : [])),
  ].filter((n) => !NOT_STATE.has(n))
  const out: Record<string, unknown> = {}
  for (const name of names) {
    const v = cs[name as keyof CurrentState] as unknown
    out[name] = typeof v === 'bigint' ? v.toString() : v instanceof MavlinkSensors ? v.plain() : v
  }
  return out
}
