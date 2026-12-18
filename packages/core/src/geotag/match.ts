/** Which photo was taken where: by the camera's messages in the log, by its trigger's, or by time. TP GeoRefImageBase.cs. */
import { formatDouble } from '../mission/dotnet.ts'
import { withoutExtension, type FlightLog, type LogLocation, type MatchedPhoto, type PhotoFile, type Say } from './types.ts'

/** "2026:12:17 21:05:00", as a camera writes it. */
export const exifTime = (ms: number): string => new Date(ms).toISOString().slice(0, 19).replace('T', ' ').replaceAll('-', ':')

const names = new Intl.Collator('en', { numeric: true })
/** By time, then by name; those without a time first. TP compareFileByPhotoTime. */
export const comparePhotos = (a: PhotoFile, b: PhotoFile): number =>
  (a.time === b.time ? 0 : (a.time ?? -Infinity) - (b.time ?? -Infinity)) || names.compare(a.name, b.name)

/** For matching by order. A photo without a time can't be put in it, so the person is told. */
function inOrder(photos: readonly PhotoFile[], say: Say): PhotoFile[] {
  const untimed = photos.filter((p) => p.time === null).length
  if (untimed > 0) say(`${untimed} of the photos have no time in them: ${untimed === photos.length ? 'they go by their names' : 'they go first. Please take care'}`)
  return [...photos].sort(comparePhotos)
}

/** The location nearest to a time, less than half the window away; the later of two as near. TP LookForLocation. */
export function lookForLocation(time: number, locations: readonly LogLocation[], window = 2000): LogLocation | undefined {
  let lo = 0
  let hi = locations.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (locations[mid]!.time < time) lo = mid + 1
    else hi = mid
  }
  const after = locations[lo]
  const before = locations[lo - 1]
  const best = !before || (after && after.time - time <= time - before.time) ? after : before
  return best && Math.abs(best.time - time) < window / 2 ? best : undefined
}

const matched = (photo: PhotoFile, at: LogLocation): MatchedPhoto => ({ ...at, path: photo.path, name: photo.name, shot: photo.time })
const ms = (x: number): string => `${formatDouble(Math.round(x))} ms`

/** Each photo where the vehicle was at its time, less how far the camera's clock was ahead. TP doworkGPSOFFSET. */
export function matchByTime(photos: readonly PhotoFile[], locations: readonly LogLocation[], offset: number, say: Say): MatchedPhoto[] {
  const out: MatchedPhoto[] = []
  for (const photo of [...photos].sort(comparePhotos)) {
    const name = withoutExtension(photo.name)
    if (photo.time === null) {
      say(`Photo ${name} NOT PROCESSED. The file has no time in it`)
      continue
    }
    const time = photo.time - offset * 1000
    const at = lookForLocation(time, locations, 5000)
    if (!at) say(`Photo ${name} NOT PROCESSED. No GPS match in the log file. Please take care`)
    else {
      out.push(matched(photo, at))
      say(`Photo ${name} PROCESSED with GPS position found ${ms(at.time - time)} away`)
    }
  }
  return out
}

export interface OrderOptions {
  /** photos to leave out at either end */
  dropStart: number
  dropEnd: number
}
const dropEnds = (list: readonly LogLocation[], o: OrderOptions): LogLocation[] => list.slice(o.dropStart, Math.max(o.dropStart, list.length - o.dropEnd))

export interface CamOptions extends OrderOptions {
  /** seconds: a message sooner than this after another is the same photo reported twice */
  minShutter: number
  /** ms from the message to the photo */
  shutterLag: number
  /** take the altitude above sea level from the GPS's positions */
  amsl: boolean
}

/** The photos in their order, each with a CAM message in the log's. Undefined where it can't be done. TP doworkCAM. */
export function matchByCam(photos: readonly PhotoFile[], log: FlightLog, o: CamOptions, say: Say): MatchedPhoto[] | undefined {
  say(`Using AMSL Altitude ${o.amsl ? 'True' : 'False'}`)
  if (o.amsl || o.shutterLag > 0) {
    if (!log.positions.length) {
      say('The log has no GPS positions. Aborting....')
      return undefined
    }
    say(`Log locations : ${log.positions.length}`)
  }
  say(`Log Read with - ${log.cam.length} - CAM Messages found`)
  if (!log.cam.length) {
    say('Log file problem. No CAM messages. Aborting....')
    return undefined
  }
  const cam: LogLocation[] = []
  for (const c of dropEnds(log.cam, o)) {
    const since = cam.length ? (c.clock - cam.at(-1)!.clock) / 1000 : Infinity
    // the camera had taken the photo at the first of them
    if (since >= 0 && since < o.minShutter) say(`Possible Shutter speed issue - ${formatDouble(Number(since.toFixed(3)))}s`)
    else cam.push(c)
  }
  say(`Filtered - ${cam.length} - CAM Messages found`)
  if (photos.length !== cam.length) say(`CAM Msgs and Files discrepancy. Check it! files: ${photos.length} vs CAM msg: ${cam.length}`)

  const out: MatchedPhoto[] = []
  for (const [i, photo] of inOrder(photos, say).entries()) {
    const c = cam[i]
    const name = withoutExtension(photo.name)
    if (!c) {
      say(`Photo ${name} NOT PROCESSED. There is no CAM message for it`)
      continue
    }
    // the altitude of the GPS position nearest to it
    const amsl = (text: string): MatchedPhoto => {
      const gps = o.amsl ? lookForLocation(c.time, log.positions) : undefined
      const where = !o.amsl ? 'RelAlt' : gps ? `AMSL Alt ${ms(gps.time - c.time)} away` : 'AMSL Alt NOT found'
      say(`Photo ${name} ${text} ${where}`)
      return { ...matched(photo, c), ...(gps && { altAmsl: gps.altAmsl }) }
    }
    if (o.shutterLag === 0) {
      out.push(amsl(`processed from CAM Msg with 0 ms shutter lag.`))
      continue
    }
    const gps = lookForLocation(c.time + o.shutterLag, log.positions)
    if (!gps) say(`Photo ${name} NOT Processed. Time not found in log. Too large Shutter Lag? Try setting it to 0`)
    else if (gps.time - c.time > 2 * o.shutterLag) out.push(amsl('processed with CAM Msg. Shutter lag too small.'))
    else {
      out.push({ ...matched(photo, gps), roll: c.roll, pitch: c.pitch, yaw: c.yaw, sAlt: c.sAlt })
      say(`Photo ${name} processed with GPS Msg : ${ms(gps.time - c.time)} ahead of CAM Msg. ${o.amsl ? 'AMSL Alt' : 'RelAlt'}`)
    }
  }
  return out
}

/** The photos in their order, each with a TRIG message in the log's: only where there are as many. TP doworkTRIG. */
export function matchByTrigger(photos: readonly PhotoFile[], log: FlightLog, o: OrderOptions & { amsl: boolean }, say: Say): MatchedPhoto[] | undefined {
  say(`Using AMSL Altitude ${o.amsl ? 'True' : 'False'}`)
  say(`Log Read with - ${log.trig.length} - TRIG Messages found`)
  if (!log.trig.length) {
    say('Log file problem. No TRIG messages. Aborting....')
    return undefined
  }
  const trig = dropEnds(log.trig, o)
  say(`Filtered - ${trig.length} - TRIG Messages found`)
  if (photos.length !== trig.length) {
    say(`TRIG Msgs and Files discrepancy. Check it! files: ${photos.length} vs TRIG msg: ${trig.length}`)
    return undefined
  }
  return inOrder(photos, say).map((photo, i) => {
    say(`Photo ${withoutExtension(photo.name)} processed from TRIG Msg`)
    return matched(photo, trig[i]!)
  })
}

/**
 * How many seconds the camera's clock was ahead of UTC, about. TP EstimateOffset, which looks at the first four photos and
 * the last three. Undefined where there is nothing to go by.
 */
export function estimateOffset(photos: readonly PhotoFile[], log: FlightLog, say: Say): number | undefined {
  const timed = photos.filter((p) => p.time !== null).sort(comparePhotos) as (PhotoFile & { time: number })[]
  if (!timed.length) {
    say('No photo has the time it was taken in it')
    return undefined
  }
  // the camera's own messages say when the photos were taken, wherever the positions are to come from
  const [marks, kind] = log.cam.length ? [log.cam, 'CAM Msg'] : log.trig.length ? [log.trig, 'TRIG Msg'] : [log.positions, 'GPS Log Msg']
  if (!marks.length) {
    say('The log has no positions with a time')
    return undefined
  }
  const pairs: [number, number][] = []
  if (marks === log.positions) pairs.push([0, 0])
  else {
    const n = timed.length
    for (let i = 0; i < Math.min(4, n, marks.length); i++) pairs.push([i, i])
    for (let i = Math.max(4, n - 3); i < n; i++) if (marks.length - n + i >= 0) pairs.push([i, marks.length - n + i])
  }
  const found = pairs.map(([p, m]) => {
    const photo = timed[p]!
    const mark = marks[m]!
    const est = (photo.time - mark.time) / 1000
    say(`${p + 1} Picture ${withoutExtension(photo.name)} with DateTime: ${exifTime(photo.time)}`)
    say(`${m + 1} ${kind}: ${exifTime(mark.time)}`)
    say(`${p + 1} Est: ${formatDouble(Number(est.toFixed(3)))}`)
    return est
  }).sort((a, b) => a - b)
  if (marks === log.positions) say('The log has no camera messages: this takes the first photo to be from the log\'s first position')
  const half = found.length >> 1
  return Number((found.length % 2 ? found[half]! : (found[half - 1]! + found[half]!) / 2).toFixed(2))
}

/** The offset a match before this one wrote into its files: "#seconds offset - 36000" in location.tel, "seconds_offset: 36000" in an older location.txt. */
export function offsetIn(text: string): number | undefined {
  const m = /seconds[_ ]offset(?:: | - )([+-]?\d+(?:\.\d+)?)/.exec(text)
  return m ? Number(m[1]) : undefined
}
