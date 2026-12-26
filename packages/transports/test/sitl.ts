import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { createSocket } from 'node:dgram'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OWN = process.env['TGCS_SITL_DIR']
const TREE = OWN ?? '/Volumes/External/src/no-gps/.sitl/ardupilot'
/** what comes with the app: apps/desktop/resources/sitl/SOURCE.md */
const BUNDLED = fileURLToPath(new URL('../../../apps/desktop/resources/sitl', import.meta.url))
/** `defaults` is vehicleinfo.py's, in Tools/autotest; the tracker has none. */
const VEHICLES: Record<'copter' | 'heli' | 'plane' | 'quadplane' | 'rover' | 'sub' | 'tracker', { binary: string; model: string; defaults?: string }> = {
  copter: { binary: 'arducopter', model: '+', defaults: 'default_params/copter.parm' },
  heli: { binary: 'arducopter-heli', model: 'heli', defaults: 'default_params/copter-heli.parm' },
  plane: { binary: 'arduplane', model: 'plane', defaults: 'models/plane.parm' },
  quadplane: { binary: 'arduplane', model: 'quadplane', defaults: 'default_params/quadplane.parm' },
  rover: { binary: 'ardurover', model: 'rover', defaults: 'default_params/rover.parm' },
  sub: { binary: 'ardusub', model: 'vectored', defaults: 'default_params/sub.parm' },
  tracker: { binary: 'antennatracker', model: 'tracker' },
}
export type SitlVehicle = keyof typeof VEHICLES

export interface SitlOptions {
  vehicle: SitlVehicle
  speedup?: number
  /** ArduPilot's --model, another than the vehicle's usual: `calibration` turns as outputs 5 to 8 tell it */
  model?: string
  /** ArduPilot's -I, which sets the ports. Left out, the first free one from 20. */
  instance?: number
  home?: { lat: number; lng: number; alt: number; heading: number }
  /** set as defaults, over the vehicle's */
  params?: Record<string, number>
  /** more of ArduPilot's own, such as --serial5 */
  args?: string[]
}
export interface Sitl {
  host: string
  port: number
  /** its working directory, where it keeps its files: the SD card that MAVFTP shows */
  dir: string
  stop(): Promise<void>
}

/** The program and its default parameters: TGCS_SITL_DIR's tree, or else what comes with the app, or else the tree. */
async function find(vehicle: SitlVehicle): Promise<{ binary: string; defaults: string | undefined } | undefined> {
  const { binary, defaults } = VEHICLES[vehicle]
  const bundled = join(BUNDLED, `${process.platform}-${process.arch}`, binary)
  if (!OWN && existsSync(bundled)) return { binary: bundled, defaults: defaults && join(BUNDLED, 'default_params', basename(defaults)) }
  for (const board of (await readdir(join(TREE, 'build')).catch(() => [])).toSorted()) {
    const path = join(TREE, 'build', board, 'bin', binary)
    if (existsSync(path)) return { binary: path, defaults: defaults && join(TREE, 'Tools', 'autotest', defaults) }
  }
  return undefined
}
/** Why SITL can't run here, if it can't. */
export async function sitlMissing(vehicle: SitlVehicle): Promise<string | undefined> {
  // CI's runners are too slow to fly it in time; one with a tree of its own set still does
  if (process.env['CI'] && !OWN) return 'SITL is not flown on CI; set TGCS_SITL_DIR to fly it'
  const found = await find(vehicle)
  if (!found) return `no ${VEHICLES[vehicle].binary} in ${TREE}/build/*/bin; set TGCS_SITL_DIR to an ardupilot tree with SITL built`
  return !found.defaults || existsSync(found.defaults) ? undefined : `no ${found.defaults}; set TGCS_SITL_DIR to a whole ardupilot tree`
}

const canListen = (port: number, host: string) => new Promise<boolean>((done) => {
  const s = createServer().once('error', () => done(false)).listen(port, host, () => s.close(() => done(true)))
})
const canBind = (port: number) => new Promise<boolean>((done) => {
  const s = createSocket('udp4').once('error', () => done(false)).bind(port, () => s.close(() => done(true)))
})
async function isFree(instance: number): Promise<boolean> {
  for (const port of [5760, 5762, 5763])
    for (const host of ['0.0.0.0', '127.0.0.1']) if (!(await canListen(port + 10 * instance, host))) return false
  return canBind(5501 + 10 * instance)
}

// Its standard input is our end of a pipe that closes however we end, even killed: then it stops SITL and clears up.
const WRAPPER = `
trap '' INT TERM HUP
dir=$1; shift; cd "$dir"; exec 3<&0
"$@" </dev/null 3<&- & sitl=$!
{ cat <&3 >/dev/null; kill -9 $sitl; } 2>/dev/null & watch=$!
exec 3<&-
wait $sitl 2>/dev/null; code=$?
kill -9 $watch 2>/dev/null
rm -rf "$dir"
exit $code`

/** Runs ArduPilot in a directory of its own. It starts to fly, so to speak, when the first client connects. */
export async function startSitl(o: SitlOptions): Promise<Sitl> {
  const missing = await sitlMissing(o.vehicle)
  if (missing) throw new Error(missing)
  if (o.instance !== undefined) return launch(o, o.instance)
  for (let i = 20; i < 100; i++) {
    if (!(await isFree(i))) continue
    try {
      return await launch(o, i)
    } catch (e) {
      // someone took it in between
      if (!(e as Error).message.includes('bind failed')) throw e
    }
  }
  throw new Error('No free SITL instance from 20 to 99')
}

async function launch(o: SitlOptions, instance: number): Promise<Sitl> {
  const v = VEHICLES[o.vehicle]
  const dir = await mkdtemp(join(tmpdir(), 'tgcs-sitl-'))
  const found = (await find(o.vehicle))!
  await copyFile(found.binary, join(dir, v.binary))
  if (found.defaults) await copyFile(found.defaults, join(dir, basename(found.defaults)))
  await writeFile(join(dir, 'extra.parm'), Object.entries(o.params ?? {}).map(([k, n]) => `${k} ${n}\n`).join(''))
  // TP's home, from SITL.cs
  const { lat, lng, alt, heading } = o.home ?? { lat: -35.363261, lng: 149.16523, alt: 584, heading: 353 }
  const p = spawn('/bin/sh', ['-c', WRAPPER, 'sitl', dir, `./${v.binary}`,
    '--model', o.model ?? v.model, '--speedup', String(o.speedup ?? 1), `-I${instance}`, '--home', [lat, lng, alt, heading].join(','),
    '--defaults', [...(found.defaults ? [basename(found.defaults)] : []), 'extra.parm'].join(','), ...(o.args ?? [])])
  const closed = new Promise<void>((done) => void p.on('close', () => done()))
  let log = ''
  const stop = () => {
    p.stdin.end()
    return closed
  }
  p.stdin.on('error', () => {}) // it has ended already
  await new Promise<void>((resolve, reject) => {
    const fail = (why: string) => reject(new Error(`SITL ${why}:\n${log}`))
    const late = setTimeout(() => fail("didn't start in 60 s"), 60_000)
    const hear = (d: Buffer) => {
      log = (log + d.toString()).slice(-3000)
      // it takes one client and then goes on, so trying the port would use that up
      if (log.includes('Waiting for connection')) {
        clearTimeout(late)
        resolve()
      }
    }
    p.stdout.on('data', hear)
    p.stderr.on('data', hear)
    p.on('close', (code) => {
      clearTimeout(late)
      fail(`ended with code ${code}`)
    })
    p.on('error', reject)
  }).catch(async (e: unknown) => {
    await stop()
    throw e
  })
  return { host: '127.0.0.1', port: 5760 + 10 * instance, dir, stop }
}
