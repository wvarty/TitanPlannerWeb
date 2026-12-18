import { MIN_DATE } from './fields.ts'
import type { FlightRecord } from './flight-record.ts'
import type { LatLngAlt } from './geo.ts'
import { StatusTextAssembler } from './statustext.ts'

/** What TP keeps in CurrentState's private fields: the values behind its properties, and the handlers' memory. */
export class Internals {
  // behind properties
  airspeed = 0
  accelAir = 0
  alt = 0
  altError = 0
  altasl = 0
  aspdError = 0
  base: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
  batteryRemaining = 0
  batteryVoltage = 0
  batteryVoltage2 = 0
  /** -1 when nothing has set it and the servo output gives it */
  ch1percent = -1
  ch3percent = -1
  climbrate = 0
  current = 0
  current2 = 0
  distTraveled = 0
  groundcourse = 0
  groundspeed = 0
  home: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
  location: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
  messageHigh = ''
  messageHighTime = MIN_DATE
  sonarrange = 0
  terAlt = 0
  terCuralt = 0
  verticalspeed = 0
  wpdist = 0
  yaw = 0

  // memory
  readonly texts = new StatusTextAssembler()
  /** custom_mode the mode's name was last looked up for */
  mode = 99999
  oldalt = 0
  lastalt = MIN_DATE
  oldairspeed = 0
  lastairspeedupdate = MIN_DATE
  lastcurrent2 = MIN_DATE
  distTraveledTime = MIN_DATE
  /** VFR_HUD gives the climb rate */
  gotVFR = false
  /** WIND gives the wind */
  gotwind = false
  /** GLOBAL_POSITION_INT gives the position, not GPS_RAW_INT */
  useLocation = false
  /** the DISTANCE_SENSOR that gives sonarrange; -1 when RANGEFINDER does */
  rangefinderAltIndex = Infinity
  /** when EKF_STATUS_REPORT last came, by the packets' time; it is preferred over ESTIMATOR_STATUS */
  lastekfstatusreport: number | undefined
  imutime = 0
  lastimutime = MIN_DATE
  cachedAirspeedMin = 0
  lastAirspeedMinCheck = MIN_DATE
  heartbeatSeen = false
  flight: FlightRecord | null = null
  flightSampled = MIN_DATE
  windNorth = 0
  windEast = 0
  lastdata = MIN_DATE
  lastsecondcounter: number
  lastupdate: number

  constructor(now: number) {
    this.lastsecondcounter = now
    this.lastupdate = now
  }
}
