/** Geotag Photos: matching the photos of a flight with its log, and copies of them with where they were taken. TP GeoRef/georefimage.cs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

/** `lines` are what TP writes in the window's output, in the order they came. */
export interface GeotagProgress extends Progress { lines?: string[] }

export interface GeotagPhoto {
  path: string
  name: string
  lat: number
  lng: number
  /** the altitude it gets in its copy, meters */
  alt: number
  altAmsl: number
  roll: number
  yaw: number
  /** the ground it covers: lower left, lower right, upper right, upper left of the photo */
  footprint: { lat: number; lng: number }[]
}
export interface GeotagMatch {
  /** the flight: longitude, latitude */
  path: [number, number][]
  /** where the log says a photo was taken or the camera fired */
  marks: { lat: number; lng: number; altAmsl: number; roll: number }[]
  /** null where they could not be matched: the lines say why */
  photos: GeotagPhoto[] | null
}

const angle = z.number().min(1).max(179)
export const geotagMethods = {
  /** A folder of photos: how many it has, and the time offset an earlier match left in its files. */
  'geotag.folder': method(z.object({ folder: z.string() })).returns<{ photos: number; offset: number | null }>(),
  /** Seconds the camera's clock was ahead of UTC; null where there is nothing to go by. */
  'geotag.estimate': method(z.object({ log: z.string(), folder: z.string() })).returns<{ offset: number | null }, GeotagProgress>(),
  /** Finds where each photo was taken and writes location.csv, .kml, .gpx and the others into their folder. Cancelled, it writes nothing. */
  'geotag.match': method(z.object({
    log: z.string(), folder: z.string(),
    by: z.enum(['cam', 'trig', 'time']),
    /** by time: seconds the camera's clock was ahead, and whether the positions are those of the CAM messages */
    offset: z.number().min(-4e9).max(4e9), camPositions: z.boolean(),
    dropStart: z.number().int().min(0).max(900), dropEnd: z.number().int().min(0).max(900),
    /** seconds, and milliseconds */
    minShutter: z.number().min(0).max(99), shutterLag: z.number().int().min(0).max(100_000),
    secondGps: z.boolean(),
    altitude: z.object({ gps: z.boolean(), amsl: z.boolean(), home: z.number() }),
    camera: z.object({ along: angle, across: angle, turned: z.number().min(-180).max(180) }),
  })).returns<GeotagMatch, GeotagProgress>(),
  /** Writes a copy of each photo, with where it was taken, into the folder's `geotagged`. The photos themselves are not changed. */
  'geotag.tag': method(z.object({
    folder: z.string(), photos: z.array(z.object({ path: z.string(), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), alt: z.number() })).min(1),
  })).returns<{ folder: string; tagged: number; failed: number; cancelled: boolean }, GeotagProgress>(),
  /** Opens the folder's location.kml with the program the system has for it. */
  'geotag.openKml': method(z.object({ folder: z.string() })).returns<void>(),
  /** A JPEG's bytes, to show it; null for a TIFF, which a page can't. */
  'geotag.photo': method(z.object({ path: z.string() })).returns<Uint8Array<ArrayBuffer> | null>(),
} as const
