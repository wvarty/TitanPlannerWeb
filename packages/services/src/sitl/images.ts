/** Where a simulator program and its default parameters come from. TP SITL.GetSITLImage and GetDefaultConfig. */
import { constants, type Stats } from 'node:fs'
import { chmod, copyFile, cp, mkdir, readFile, rename, rm, stat, utimes } from 'node:fs/promises'
import { basename, extname, join, normalize } from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { downloadFiles, get, type DownloadItem, type DownloadProgress, type Fetch } from '../http.ts'
import { writeAtomic } from '../files.ts'
import { defaultParamFiles, parseVehicleInfo } from './vehicle-info.ts'

export type Vehicle = 'copter' | 'plane' | 'rover' | 'sub'
export type Release = 'DEV' | 'BETA' | 'OFFICIAL' | 'asDownloaded'
type Kind = Vehicle | 'heli' | 'tracker'

const ROOT = 'https://firmware.ardupilot.org/Tools/MissionPlanner/'
const MANIFEST = 'https://firmware.ardupilot.org/manifest.json.gz'
const AUTOTEST = 'https://raw.githubusercontent.com/ArduPilot/ardupilot/master/Tools/autotest/'
/** what the Windows builds need beside them */
const CYGWIN = ['cygatomic-1', 'cyggcc_s-1', 'cyggcc_s-seh-1', 'cyggomp-1', 'cygiconv-2', 'cygintl-8', 'cygquadmath-0', 'cygssp-0', 'cygstdc++-6', 'cygwin1']

const KINDS: Record<Kind, {
  /** the name on the server, what waf builds, and the vehicle in vehicleinfo.py */
  name: string; waf: string; info: string
  mavType: string
  /** the folder of the stable Windows build */
  stable: string | undefined
}> = {
  copter: { name: 'ArduCopter', waf: 'arducopter', info: 'ArduCopter', mavType: 'Copter', stable: 'CopterStable/' },
  heli: { name: 'ArduHeli', waf: 'arducopter-heli', info: 'Helicopter', mavType: 'HELICOPTER', stable: 'CopterStable/' },
  plane: { name: 'ArduPlane', waf: 'arduplane', info: 'ArduPlane', mavType: 'FIXED_WING', stable: 'PlaneStable/' },
  rover: { name: 'ArduRover', waf: 'ardurover', info: 'Rover', mavType: 'GROUND_ROVER', stable: 'RoverStable/' },
  // TP has no Sub tile; the server has only its newest Windows build
  sub: { name: 'ArduSub', waf: 'ardusub', info: 'ArduSub', mavType: 'SUBMARINE', stable: undefined },
  tracker: { name: 'AntennaTracker', waf: 'antennatracker', info: 'AntennaTracker', mavType: 'ANTENNA_TRACKER', stable: undefined },
}
/** The program for a model. Which models are helicopters is in vehicleinfo.py's options_for_frame. */
export const kindOf = (vehicle: Vehicle, model: string): Kind => (vehicle === 'copter' && /^heli|-heli$/.test(model) ? 'heli' : vehicle)
/** As kindOf, with the tracker's own program where there can be one. TP downloads none, and runs the model on the vehicle that was clicked. */
export async function programFor(vehicle: Vehicle, model: string, o: ImageOptions): Promise<Kind> {
  return model === 'tracker' && (o.own || (await bundledProgram('tracker', o))) ? 'tracker' : kindOf(vehicle, model)
}

export interface ImageOptions {
  fetch: Fetch
  /** TP's sitl folder: downloads, and a folder for each model to run in */
  dir: string
  /** the user's own program, folder of programs, or built ArduPilot tree */
  own: string | undefined
  /** the simulators that come with the app: `<platform>-<arch>/`, `default_params/`, `aircraft/` and vehicleinfo.py. */
  bundled?: string | undefined
  offline: boolean
  platform: NodeJS.Platform
  arch: string
  signal: AbortSignal
  progress: (p: { percent: number; text: string }) => void
}

const exists = (path: string): Promise<Stats | undefined> => stat(path).catch(() => undefined)

/** "0 KB", "2 KB", "1.0 MB". TP FileSetDownload.Size. */
export const sizeText = (bytes: number): string => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`)
/** "4.5/30.4 MB": the unit once. TP FileSetDownload.Progress. */
export function progressText(done: number, total: number): string {
  if (total <= 0) return sizeText(done)
  if (total >= 1024 * 1024) return `${(done / 1024 / 1024).toFixed(1)}/${(total / 1024 / 1024).toFixed(1)} MB`
  return `${Math.ceil(done / 1024)}/${Math.ceil(total / 1024)} KB`
}
export const percentOf = (done: number, total: number): number => (total <= 0 ? 100 : Math.min(100, Math.trunc((done * 100) / total)))
const describe = (p: DownloadProgress) => ({
  percent: percentOf(p.done, p.total),
  text: `Downloading ${p.file}: ${progressText(p.done, p.total)}, ${sizeText(p.bytesPerSecond)}/s`,
})

async function bundledProgram(kind: Kind, o: ImageOptions): Promise<string | undefined> {
  if (!o.bundled) return undefined
  const path = join(o.bundled, `${o.platform}-${o.arch}`, `${KINDS[kind].waf}${o.platform === 'win32' ? '.exe' : ''}`)
  return (await exists(path))?.isFile() ? path : undefined
}

/**
 * The simulator to run: one that came with the app, or a file in our own folder. What comes with the app is the stable one: Stable needs
 * no download, where Titan Planner gets it at each start. The others are downloaded; macOS has nothing to download, so there it is for all.
 */
export async function simulatorImage(kind: Kind, release: Release, o: ImageOptions): Promise<string> {
  const k = KINDS[kind]
  if (o.own) return copyOwn(await findOwn(o.own, k), join(o.dir, 'own'))
  const bundled = await bundledProgram(kind, o)
  if (bundled && (release === 'OFFICIAL' || o.platform === 'darwin')) return bundled
  const windows = o.platform === 'win32'
  const path = join(o.dir, windows ? `${k.name}.exe` : k.name)
  if (release === 'asDownloaded' || o.offline) {
    if (await exists(path)) return path
    if (bundled) return bundled
    throw new Error(`${basename(path)} has not been downloaded`)
  }
  if (windows) {
    const folder = release === 'DEV' ? '' : release === 'BETA' ? 'Beta/' : k.stable
    if (folder === undefined) throw new Error(`There is no stable ${k.name} simulator for Windows: choose Latest (Dev)`)
    const items: DownloadItem[] = [
      { url: `${ROOT}sitl/${folder}${k.name}.elf`, path },
      ...CYGWIN.map((f) => ({ url: `${ROOT}sitl/${folder}${encodeURIComponent(f)}.dll`, path: join(o.dir, `${f}.dll`) })),
    ]
    await downloadFiles(o.fetch, items, o.signal, (p) => o.progress(describe(p)))
    return path
  }
  // TP sends every ARM computer here, Windows ones included; those run the Windows build
  const platform = o.platform !== 'linux' ? undefined : o.arch === 'x64' ? 'SITL_x86_64_linux_gnu' : o.arch.startsWith('arm') ? 'SITL_arm_linux_gnueabihf' : undefined
  if (!platform) {
    throw new Error('ArduPilot has no simulator to download for this computer. Build it from the ArduPilot source and choose that folder in the SITL settings.')
  }
  o.progress({ percent: -1, text: 'Finding the simulator' })
  try {
    const { data } = await get(o.fetch, MANIFEST, { signal: o.signal })
    const manifest = JSON.parse((await promisify(gunzip)(data)).toString('utf8')) as { firmware?: Record<string, unknown>[] }
    const entry = manifest.firmware?.find((f) =>
      f['platform'] === platform && f['mav-type'] === k.mavType && f['mav-firmware-version-type'] === release && typeof f['url'] === 'string')
    if (!entry) throw new Error(`ArduPilot's list has no ${k.name} simulator for this computer`)
    await downloadFiles(o.fetch, [{ url: entry['url'] as string, path }], o.signal, (p) => o.progress(describe(p)))
    await chmod(path, 0o755)
  } catch (e) {
    o.signal.throwIfAborted()
    if (!(await exists(path))) throw e
  }
  return path
}

const treeOf = (own: string): string => join(own, 'build', 'sitl', 'bin')

/** TP's BundledPath search, in a folder or in an ArduPilot tree that has been built. */
async function findOwn(own: string, k: { name: string; waf: string }): Promise<string> {
  const s = await exists(own)
  if (s?.isFile()) return own
  if (!s) throw new Error(`The SITL folder ${own} does not exist`)
  for (const dir of [treeOf(own), own]) {
    for (const name of [k.waf, k.name]) {
      for (const file of [name, `${name}.exe`, `lib${name}.so`, `${name}.so`, `${name}.elf`]) {
        for (const path of [join(dir, file), join(dir, file.toLowerCase())]) if ((await exists(path))?.isFile()) return path
      }
    }
  }
  throw new Error(`There is no ${k.waf} in ${own}`)
}

/** Runs from a copy, so that building again doesn't change a program that is running. */
async function copyOwn(from: string, dir: string): Promise<string> {
  const to = join(dir, basename(from))
  const [a, b] = await Promise.all([stat(from), exists(to)])
  if (b && b.size === a.size && Math.abs(b.mtimeMs - a.mtimeMs) < 2000) return to
  await mkdir(dir, { recursive: true })
  const tmp = `${to}.new`
  await rm(tmp, { force: true })
  await copyFile(from, tmp, constants.COPYFILE_FICLONE)
  await chmod(tmp, 0o755)
  await utimes(tmp, a.atime, a.mtime)
  await rename(tmp, to)
  return to
}

const autotestOf = async (own: string): Promise<string | undefined> => {
  const dir = join(own, 'Tools', 'autotest')
  return (await exists(join(dir, 'pysim', 'vehicleinfo.py'))) ? dir : undefined
}

/** The default parameters for a model, as one file's text; empty when it has none or they can't be had. `image`: the simulator they are for. */
export async function defaultParams(kind: Kind, model: string, o: ImageOptions, image: string): Promise<string> {
  const tree = o.own ? await autotestOf(o.own) : undefined
  const bundled = !o.own && image === (await bundledProgram(kind, o)) ? o.bundled : undefined
  // a tree's own go with the program that was built from it, and so do those that come with the app
  const read = async (file: string, url: string): Promise<string | undefined> => {
    if (tree) return readFile(join(tree, file), 'utf8').catch(() => undefined)
    if (bundled) return readFile(file === 'vehicleinfo.py' ? join(bundled, file) : join(bundled, 'default_params', basename(file)), 'utf8').catch(() => undefined)
    const path = join(o.dir, file)
    if (!o.offline) {
      try {
        await writeAtomic(path, (await get(o.fetch, url, { signal: o.signal, timeout: 15_000 })).data)
      } catch {
        o.signal.throwIfAborted()
      }
    }
    return readFile(path, 'utf8').catch(() => undefined)
  }
  o.progress({ percent: -1, text: 'Getting the default parameters' })
  const info = await read(tree ? join('pysim', 'vehicleinfo.py') : 'vehicleinfo.py', `${ROOT}vehicleinfo.py`)
  if (info === undefined) return ''
  let files: string[]
  try {
    files = defaultParamFiles(parseVehicleInfo(info), KINDS[kind].info, model)
  } catch {
    return ''
  }
  let text = ''
  for (const f of files) {
    if (!/^[\w./-]+$/.test(f) || normalize(f).startsWith('..') || f.startsWith('/') || !['.parm', '.param'].includes(extname(f))) continue
    const part = await read(f, AUTOTEST + f)
    if (part !== undefined) text += `${part.trimEnd()}\n`
  }
  return text
}

/**
 * JSBSim reads its aircraft from the folder that --autotest-dir names, and ArduPilot writes its script there (SIM_JSBSim.cpp):
 * a copy in the model's folder. False when there is no such aircraft to copy.
 */
export async function copyAircraft(model: string, cwd: string, o: ImageOptions): Promise<boolean> {
  const name = model.split(':')[1] || 'Rascal'
  if (name.startsWith('.')) return false
  const from = o.own ? await autotestOf(o.own) : o.bundled
  if (!from || !(await exists(join(from, 'aircraft', name)))) return false
  await cp(join(from, 'aircraft', name), join(cwd, 'aircraft', name), { recursive: true })
  return true
}
