/**
 * The joystick of this window: it is read here, for the link host to fly with. TP Joystick/JoystickSetup.cs,
 * JoystickDevices.cs, and the start and stop of JoystickBase.cs. docs/adr has why the browser's Gamepad API.
 */
import {
  configTypeName, defaultConfigType, emptyConfig, exportConfigs, importConfigs, loadConfig, saveConfig, type ConfigStore, type ConfigType, type JoyConfig,
} from '@tpn/core/joystick/config.ts'
import { clampRate, DEFAULT_RATE, JoystickEngine, type Param } from '@tpn/core/joystick/engine.ts'
import type { JoystickSetup } from '@tpn/core/api/joystick.ts'
import { confirm, showError, showMessage } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { desktop, link } from '../stores/clients.ts'
import { useJoystick as state, useJoystickLive as live, type JoystickState } from '../stores/joystick.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { padAxes, padsByName, readPad } from './gamepad.ts'

const linux = typeof navigator !== 'undefined' && navigator.platform.startsWith('Linux')
const now = () => state.getState()
const set = (s: Partial<JoystickState>) => state.setState(s)

/** TP keeps files in its folder; here they are settings under the files' names, and this setting has them in the order they were saved. */
const FILES = 'joystick_files'
export const configStore: ConfigStore = {
  read: (file) => readSetting(file, '') || undefined,
  files: () => readSetting(FILES, '').split('\n').filter(Boolean),
  write(files) {
    for (const [name, text] of Object.entries(files)) writeSetting(name, text)
    writeSetting(FILES, [...this.files().filter((f) => !(f in files)), ...Object.keys(files)].join('\n'))
  },
}

// ---- reading it

let timer: ReturnType<typeof setInterval> | undefined
let period = 0
/** pages that show it */
let watching = 0
let flight: AbortController | undefined
let waiting = 0
let preview: JoystickEngine | undefined
let params: Param = () => undefined
/** The vehicle's parameters, for the channels a page shows while the joystick is not enabled. */
export const previewWith = (p: Param): void => {
  params = p
}
const IDLE = 1000

/** Starts looking for joysticks; again does nothing. */
export function startJoysticks(): void {
  if (timer !== undefined) return
  set({ rate: clampRate(readSetting('joystick_rate_hz', DEFAULT_RATE)), elevons: readSetting('joy_elevons', false), manual: readSetting('joy_manual_control', false) })
  link.on('joystickButton', ({ action, ok, text }) => toast({ key: `joystick ${action}`, tone: ok ? 'success' : 'error', title: ok ? action : `${action} failed`, text: ok ? undefined : text }))
  window.addEventListener('gamepadconnected', tick)
  window.addEventListener('gamepaddisconnected', tick)
  tick()
  pace()
}
function pace(): void {
  const { enabled, rate } = now()
  const next = enabled || watching > 0 ? Math.round(1000 / rate) : IDLE
  if (next === period) return
  period = next
  clearInterval(timer)
  timer = setInterval(tick, next)
}

function tick(): void {
  const pads = padsByName(navigator.getGamepads().filter((p) => p?.connected))
  const s = now()
  const devices = [...pads.keys()]
  if (devices.join('\n') !== s.devices.join('\n')) set({ devices, connected: devices.length > 0 || s.enabled })
  const pad = pads.get(s.chosen)
  if (s.enabled && !pad) return lose()
  if (!pad) {
    if (s.axes.length) set({ axes: [] })
    if (live.getState().reading) live.setState({ reading: undefined, channels: [] })
    // none was there to choose when the page opened
    if (watching > 0 && s.chosen === '' && devices.length > 0) void choose(firstOf(devices))
    return
  }
  if (!s.enabled && watching === 0) return
  const axes = padAxes(pad, linux)
  if (axes.length !== s.axes.length || axes.some((a, i) => a.name !== s.axes[i]!.name)) set({ axes })
  const reading = readPad(pad, linux)
  if (!s.enabled) {
    preview ??= new JoystickEngine(s.config, s)
    Object.assign(preview, { config: s.config, options: s })
    const channels = preview.channels(reading, params)
    preview.pressed(reading)
    return live.setState({ reading, channels })
  }
  // a link host that is behind gets the newest reading, not all of them
  if (waiting > 2) return
  waiting++
  link.call('joystick.reading', { ...reading, buttons: [...reading.buttons] }).then((r) => live.setState({ reading, channels: r?.channels ?? [] }), () => undefined).finally(() => waiting--)
}

// ---- which one, and its settings

const firstOf = (devices: readonly string[]): string => {
  const last = readSetting('joystick_name', '')
  return devices.includes(last) ? last : devices[0] ?? ''
}
let vehicle: ConfigType | undefined
const defaultType = (device: string) => defaultConfigType(configStore, device, vehicle, readSetting('joystick_config_type', '-'))
function load(type: ConfigType, device: string, keep?: JoyConfig): void {
  let config: JoyConfig
  try {
    config = loadConfig(configStore, type, device, keep)
  } catch (e) {
    config = emptyConfig()
    void showError("The joystick's saved settings can't be read", e)
  }
  preview = undefined
  set({ chosen: device, type, config, dirty: false })
}
/** With changes unsaved, asks whether to save them first. */
async function leave(): Promise<void> {
  const { dirty, type, chosen } = now()
  if (!dirty) return
  if (await confirm({ title: 'Joystick', text: `Save the changes to the ${configTypeName(type)} settings of ${chosen || 'this joystick'}?`, action: 'Save', cancel: "Don't Save" })) save()
  else set({ dirty: false })
}
export async function choose(device: string): Promise<void> {
  if (now().enabled || device === now().chosen) return
  await leave()
  load(defaultType(device), device)
}
/** Another type's settings; one with none saved starts from what is shown. */
export async function chooseType(type: ConfigType): Promise<void> {
  const s = now()
  if (s.enabled || type === s.type) return
  await leave()
  load(type, s.chosen, s.config)
}
/** The connected vehicle's type, or undefined: the settings follow it unless the joystick is flying. */
export async function followVehicle(type: ConfigType | undefined): Promise<void> {
  vehicle = type
  const s = now()
  if (type === undefined || s.enabled || watching === 0 || s.type === type) return
  await leave()
  load(type, s.chosen)
}
/** A page shows the joystick, until what is returned is called. */
export function watchJoystick(): () => void {
  startJoysticks()
  if (watching++ === 0 && !now().enabled) {
    const device = firstOf(now().devices)
    load(defaultType(device), device)
  }
  pace()
  return () => {
    watching--
    pace()
    if (watching === 0) void leave()
  }
}

const setup = (): JoystickSetup => {
  const { config, elevons, manual, rate } = now()
  return { config, options: { elevons, manual }, rate }
}
const apply = () => {
  if (now().enabled) link.call('joystick.change', setup()).catch((e: unknown) => showError('Joystick', e))
}
/** The person changes something, which is used at once and kept once it is saved. */
export function change(s: Partial<Pick<JoystickState, 'elevons' | 'manual'>> | ((c: JoyConfig) => JoyConfig)): void {
  set({ ...(typeof s === 'function' ? { config: s(now().config) } : s), dirty: true })
  apply()
}
export function setRate(hz: number): void {
  const rate = clampRate(hz)
  writeSetting('joystick_rate_hz', rate)
  set({ rate })
  pace()
  apply()
}
export function save(): void {
  const { type, chosen, config, elevons, manual } = now()
  saveConfig(configStore, type, chosen, config)
  writeSetting('joystick_config_type', type)
  writeSetting('joy_elevons', elevons)
  writeSetting('joy_manual_control', manual)
  if (chosen) writeSetting('joystick_name', chosen)
  set({ dirty: false })
}

const filters = [{ name: 'Joystick config files', extensions: ['joycfg'] }, { name: 'All files', extensions: ['*'] }]
export async function exportAll(): Promise<void> {
  try {
    if (now().dirty) save()
    await desktop.call('file.save', { title: 'Export joystick settings', name: 'joystick.joycfg', filters, text: '', data: new Uint8Array(exportConfigs(configStore)) })
  } catch (e) {
    await showError("Couldn't export the joystick settings", e)
  }
}
export async function importAll(): Promise<void> {
  if (!(await confirm({ title: 'Import joystick settings', text: 'The settings in the file replace those saved here. Export yours first if you want to keep them.', action: 'Import' }))) return
  try {
    const chosen = await desktop.call('file.openFiles', { title: 'Import joystick settings', filters, multiple: false })
    if (!chosen?.files[0]) return
    importConfigs(configStore, chosen.files[0].data, now().chosen)
    const s = now()
    load(s.type, s.chosen)
    apply()
  } catch (e) {
    await showError("Couldn't import the joystick settings", e)
  }
}

// ---- flying with it

/** TP JoystickSetup.ToggleEnabled: without a page, the joystick last used if it is plugged in, else the first. */
export async function toggleEnabled(): Promise<void> {
  if (now().enabled) return disable()
  tick()
  if (watching === 0) {
    const device = firstOf(now().devices)
    if (device) load(defaultType(device), device)
  }
  const s = now()
  if (!s.chosen || !s.devices.includes(s.chosen)) return showMessage('No joystick', 'Plug in a joystick first. One that is plugged in shows once you press a button on it.')
  writeSetting('joystick_name', s.chosen)
  const mine = new AbortController()
  flight = mine
  set({ enabled: true, connected: true })
  pace()
  const gone = (text: string) => void showMessage('Lost Joystick', text)
  try {
    const { ended } = await link.call('joystick.run', setup(), { signal: mine.signal })
    if (mine.signal.reason === 'lost') gone(`${s.chosen} is no longer there. Its channels went back to the transmitter.`)
    else if (ended === 'silent') gone('The joystick was not read for a second, so its channels went back to the transmitter. Enable it again to fly with it.')
  } catch (e) {
    if (mine.signal.reason === 'lost') gone(`${s.chosen} is no longer there.`)
    else await showError('The joystick is no longer enabled', e)
  } finally {
    if (flight === mine) {
      flight = undefined
      set({ enabled: false, connected: now().devices.length > 0 })
      preview = undefined
      pace()
    }
  }
}
function disable(): void {
  flight?.abort('stopped')
}
function lose(): void {
  if (!flight?.signal.aborted) flight?.abort('lost')
}
