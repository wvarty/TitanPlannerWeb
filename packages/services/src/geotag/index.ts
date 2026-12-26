/** Geotag Photos: the files' side of it. TP GeoRef/georefimage.cs and GeoRefImageBase.cs. */
import { execFile } from 'node:child_process'
import { mkdir, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { geotagMethods, type GeotagProgress } from '@tgcs/core/api/services-geotag.ts'
import {
  altitudeOf, estimateOffset, footprint, isJpeg, matchByCam, matchByTime, matchByTrigger, offsetIn, readPhoto, reportFiles, tagPhoto,
  type FlightLog, type PhotoFile, type ReportPhoto,
} from '@tgcs/core/geotag/index.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import type { Elevation } from '../elevation/elevation.ts'
import { readFlight } from './log.ts'

const PHOTO = /\.(jpe?g|tiff?)$/i
const HEAD = 256 * 1024
const AT_ONCE = 8
type Progress = (p: GeotagProgress) => void

async function photosIn(folder: string): Promise<string[]> {
  const found = await readdir(folder, { withFileTypes: true })
  // macOS leaves "._IMG_0001.JPG" beside each file on a card that isn't its own
  return found.filter((f) => f.isFile() && PHOTO.test(f.name) && !f.name.startsWith('._')).map((f) => join(folder, f.name))
}
async function timeOf(path: string): Promise<number | null> {
  const file = await open(path)
  try {
    const head = new Uint8Array(HEAD)
    const { bytesRead } = await file.read(head, 0, HEAD, 0)
    const start = head.subarray(0, bytesRead)
    // a TIFF's tags can be at its end
    const time = readPhoto(start).time ?? (bytesRead === HEAD && !isJpeg(start) ? readPhoto(await readFile(path)).time : undefined)
    return time ?? null
  } catch {
    return null
  } finally {
    await file.close()
  }
}

/** Opens a file with the program the system has for it, without a shell in between. */
function openFile(path: string): Promise<void> {
  const [program, args] = process.platform === 'win32' ? ['explorer.exe', [path]] : process.platform === 'darwin' ? ['open', [path]] : ['xdg-open', [path]]
  return new Promise((done, failed) => {
    execFile(program, args, (e, _out, err) => {
      // explorer ends with 1 also when it did open it
      if (e && !(process.platform === 'win32' && e.code === 1)) failed(new Error(err.trim() || e.message))
      else done()
    })
  })
}

export interface GeotagFiles {
  elevation: Pick<Elevation, 'altitude'>
  open?: (path: string) => Promise<void>
}
export function geotagHandlers({ elevation, open: openWith = openFile }: GeotagFiles): Handlers<typeof geotagMethods> {
  // Estimate and then Match read the same log
  let last: { key: string; flight: FlightLog } | undefined
  async function flightOf(path: string, secondGps: boolean, signal: AbortSignal, progress: Progress): Promise<FlightLog> {
    const { size, mtimeMs } = await stat(path)
    const key = [path, size, mtimeMs, secondGps].join('|')
    if (last?.key !== key) last = { key, flight: await readFlight(path, secondGps, signal, (x) => { progress({ percent: Math.round(x * 60), text: 'Reading the log' }) }) }
    return last.flight
  }
  async function filesOf(folder: string, signal: AbortSignal, progress: Progress): Promise<PhotoFile[]> {
    const paths = await photosIn(folder)
    const out: PhotoFile[] = []
    for (let i = 0; i < paths.length; i += AT_ONCE) {
      signal.throwIfAborted()
      out.push(...(await Promise.all(paths.slice(i, i + AT_ONCE).map(async (path) => ({ path, name: basename(path), time: await timeOf(path) })))))
      progress({ percent: 60 + Math.round((out.length / paths.length) * 20), text: `Reading the photos: ${out.length} of ${paths.length}` })
    }
    return out
  }

  return {
    'geotag.folder': async ({ folder }) => {
      const read = (name: string) => readFile(join(folder, name), 'utf8').catch(() => '')
      const offset = offsetIn(await read('location.tel')) ?? offsetIn(await read('location.txt'))
      return { photos: (await photosIn(folder)).length, offset: offset ?? null }
    },
    'geotag.estimate': async ({ log, folder }, { signal, progress }) => {
      const lines: string[] = []
      const flight = await flightOf(log, false, signal, progress)
      const offset = estimateOffset(await filesOf(folder, signal, progress), flight, (l) => { lines.push(l) })
      progress({ percent: 100, text: '', lines })
      return { offset: offset ?? null }
    },
    'geotag.match': async (p, { signal, progress }) => {
      const lines: string[] = []
      const say = (line: string) => { lines.push(line) }
      const flight = await flightOf(p.log, p.secondGps, signal, progress)
      const files = await filesOf(p.folder, signal, progress)
      const marks = p.by === 'trig' ? flight.trig : flight.cam
      const path = flight.positions.length ? flight.positions : marks
      const answer = { path: path.map((l): [number, number] => [l.lng, l.lat]), marks: marks.map(({ lat, lng, altAmsl, roll }) => ({ lat, lng, altAmsl, roll })) }
      const fail = (why?: string) => {
        if (why) say(why)
        progress({ percent: 100, text: '', lines })
        return { ...answer, photos: null }
      }
      if (!files.length) return fail('There are no photos in the folder: it looks for .jpg and .tif files')
      const { amsl } = p.altitude
      const found = p.by === 'cam' ? matchByCam(files, flight, { ...p, amsl }, say) : p.by === 'trig' ? matchByTrigger(files, flight, { ...p, amsl }, say)
        : matchByTime(files, p.camPositions ? flight.cam : flight.positions, p.offset, say)
      if (!found?.length) return fail('No photo was matched with the log.')

      // the ground of home stands in where the elevation isn't known
      await elevation.altitude(found[0]!.lat, found[0]!.lng).catch(() => null)
      const photos: ReportPhoto[] = []
      for (const photo of found) {
        signal.throwIfAborted()
        const home = photo.altAmsl - (photo.relAlt ?? 0)
        const ground = async (lat: number, lng: number) => (await elevation.altitude(lat, lng, 'later').catch(() => null))?.alt ?? home
        photos.push({ ...photo, footprint: await footprint(photo, p.camera, ground) })
        if (photos.length % 20 === 0) progress({ percent: 80 + Math.round((photos.length / found.length) * 18), text: `Working out footprints: ${photos.length} of ${found.length}` })
      }
      const reports = reportFiles(photos, path, { altitude: p.altitude, offset: p.by === 'time' ? p.offset : 0, turned: p.camera.turned })
      signal.throwIfAborted()
      for (const r of reports) await writeFile(join(p.folder, r.name), r.text)
      say(`${photos.length} of ${files.length} photos matched. Written beside them: ${reports.map((r) => r.name).join(', ')}`)
      progress({ percent: 100, text: '', lines })
      return { ...answer, photos: photos.map((x) => ({ path: x.path, name: x.name, lat: x.lat, lng: x.lng, alt: altitudeOf(x, p.altitude), altAmsl: x.altAmsl, roll: x.roll, yaw: x.yaw, footprint: x.footprint })) }
    },
    'geotag.tag': async ({ folder, photos }, { signal, progress }) => {
      const to = join(folder, 'geotagged')
      const lines: string[] = []
      for (const p of photos) if (resolve(dirname(p.path)) !== resolve(folder) || !PHOTO.test(p.path)) throw new Error(`${p.path} is not a photo of ${folder}`)
      await mkdir(to, { recursive: true })
      // an earlier run's copies go, and nothing else that is there
      const here = new Set((await photosIn(folder)).map((f) => basename(f)))
      for (const old of await photosIn(to)) if (here.has(basename(old))) await rm(old)
      let [tagged, failed] = [0, 0]
      for (const p of photos) {
        if (signal.aborted) break
        const name = basename(p.path)
        try {
          await writeFile(join(to, name), tagPhoto(await readFile(p.path), p))
          tagged++
          lines.push(`Photo ${name} tagged`)
        } catch (e) {
          failed++
          lines.push(`Photo ${name} NOT tagged: ${e instanceof Error ? e.message : String(e)}`)
        }
        progress({ percent: Math.round(((tagged + failed) / photos.length) * 100), text: `${tagged + failed} of ${photos.length} photos`, lines: lines.splice(0) })
      }
      return { folder: to, tagged, failed, cancelled: signal.aborted }
    },
    'geotag.openKml': async ({ folder }) => {
      const file = join(folder, 'location.kml')
      if (!(await stat(file).catch(() => undefined))?.isFile()) throw new Error('There is no location.kml in the folder yet: match the photos first')
      await openWith(file)
    },
    'geotag.photo': async ({ path }) => {
      if (!/\.jpe?g$/i.test(path)) return null
      const b = await readFile(path)
      return isJpeg(b) ? new Uint8Array(b) : null
    },
  }
}
