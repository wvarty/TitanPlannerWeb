/** What Geotag Photos is set to and has found. It stays while the app runs, as a window closed by mistake would lose it. */
import { create } from 'zustand'
import type { GeotagMatch, GeotagProgress } from '@tgcs/core/api/services-geotag.ts'
import { showError } from '../../components/index.ts'
import { desktop, link, readSetting, services } from '../../stores/index.ts'
import { withProgress } from '../maps/progress.tsx'

export type Way = 'cam' | 'trig' | 'time'
export interface GeotagState {
  log: string
  folder: string
  by: Way
  offset: number
  camPositions: boolean
  dropStart: number
  dropEnd: number
  minShutter: number
  shutterLag: number
  secondGps: boolean
  /** each way has its own */
  camGpsAlt: boolean
  trigGpsAlt: boolean
  amsl: boolean
  home: number
  along: number
  across: number
  turned: number
  lines: readonly string[]
  match: GeotagMatch | undefined
  /** the photo shown */
  shown: string | undefined
}
/** TP Georefimage.Designer.cs, but for the camera: its 200 degrees across is none, so it is the one of the last survey, with its top ahead as a survey has it. */
const defaults = (): GeotagState => ({
  log: '', folder: '', by: 'cam', offset: 0, camPositions: false, dropStart: 0, dropEnd: 0, minShutter: 0.5, shutterLag: 0, secondGps: false,
  camGpsAlt: false, trigGpsAlt: false, amsl: true, home: 0, along: readSetting('camera_fovv', 43), across: readSetting('camera_fovh', 63), turned: 0, lines: [], match: undefined, shown: undefined,
})
export const useGeotag = create<GeotagState>(defaults)
const MOST_LINES = 5000
export const say = (...lines: string[]) => useGeotag.setState((s) => ({ lines: [...s.lines, ...lines].slice(-MOST_LINES) }))
/** What was matched no longer holds once what it was matched from or with is changed. */
export const change = (c: Partial<GeotagState>) => useGeotag.setState({ ...c, match: undefined, shown: undefined })

export const photosWithGpsAlt = (s: GeotagState): boolean => (s.by === 'cam' ? s.camGpsAlt : s.by === 'trig' && s.trigGpsAlt)
export function matchRequest(s: GeotagState) {
  return {
    log: s.log, folder: s.folder, by: s.by, offset: s.offset, camPositions: s.camPositions, dropStart: s.dropStart, dropEnd: s.dropEnd, minShutter: s.minShutter, shutterLag: s.shutterLag,
    secondGps: s.secondGps, altitude: { gps: photosWithGpsAlt(s), amsl: s.amsl, home: s.home }, camera: { along: s.along, across: s.across, turned: s.turned },
  }
}

const folderOf = (path: string): string => path.replace(/[\\/][^\\/]*$/, '')
export async function browseLog(): Promise<void> {
  const path = await desktop.call('file.choosePath', { title: 'Flight log', filters: [{ name: 'Logs', extensions: ['bin', 'log', 'tlog', 'BIN', 'LOG'] }], directory: false, ...(useGeotag.getState().log && { folder: folderOf(useGeotag.getState().log) }) })
  if (path) change({ log: path })
}
export async function browseFolder(): Promise<void> {
  const { log, folder } = useGeotag.getState()
  const path = await desktop.call('file.choosePath', { title: 'Photos', filters: [], directory: true, ...((folder || log) && { folder: folder || folderOf(log) }) })
  if (!path) return
  change({ folder: path })
  const found = await services.call('geotag.folder', { folder: path })
  if (found.offset !== null) change({ offset: found.offset })
  say(`${found.photos} photos in ${path}`)
}

/** Runs a piece of work with its progress and Cancel over the window, and what it says in the output. */
async function work<T>(title: string, run: (o: { signal: AbortSignal; onProgress(p: GeotagProgress): void }) => Promise<T>): Promise<T | undefined> {
  let stopped: AbortSignal | undefined
  try {
    return await withProgress(title, ({ signal, onProgress }) => {
      stopped = signal
      return run({ signal, onProgress: (p) => {
        if (p.lines?.length) say(...p.lines)
        onProgress(p)
      } })
    })
  } catch (e) {
    if (stopped?.aborted) say('Cancelled')
    else {
      say(`Error ${e instanceof Error ? e.message : String(e)}`)
      showError(title, e)
    }
    return undefined
  }
}
const ready = (s: GeotagState): boolean => {
  if (s.log && s.folder) return true
  say('Choose the flight’s log and the folder its photos are in first.')
  return false
}
export async function estimate(): Promise<void> {
  const s = useGeotag.getState()
  if (!ready(s)) return
  const r = await work('Estimate', (o) => services.call('geotag.estimate', { log: s.log, folder: s.folder }, o))
  if (!r || r.offset === null) return
  change({ offset: r.offset })
  say(`Offset around :  ${r.offset}`)
}
export async function matchPhotos(): Promise<void> {
  const s = useGeotag.getState()
  if (!ready(s)) return
  change({})
  const match = await work('Match Photos', (o) => services.call('geotag.match', matchRequest(s), o))
  if (!match) return
  useGeotag.setState({ match })
  // the web server shows them, as TP's does: httpGeoRefKML
  link.call('web.georef', { folder: s.folder }).catch((e: unknown) => say(`The web server does not have them: ${e instanceof Error ? e.message : String(e)}`))
}
export async function tagPhotos(): Promise<void> {
  const { folder, match } = useGeotag.getState()
  const photos = match?.photos
  if (!photos) return
  const r = await work('Tag Photos', (o) => services.call('geotag.tag', { folder, photos: photos.map(({ path, lat, lng, alt }) => ({ path, lat, lng, alt })) }, o))
  if (!r) return
  if (r.cancelled) say(`Cancelled: ${r.tagged} of ${photos.length} photos are tagged, in ${r.folder}`)
  else if (r.failed) say(`${r.tagged} of ${photos.length} photos are tagged, in ${r.folder}. ${r.failed} could not be`)
  else say(`The photos are tagged: they are in ${r.folder}`)
}
export const openKml = (): Promise<void> => services.call('geotag.openKml', { folder: useGeotag.getState().folder }).catch((e: unknown) => showError('Open KML', e))
