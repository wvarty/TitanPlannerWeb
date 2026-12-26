import { chmodSync, existsSync, readFileSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { downloadFiles, isCurrent } from '../src/http.ts'
import { copyAircraft, defaultParams, kindOf, percentOf, programFor, progressText, simulatorImage, sizeText, type ImageOptions } from '../src/sitl/images.ts'
import { defaultFiles, identity, newPos, sitlArgs, splitArgs, swarmArgs } from '../src/sitl/sitl.ts'
import { defaultParamFiles, parseVehicleInfo } from '../src/sitl/vehicle-info.ts'
import { fakeFetch, hostWith, localServer, noFetch, put, tempDir } from './helpers.ts'

const Written = Date.parse('2026-12-01T12:00:00Z')
const day = 86_400_000

// MissionPlannerTests/Utilities/FileSetDownloadTests.cs
describe('FileSetDownloadTests', () => {
  const local = { size: 1000, mtimeMs: Written }
  it('ACopyAsLongAndNewerThanTheServersIsKept', () => {
    expect(isCurrent(local, 1000, Written - day)).toBe(true)
    expect(isCurrent(local, 1000, undefined)).toBe(true)
  })
  it('ACopyThatDiffersIsFetchedAgain', () => {
    expect(isCurrent(undefined, 1000, Written - day)).toBe(false)
    expect(isCurrent(local, 1000, Written + 3_600_000)).toBe(false)
    expect(isCurrent({ ...local, size: 999 }, 1000, Written - day)).toBe(false)
    expect(isCurrent(local, undefined, Written - day)).toBe(false)
  })
  it('PercentOfTheBytes', () => {
    expect([percentOf(0, 2000), percentOf(1000, 2000), percentOf(2500, 2000), percentOf(0, 0)]).toEqual([0, 50, 100, 100])
  })
  it('SizesInKilobytesThenMegabytes', () => {
    expect([0, 2048, 1024 * 1024 - 1, 1024 * 1024, 8.5 * 1024 * 1024].map(sizeText)).toEqual(['0 KB', '2 KB', '1024 KB', '1.0 MB', '8.5 MB'])
  })
  it('ProgressWritesTheTotalsUnitOnce', () => {
    const mb = 1024 * 1024
    expect(progressText(Math.trunc(4.5 * mb), Math.trunc(30.4 * mb))).toBe('4.5/30.4 MB')
    expect(progressText(200 * 1024, 512 * 1024)).toBe('200/512 KB')
    expect(progressText(300 * 1024, 2 * mb)).toBe('0.3/2.0 MB')
    expect(progressText(8.5 * mb, 0)).toBe('8.5 MB')
  })
})

describe('downloads', () => {
  it('fetches what is missing or old, and keeps what is current', async () => {
    const asked: string[] = []
    const base = await localServer((req, res) => {
      asked.push(`${req.method} ${req.url}`)
      res.setHeader('last-modified', new Date(Written).toUTCString())
      const body = req.url === '/new' ? 'fresh' : 'same'
      res.setHeader('content-length', body.length)
      res.end(body)
    })
    const dir = tempDir()
    const current = put(join(dir, 'current'), 'same')
    const old = put(join(dir, 'old'), 'same')
    utimesSync(old, Written / 1000 - 60, Written / 1000 - 60)
    await downloadFiles(fetch, [{ url: `${base}/current`, path: current }, { url: `${base}/old`, path: old }, { url: `${base}/new`, path: join(dir, 'new') }])
    expect(asked.filter((a) => a.startsWith('GET'))).toEqual(['GET /old', 'GET /new'])
    expect(readFileSync(join(dir, 'new'), 'utf8')).toBe('fresh')
    expect(existsSync(join(dir, 'new.new'))).toBe(false)
  })
  it("goes on with a copy it has, and says which file it couldn't get", async () => {
    const dir = tempDir()
    const have = put(join(dir, 'have'), 'x')
    const { fetch } = fakeFetch(() => new Response('', { status: 404 }))
    await downloadFiles(fetch, [{ url: 'http://h/have', path: have }])
    await expect(downloadFiles(fetch, [{ url: 'http://h/a.elf', path: join(dir, 'a.elf') }])).rejects.toThrow("Couldn't download a.elf: 404 from h")
  })
})

describe('simulator programs', () => {
  const options = (o: Partial<ImageOptions>): ImageOptions => ({
    fetch: noFetch, dir: tempDir(), own: undefined, offline: false, platform: 'linux', arch: 'x64', signal: new AbortController().signal, progress: () => undefined, ...o,
  })
  it("gets the Windows build and its libraries from each release's folder", async () => {
    const get = async (release: 'DEV' | 'BETA' | 'OFFICIAL', kind: 'copter' | 'heli' | 'plane' | 'rover' | 'sub') => {
      const net = fakeFetch(() => new Response('MZ'))
      const path = await simulatorImage(kind, release, options({ platform: 'win32', arch: 'arm64', fetch: net.fetch }))
      return { path, urls: [...new Set(net.urls)].sort() }
    }
    const root = 'https://firmware.ardupilot.org/Tools/MissionPlanner/sitl/'
    const dev = await get('DEV', 'copter')
    expect(dev.urls).toHaveLength(11)
    expect(dev.urls).toContain(`${root}ArduCopter.elf`)
    expect(dev.urls).toContain(`${root}cygstdc%2B%2B-6.dll`)
    expect(dev.path).toMatch(/ArduCopter\.exe$/)
    expect((await get('BETA', 'plane')).urls).toContain(`${root}Beta/ArduPlane.elf`)
    expect((await get('OFFICIAL', 'heli')).urls).toContain(`${root}CopterStable/ArduHeli.elf`)
    expect((await get('OFFICIAL', 'rover')).urls).toContain(`${root}RoverStable/ArduRover.elf`)
    await expect(get('OFFICIAL', 'sub')).rejects.toThrow('no stable ArduSub')
  })
  it('finds the Linux build in the manifest, and goes on without the server', async () => {
    const entry = (platform: string, type: string, url: string) => ({ platform, 'mav-type': 'Copter', 'mav-firmware-version-type': type, url })
    const manifest = gzipSync(JSON.stringify({ firmware: [entry('SITL_arm_linux_gnueabihf', 'BETA', 'http://h/arm'), entry('SITL_x86_64_linux_gnu', 'DEV', 'http://h/dev'), entry('SITL_x86_64_linux_gnu', 'BETA', 'http://h/beta')] }))
    const net = fakeFetch((url) => new Response(url.endsWith('.gz') ? new Uint8Array(manifest) : url))
    const dir = tempDir()
    const path = await simulatorImage('copter', 'BETA', options({ dir, fetch: net.fetch }))
    expect(readFileSync(path, 'utf8')).toBe('http://h/beta')
    // Windows keeps no execute bits
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o111).toBe(0o111)
    expect(readFileSync(await simulatorImage('copter', 'BETA', options({ arch: 'arm64', fetch: net.fetch })), 'utf8')).toBe('http://h/arm')
    expect(await simulatorImage('copter', 'BETA', options({ dir }))).toBe(path)
    expect(await simulatorImage('copter', 'asDownloaded', options({ dir }))).toBe(path)
    await expect(simulatorImage('plane', 'asDownloaded', options({ dir }))).rejects.toThrow('ArduPlane has not been downloaded')
    await expect(simulatorImage('copter', 'DEV', options({ platform: 'darwin', arch: 'arm64' }))).rejects.toThrow('Build it from the ArduPilot source')
  })
  it("runs a copy of the user's own build, with its own parameters", async () => {
    const tree = tempDir()
    put(join(tree, 'build/sitl/bin/arducopter-heli'), 'heli')
    put(join(tree, 'Tools/autotest/pysim/vehicleinfo.py'), info)
    put(join(tree, 'Tools/autotest/default_params/copter-heli.parm'), 'A 1')
    put(join(tree, 'Tools/autotest/default_params/extra.parm'), 'B 2\n')
    const o = options({ own: tree, platform: 'darwin' })
    const path = await simulatorImage('heli', 'DEV', o)
    expect(path.startsWith(o.dir)).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('heli')
    expect(await defaultParams('heli', 'heli-dual', o, path)).toBe('A 1\nB 2\n')
    await expect(simulatorImage('plane', 'DEV', o)).rejects.toThrow('There is no arduplane in')
    await expect(simulatorImage('plane', 'DEV', { ...o, own: join(tree, 'gone') })).rejects.toThrow('does not exist')
  })
  it('Stable comes with the app on Windows and Linux too, and the others are downloaded', async () => {
    for (const [platform, name] of [['win32', 'arduplane.exe'], ['linux', 'arduplane']] as const) {
      const bundled = tempDir(), program = put(join(bundled, `${platform}-x64`, name), 'plane'), o = options({ bundled, platform, arch: 'x64' })
      expect(await simulatorImage('plane', 'OFFICIAL', o)).toBe(program)
      await expect(simulatorImage('plane', 'DEV', o)).rejects.toThrow()
      // without the internet, or before anything was downloaded
      expect(await simulatorImage('plane', 'DEV', { ...o, offline: true })).toBe(program)
      expect(await simulatorImage('plane', 'asDownloaded', o)).toBe(program)
      const got = put(join(o.dir, platform === 'win32' ? 'ArduPlane.exe' : 'ArduPlane'), 'downloaded')
      expect(await simulatorImage('plane', 'asDownloaded', o)).toBe(got)
    }
  })
  it('runs what comes with the app where there is something for the computer, unless the user has their own', async () => {
    const bundled = tempDir()
    const program = put(join(bundled, 'darwin-arm64/arducopter'), 'copter')
    put(join(bundled, 'darwin-arm64/antennatracker'), 'tracker')
    put(join(bundled, 'vehicleinfo.py'), info)
    put(join(bundled, 'default_params/copter.parm'), 'A 1')
    put(join(bundled, 'aircraft/Rascal/Rascal.xml'), 'x')
    const o = options({ bundled, platform: 'darwin', arch: 'arm64' })
    for (const release of ['DEV', 'OFFICIAL', 'asDownloaded'] as const) expect(await simulatorImage('copter', release, o)).toBe(program)
    expect(await defaultParams('copter', '+', o, program)).toBe('A 1\n')
    expect(await programFor('copter', 'tracker', o)).toBe('tracker')
    expect(await programFor('copter', 'tracker', { ...o, platform: 'win32', arch: 'x64' })).toBe('copter')
    await expect(simulatorImage('copter', 'DEV', { ...o, arch: 'x64' })).rejects.toThrow('Build it from the ArduPilot source')
    expect(await simulatorImage('copter', 'DEV', { ...o, own: put(join(tempDir(), 'mine'), 'mine') })).toMatch(/mine$/)
    const cwd = tempDir()
    expect(await copyAircraft('jsbsim', cwd, o)).toBe(true)
    expect(existsSync(join(cwd, 'aircraft/Rascal/Rascal.xml'))).toBe(true)
    for (const model of ['jsbsim:Other', 'jsbsim:..']) expect(await copyAircraft(model, cwd, o)).toBe(false)
  })
  it('flies every helicopter model with the helicopter program', () => {
    expect(['heli', 'heli-compound', 'xplane-heli', 'xplane', '+'].map((m) => kindOf('copter', m))).toEqual(['heli', 'heli', 'heli', 'copter', 'copter'])
    expect(kindOf('plane', 'plane')).toBe('plane')
  })
})

const info = `class VehicleInfo(object):
    def __init__(self):
        """ a { brace """
        self.options = {
    "ArduCopter": {
        "default_frame": "quad",
        "frames": {
            # "old": { "default_params_filename": "no" },
            "+": {"waf_target": "bin/arducopter", "default_params_filename": "default_params/copter.parm", },
            "calibration": {'external': True, "cmds": "a;" "b;", "none": None, "n": 3},
        },
    },
    "Helicopter": {"frames": {"heli-dual": {"default_params_filename": ["default_params/copter-heli.parm",
        "default_params/extra.parm"],}}},
}
    def default_frame(self, vehicle):
        return self.options[vehicle]["default_frame"]
`
describe('default parameters', () => {
  it('reads vehicleinfo.py', () => {
    const v = parseVehicleInfo(info)
    expect(v).toMatchObject({ ArduCopter: { frames: { calibration: { external: true, cmds: 'a;b;', none: null, n: 3 } } } })
    expect(defaultParamFiles(v, 'ArduCopter', '+')).toEqual(['default_params/copter.parm'])
    // a model of another vehicle, as TP looks through them all
    expect(defaultParamFiles(v, 'ArduCopter', 'heli-dual')).toEqual(['default_params/copter-heli.parm', 'default_params/extra.parm'])
    expect(defaultParamFiles(v, 'ArduCopter', 'toString')).toEqual([])
    expect(() => parseVehicleInfo('x = 1')).toThrow("Can't read")
  })
  it('gives a model that is not in the list those of the one it takes after', () => {
    const frame = (file: string) => ({ default_params_filename: file })
    const v = { ArduCopter: { frames: { quad: frame('quad'), X: frame('X'), heli: frame('heli'), calibration: { external: true } } }, ArduPlane: { frames: { plane: frame('plane') } } }
    expect(['copter', 'x', 'heli-compound', 'xplane-heli', 'calibration', 'balloon', 'xplane'].map((m) => defaultParamFiles(v, 'ArduCopter', m).join())).toEqual(['quad', 'X', 'heli', 'heli', '', '', ''])
    expect(defaultParamFiles(v, 'ArduPlane', 'plane-other')).toEqual(['plane'])
  })
})

describe('arguments', () => {
  const one = { vehicle: 'copter' as const, model: '+', lat: -35.5, lng: 149.25, alt: 584.126, heading: 353.7, speedup: 2, wipe: true, extra: ' --sim-address "my pc" -A' }
  it("are TP's", () => {
    expect(sitlArgs(one, 0, ['defaults.parm', 'wind.parm'])).toEqual(['-M+', '-O-35.5,149.25,584.13,353', '-s2', '--serial0', 'tcp:0', '--defaults', 'defaults.parm,wind.parm', '--sim-address', 'my pc', '-A', '--wipe'])
    expect(sitlArgs({ ...one, extra: '', wipe: false }, 3, []).slice(3)).toEqual(['--instance', '3', '--serial0', 'tcp:0'])
    expect(splitArgs(`a  b="c d" 'e'f`)).toEqual(['a', 'b=c d', 'ef'])
  })
  it('have the wind after the vehicle, and no logs only where they are off: TP SITL.Layout.cs', () => {
    const wind = { speed: 5, direction: 270, turbulence: 2 }
    expect(defaultFiles('A 1\n', { wind, logging: true })).toEqual([['defaults.parm', 'A 1\n'], ['wind.parm', 'SIM_WIND_SPD 5\nSIM_WIND_DIR 270\nSIM_WIND_TURB 2\n']])
    expect(defaultFiles('', { wind, logging: false }).map(([name, text]) => [name, text.split('\n')[0]])).toEqual([['wind.parm', 'SIM_WIND_SPD 5'], ['nolog.parm', 'LOG_BACKEND_TYPE 0']])
  })
  it('chain a swarm through SERIAL2', () => {
    const swarm = { vehicle: 'plane' as const, count: 3, oneLink: true, lat: 0, lng: 0, heading: 0 }
    expect(swarmArgs(swarm, 0, 0, 'h', ['defaults.parm'])).toEqual(['--defaults', 'defaults.parm,identity.parm', '-Mplane', '-s1', '--home', 'h', '--instance', '0', '--serial0', 'tcp:0', '--serial2', 'tcpclient:127.0.0.1:5772'])
    expect(swarmArgs(swarm, 1, 0, 'h', ['defaults.parm']).at(-1)).toBe('tcpclient:127.0.0.1:5782')
    expect(swarmArgs(swarm, 2, 0, 'h', ['defaults.parm'])).not.toContain('--serial2')
    expect(swarmArgs({ ...swarm, oneLink: false }, 0, 0, 'h', [])).not.toContain('--serial2')
    expect(identity(7)).toContain('SYSID_THISMAV=7\nMAV_SYSID=7\nSIM_TERRAIN=0\n')
  })
  it('set a swarm out along the heading', () => {
    const p = newPos(10, 20, 90, 111_319.49)
    expect(p.lat).toBeCloseTo(10, 2)
    expect(p.lng).toBeCloseTo(20 + 1 / Math.cos((10 * Math.PI) / 180), 2)
  })
})

describe.skipIf(process.platform === 'win32')('running', () => {
  /** A stand-in for the simulator. */
  function program(body: string) {
    const dir = tempDir()
    const path = put(join(dir, 'arducopter'), `#!/bin/sh\n${body}\n`)
    chmodSync(path, 0o755)
    return path
  }
  const start = { vehicle: 'copter' as const, model: '', lat: 1, lng: 2, alt: 3, heading: 4, speedup: 1, wipe: false, extra: '' }
  it('starts, says so, and stops', async () => {
    const own = program('echo "args $*"; echo "home $HOME"; echo "SERIAL0 on TCP port 1" >&2; exec sleep 60')
    const { client, dataDir } = hostWith(noFetch)
    const events: boolean[] = [], told: string[] = []
    client.on('sitl', (s) => {
      events.push(s.running)
      told.push(...s.printed.flatMap((p) => p.lines))
    })
    await client.call('services.configure', { sitlDir: own })
    const at = await client.call('sitl.start', start)
    expect(at.host).toBe('127.0.0.1')
    expect(at.port % 10).toBe(0)
    const s = await client.call('sitl.status', {})
    // no camera is asked for
    expect(s).toMatchObject({ running: true, vehicle: 'copter', model: '+', instances: [{ port: at.port, sysid: 1, running: true, camera: { on: false, live: false, mode: 'Digital 720p', port: 8554 } }] })
    const [{ vehicle, lines }] = s.printed as [{ vehicle: number; lines: string[] }]
    expect([s.printed.length, vehicle]).toEqual([1, 0])
    expect(lines).toContain(`home ${join(dataDir, 'sitl', '+')}`)
    expect(lines.find((l) => l.startsWith('args'))).toContain('-M+ -O1,2,3,4 -s1')
    expect(lines.find((l) => l.startsWith('args'))).toContain('wind.parm')
    expect(readFileSync(join(dataDir, 'sitl', '+', 'wind.parm'), 'utf8')).toContain('SIM_WIND_SPD 0')
    await client.call('sitl.stop', {})
    // the map is back: nothing of it is kept
    expect(await client.call('sitl.status', {})).toMatchObject({ running: false, printed: [], run: s.run + 1 })
    await expect.poll(() => events.at(-1)).toBe(false)
    // each line was told once
    expect(told).toEqual(lines)
    expect(events[0]).toBe(true)
  })
  it('sets a swarm out by its spacing', async () => {
    const { client } = hostWith(noFetch)
    await client.call('services.configure', { sitlDir: program('echo "args $*"; echo "SERIAL0 on TCP port 1"; exec sleep 60') })
    await client.call('sitl.startSwarm', { vehicle: 'copter', count: 2, oneLink: false, lat: 0, lng: 0, heading: 90, spacing: 100, logging: false })
    const { printed } = await client.call('sitl.status', {})
    const argsOf = (n: number) => printed.find((p) => p.vehicle === n)!.lines.find((l) => l.startsWith('args'))!
    const homeOf = (n: number) => /--home 0(?:\.0+)?,([\d.e-]+)|--home [\d.e-]+,([\d.e-]+)/.exec(argsOf(n))
    const lng = (n: number) => Number(homeOf(n)![1] ?? homeOf(n)![2])
    expect((lng(2) - lng(1)) * 111_319).toBeCloseTo(100, 0)
    expect(argsOf(1)).toContain('wind.parm,nolog.parm,identity.parm')
    await client.call('sitl.stop', {})
  })
  it('says what a program that ends at once said', async () => {
    const { client } = hostWith(noFetch)
    await client.call('services.configure', { sitlDir: program('echo "Unknown option" >&2; exit 3') })
    await expect(client.call('sitl.start', start)).rejects.toThrow('Unknown option')
    expect((await client.call('sitl.status', {})).printed[0]?.lines.at(-1)).toBe('Exited, code 3')
  })
  it('refuses a model that is not a name', async () => {
    const { client, dataDir } = hostWith(noFetch)
    for (const model of ['../x', '.', 'a b']) await expect(client.call('sitl.start', { ...start, model })).rejects.toThrow('Invalid model')
    expect(existsSync(join(dataDir, 'sitl'))).toBe(false)
  })
  it('stops a start that is under way', async () => {
    const { client } = hostWith(noFetch)
    await client.call('services.configure', { sitlDir: program('exec sleep 60') })
    const starting = expect(client.call('sitl.start', start)).rejects.toThrow('SITL was stopped')
    await expect.poll(async () => (await client.call('sitl.status', {})).running).toBe(true)
    await client.call('sitl.stop', {})
    await starting
    expect((await client.call('sitl.status', {})).running).toBe(false)
  })
})
