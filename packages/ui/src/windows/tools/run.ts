/** The tools that ask and do, with no window of their own. TP temp.cs. */
import type { CommandResult, VehicleInfo } from '@tgcs/core/api/link.ts'
import { encodeV2, FrameParser, MAV_CMD, MAV_MODE_FLAG } from '@tgcs/core/mavlink/index.ts'
import { writePolyFile } from '@tgcs/core/mission/polygons.ts'
import { readShapePolygons } from '@tgcs/core/mission/shp.ts'
import { readParamFile } from '@tgcs/core/params/files.ts'
import type { SensorValues } from '@tgcs/core/state/sensors.ts'
import { confirm, prompt, showMessage } from '../../components/index.ts'
import { isCancel, withProgress } from '../../params/progress.tsx'
import { desktop, link, readField, readSetting, services, useVehicles } from '../../stores/index.ts'
import { asJson, bytesFromHex, bytesFromList, decodePacket } from './decode.ts'
import { gimbalTarget } from './gimbal.ts'
import { restoredText, restoreParams } from './restore.ts'

function selected(): VehicleInfo {
  const { selected: key, vehicles } = useVehicles.getState()
  const v = key === undefined ? undefined : vehicles[key]
  if (!v) throw new Error('Connect to the vehicle first.')
  return v
}
const command = (v: VehicleInfo, c: number, params: number[], requireAck = true) => link.call('vehicle.command', { vehicle: v.key, command: c, params, requireAck })
const answerText = (r: CommandResult, done: string) => (r.outcome === 'accepted' ? done : r.outcome === 'sent' ? 'Sent. The vehicle does not answer this one.' : r.outcome === 'timeout' ? 'The vehicle did not answer.' : `The vehicle refused: ${r.text}`)
/** One parameter, with the vehicle's own words when it refuses. */
async function writeParam(v: VehicleInfo, name: string, value: number): Promise<number> {
  const [r] = await link.call('params.write', { vehicle: v.key, values: [{ name, value }] })
  if (!r?.ok) throw new Error(r?.error ?? `The vehicle did not take ${name}.`)
  return r.value ?? value
}
/** TP: GND_ABS_PRESS on old firmware, BARO1_GND_PRESS since. */
export const groundPressure = (has: (name: string) => boolean): string => (has('GND_ABS_PRESS') ? 'GND_ABS_PRESS' : 'BARO1_GND_PRESS')

// ---- Vehicle

export async function rebootVehicle(): Promise<void> {
  const v = selected()
  if (!(await confirm({ title: 'Reboot Vehicle', text: 'Reboot the autopilot?', action: 'Reboot', danger: true }))) return
  const r = await link.call('vehicle.reboot', { vehicle: v.key, bootloader: false })
  await showMessage('Reboot Vehicle', r.outcome === 'accepted' || r.outcome === 'sent' ? 'The autopilot restarts.' : answerText(r, ''))
}
export async function toggleSafetySwitch(): Promise<void> {
  const v = selected()
  const sensors = readField<SensorValues>('sensors_enabled', v.key)
  if (!sensors?.seen) throw new Error('The vehicle has not said yet whether its safety switch is on.')
  if (!(await confirm({ title: 'Toggle Safety Switch', text: 'Toggle the safety switch? With it off, the motors can turn once armed.', action: sensors.motor_control ? 'Turn it on' : 'Turn it off', danger: true }))) return
  const r = await command(v, MAV_CMD.DO_SET_MODE, [MAV_MODE_FLAG.SAFETY_ARMED, sensors.motor_control ? 1 : 0])
  await showMessage('Toggle Safety Switch', answerText(r, sensors.motor_control ? 'The safety switch is on: the motors are held.' : 'The safety switch is off: the motors can turn once armed.'))
}
export async function setQnh(): Promise<void> {
  const v = selected()
  const known = new Set((await link.call('params.list', { vehicle: v.key })).map((p) => p.name))
  const name = groundPressure((n) => known.has(n))
  const now = await link.call('params.read', { vehicle: v.key, name })
  const text = await prompt({
    title: 'Set QNH', label: 'Enter the QNH in pascals (103040 = 1030.4 hPa)', value: String(now.value), action: 'Set',
    check: (t) => (Number(t) >= 30_000 && Number(t) <= 120_000 ? undefined : 'A ground pressure is from 30000 to 120000 pascals.'),
  })
  if (text === null) return
  await showMessage('Set QNH', `${name} is ${await writeParam(v, name, Number(text))}.`)
}
async function forceCalibration(title: string, what: string, params: number[]): Promise<void> {
  const v = selected()
  // ArduPilot GCS_Common.cpp: 76 in the sensor's parameter marks what it has as its calibration, for a board whose parameters were put back
  if (!(await confirm({ title, text: `Count the ${what} as calibrated with the parameters it has now? This is for a board whose parameters were restored.`, action: 'Mark' }))) return
  await showMessage(title, answerText(await command(v, MAV_CMD.PREFLIGHT_CALIBRATION, params), `The ${what} counts as calibrated. Reboot the autopilot for its checks to see it.`))
}
export const forceAccel = (): Promise<void> => forceCalibration('Force Accel Calibration', 'accelerometer', [0, 0, 0, 0, 76, 0, 0])
export const forceCompass = (): Promise<void> => forceCalibration('Force Compass Calibration', 'compass', [0, 76, 0, 0, 0, 0, 0])

export async function restoreParameters(): Promise<void> {
  const v = selected()
  const file = await desktop.call('file.open', { title: 'Restore Parameters', filters: [{ name: 'Parameters', extensions: ['param', 'parm'] }] })
  if (!file) return
  const values = readParamFile(file.text)
  if (!values.size) throw new Error(`There are no parameters in ${file.name}.`)
  if (!(await confirm({ title: 'Restore Parameters', text: `Write the ${values.size} parameters of ${file.name} to the vehicle? This can take some minutes.`, action: 'Write Params', danger: true }))) return
  const known = new Map((await link.call('params.list', { vehicle: v.key })).map((p) => [p.name, p.value]))
  const result = await withProgress('Restore Parameters', (signal, progress) => restoreParams(values, {
    value: (name) => known.get(name),
    read: (name) => link.call('params.read', { vehicle: v.key, name }).then((p) => p.value, () => undefined),
    async write(name, value) {
      const [r] = await link.call('params.write', { vehicle: v.key, values: [{ name, value }] })
      return r?.ok ? undefined : r?.error ?? 'no answer'
    },
  }, (percent, text) => progress({ percent, text }), signal))
  await showMessage('Restore Parameters', restoredText(result))
}

// ---- Maps & Terrain

const clearTiles = async (title: string, provider: string, olderThanDays: number): Promise<void> => {
  try {
    const { removed } = await withProgress(title, (signal, onProgress) => services.call('tiles.cacheClear', { provider, olderThanDays }, { signal, onProgress }))
    await showMessage(title, `Removed ${removed} images`)
  } catch (e) {
    if (!isCancel(e)) throw e
  }
}
export async function clearCustomImagery(): Promise<void> {
  if (await confirm({ title: 'Clear Custom Imagery', text: 'Delete all custom imagery from the map cache?', action: 'Delete', danger: true })) await clearTiles('Clear Custom Imagery', 'Custom', 0)
}
export async function ageMapData(): Promise<void> {
  const list = await services.call('tiles.providers', {})
  const id = readSetting('MapType', '')
  const map = list.find((p) => p.id === id) ?? list[0]
  if (!map) throw new Error('There is no map yet.')
  if (await confirm({ title: 'Age Map Data', text: `Delete the images of ${map.name} older than 30 days from the map cache?`, action: 'Delete', danger: true })) await clearTiles('Age Map Data', map.id, 30)
}
export async function shapefileToPolygon(): Promise<void> {
  const picked = await desktop.call('file.openFiles', { title: 'Shapefile to Polygon', filters: [{ name: 'Shape file', extensions: ['shp'] }], multiple: false })
  if (!picked) return
  const part = (extension: string) => picked.files.find((f) => f.name.toLowerCase().endsWith(extension))?.data
  const shp = part('.shp')
  if (!shp) throw new Error('That is not a .shp file.')
  const prj = part('.prj'), dbf = part('.dbf')
  const polygons = readShapePolygons({ shp, ...(prj ? { prj: new TextDecoder().decode(prj) } : {}), ...(dbf ? { dbf } : {}) })
  if (!polygons.length) throw new Error('The file has no polygons.')
  const { version } = await desktop.call('app.info', {})
  const name = picked.files[0]!.name.replace(/\.[^.]+$/, '')
  const saved = await desktop.call('file.save', { title: 'Save the polygon file', name: `${name}.poly`, filters: [{ name: 'Polygon', extensions: ['poly'] }], text: writePolyFile(polygons, version), folder: picked.folder })
  if (saved) await showMessage('Shapefile to Polygon', `${polygons.length} polygon${polygons.length === 1 ? '' : 's'} saved as ${saved.path}`)
}

// ---- Planner

export async function parameterDescriptions(): Promise<void> {
  try {
    const { updated, failed } = await withProgress('Parameter Descriptions', (signal, onProgress) => services.call('paramDocs.refresh', {}, { signal, onProgress }))
    await showMessage('Parameter Descriptions', [updated.length ? `Updated: ${updated.join(', ')}` : 'None were updated.', failed.length ? `Could not get: ${failed.join(', ')}` : ''].filter(Boolean).join('\n'))
  } catch (e) {
    if (!isCancel(e)) throw e
  }
}

// ---- Developer

async function decode(title: string, label: string, parse: (text: string) => Uint8Array | undefined): Promise<void> {
  const text = await prompt({ title, label, action: 'Decode' })
  if (!text) return
  const frame = decodePacket(parse(text))
  await showMessage(title, frame ? asJson(frame) : "This isn't a whole MAVLink packet.")
}
export const decodeHexPacket = (): Promise<void> => decode('Decode Hex Packet', 'The packet in hex, such as fd0500001a0c1', bytesFromHex)
export const decodePacketBytes = (): Promise<void> => decode('Decode Packet Bytes', "The packet's bytes, such as 0xfd,0x05,0x00", bytesFromList)

export async function fetchThreads(): Promise<void> {
  const v = selected()
  const path = await prompt({ title: 'Download from the Vehicle', label: "The file's path on the vehicle", value: '@SYS/threads.txt', action: 'Download' })
  if (!path) return
  try {
    const data = await withProgress('Download from the Vehicle', (signal, onProgress) => link.call('ftp.read', { vehicle: v.key, path }, { signal, onProgress }))
    const saved = await desktop.call('file.save', { title: 'Save the file', name: path.split('/').at(-1)!, filters: [{ name: 'All files', extensions: ['*'] }], text: new TextDecoder().decode(data) })
    if (saved) await showMessage('Download from the Vehicle', `Saved as ${saved.path}`)
  } catch (e) {
    if (!isCancel(e)) throw new Error(`The vehicle didn't send ${path}: ${e instanceof Error ? e.message : String(e)}`, { cause: e })
  }
}
export async function structSpeedTest(): Promise<void> {
  const rounds = 20_000
  const values = { type: 2, autopilot: 3, base_mode: 81, custom_mode: 5, system_status: 4, mavlink_version: 3 }
  let bytes = new Uint8Array()
  const time = (run: () => void) => {
    const start = performance.now()
    for (let i = 0; i < rounds; i++) run()
    return (performance.now() - start) / rounds * 1000
  }
  const write = time(() => { bytes = new Uint8Array(encodeV2('HEARTBEAT', values)) })
  const read = time(() => void new FrameParser().push(bytes)[0]?.data)
  await showMessage('Struct Speed Test', `A HEARTBEAT, ${rounds.toLocaleString('en')} times\nTo bytes: ${write.toFixed(2)} µs each\nFrom bytes: ${read.toFixed(2)} µs each`)
}
export async function gimbalPointTest(): Promise<void> {
  const v = selected()
  const n = (name: string) => readField<number>(name, v.key) ?? 0
  const at = await gimbalTarget({
    lat: n('lat'), lng: n('lng'), altasl: n('altasl'), yaw: n('yaw'), pitch: n('campointa'), pan: n('campointc'),
  }, (points) => services.call('elevation.at', { points }))
  await showMessage('Gimbal Point Test', typeof at === 'string' ? at : `The gimbal points at ${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}, ${at.alt.toFixed(0)} m above sea level.`)
}
export async function armAndTakeoff(): Promise<void> {
  const v = selected()
  const title = 'Arm and Takeoff'
  if (v.firmware !== 'ArduCopter2') throw new Error('This is for a copter.')
  if (!(await confirm({ title, text: 'Arm the motors, switch to Guided and take off to 10 m?', action: 'Take off', danger: true }))) return
  const steps: [string, () => Promise<CommandResult>][] = [
    ['Stabilize', () => link.call('vehicle.setMode', { vehicle: v.key, mode: 'Stabilize' })],
    ['Arm', () => link.call('vehicle.arm', { vehicle: v.key, arm: true, force: false })],
    ['Guided', () => link.call('vehicle.setMode', { vehicle: v.key, mode: 'GUIDED' })],
    ['Take off', () => command(v, MAV_CMD.TAKEOFF, [0, 0, 0, 0, 0, 0, 10])],
  ]
  for (const [name, run] of steps) {
    const r = await run()
    if (r.outcome !== 'accepted') return showMessage(title, `${name}: ${answerText(r, '')}\nNothing after it was sent.`)
    if (name === 'Guided') await new Promise((done) => setTimeout(done, 300))
  }
  await showMessage(title, 'It takes off to 10 m.')
}
export async function lockUpAutopilot(): Promise<void> {
  const v = selected()
  const ask = () => confirm({ title: 'Lock Up Autopilot', text: 'Hang the autopilot? A vehicle in flight crashes.', action: 'Hang', danger: true })
  if (!(await ask()) || !(await ask())) return
  await command(v, MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, [42, 24, 71, 93, 0, 0, 0], false)
  await showMessage('Lock Up Autopilot', 'Sent. A vehicle that took it stops answering.')
}
