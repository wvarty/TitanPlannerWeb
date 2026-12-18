/** Geotag Photos: TP SingleLocation.cs, VehicleLocation.cs and PictureInformation.cs. */

/** Where the vehicle was at one message of its log. */
export interface LogLocation {
  /** ms since 1970, UTC */
  time: number
  /** ms on the autopilot's own clock, or `time` where the log doesn't say. What stands between two messages. */
  clock: number
  lat: number
  lng: number
  /** meters above sea level */
  altAmsl: number
  /** meters above home. Left out where the log doesn't have it. */
  relAlt?: number | undefined
  /** what the GPS itself gave, above sea level. Left out where the log doesn't have it. */
  gpsAlt?: number | undefined
  /** what the rangefinder measured */
  sAlt: number
  /** degrees */
  roll: number
  pitch: number
  yaw: number
}

export interface FlightLog {
  /** in the order of time */
  positions: LogLocation[]
  /** the CAM and TRIG messages, in the order of the log */
  cam: LogLocation[]
  trig: LogLocation[]
}

export interface PhotoFile {
  path: string
  /** the file's name without its folder */
  name: string
  /** when the camera says it was taken, ms, its clock read as UTC; null where the file doesn't say */
  time: number | null
}

/** A photo and where it was taken. */
export interface MatchedPhoto extends LogLocation {
  path: string
  name: string
  shot: number | null
}

/** One line of what is done, for the person. */
export type Say = (line: string) => void

/** Which altitude a photo gets. TP SingleLocation.getAltitude, with the altitude of home under the heights above it. */
export interface AltitudeChoice {
  /** the GPS's own */
  gps: boolean
  /** above sea level; else above home, over `home` */
  amsl: boolean
  home: number
}
export function altitudeOf(p: LogLocation, a: AltitudeChoice): number {
  if (a.gps && p.gpsAlt !== undefined) return p.gpsAlt
  if (a.gps || a.amsl || p.relAlt === undefined) return p.altAmsl
  return a.home + p.relAlt
}

/** "IMG_0001" of "IMG_0001.JPG". TP Path.GetFileNameWithoutExtension. */
export const withoutExtension = (name: string): string => name.replace(/\.[^.]*$/, '')
