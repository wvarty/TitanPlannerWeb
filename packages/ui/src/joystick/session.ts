/**
 * The joystick: found, shown and set up in any window, and read to fly with in the main one, for the link host. TP
 * Joystick/JoystickSetup.cs, JoystickDevices.cs, and the start and stop of JoystickBase.cs. docs/adr has why the browser's
 * Gamepad API, and why HID lists them.
 */
import {
  configFileDevice, configTypeName, defaultConfigType, emptyConfig, exportConfigs, importConfigs, loadConfig, saveConfig, type ConfigStore, type ConfigType, type JoyConfig,
} from '@tgcs/core/joystick/config.ts'
import { clampRate, DEFAULT_RATE, JoystickEngine, type Param } from '@tgcs/core/joystick/engine.ts'
import type { JoystickSetup } from '@tgcs/core/api/joystick.ts'
import { confirm, showError, showMessage } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { desktop, link } from '../stores/clients.ts'
import { useJoystick as state, useJoystickLive as live, type JoystickState } from '../stores/joystick.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { controllers, onControllers } from './devices.ts'
import { joysticks, padAxes, readPad, type Found, type Joystick } from './gamepad.ts'

const linux = typeof navigator !== 'undefined' && navigator.platform.startsWith('Linux')
const now = () => state.getState()
const set = (s: Partial<JoystickState>) => state.setState(s)

/** TP keeps files in its folder; here they are settings under the files' names, and this setting has them in the order they were saved. */
const FILES = 'joystick_files'
const listed = (): string[] => readSetting(FILES, '').split('\n').filter(Boolean)
/**
 * A joystick's name from before HID listed it, by its name now: Chromium's for it, which only Chromium knew then. What was saved
 * under that one is the joystick's own until it is saved again.
 */
const aliases = new Map<string, string>()
const renamed = (file: string, from: string, to: string): string | undefined => {
  const end = `-${configFileDevice(from)}.xml`
  return file.endsWith(end) ? `${file.slice(0, -end.length)}-${configFileDevice(to)}.xml` : undefined
}
export const configStore: ConfigStore = {
  read: (file) => {
    const own = readSetting(file, '')
    if (own) return own
    for (const [name, was] of aliases) {
      const old = renamed(file, name, was)
      if (old) return readSetting(old, '') || undefined
    }
    return undefined
  },
  files: () => {
    const own = listed()
    const old = [...aliases].flatMap(([name, was]) => own.flatMap((f) => renamed(f, was, name) ?? []))
    return [...old.filter((f) => !own.includes(f)), ...own]
  },
  write(files) {
    for (const [name, text] of Object.entries(files)) writeSetting(name, text)
    writeSetting(FILES, [...listed().filter((f) => !(f in files)), ...Object.keys(files)].join('\n'))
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

/**
 * The main window reads the joystick and flies with it. The joystick's own window (TP JoystickSetup.Window) shows and changes it,
 * and asks the main one for what flies: closed, it leaves the joystick flying, as TP's does.
 */
let owner = false
type Flying = Pick<JoystickState, 'chosen' | 'type' | 'config' | 'elevons' | 'manual' | 'rate'>
/** why it can't be enabled, for the window that asked */
interface Problem { title: string; text: string }
type Wire =
  | { t: 'ask' }
  | ({ t: 'flying'; enabled: boolean } & Flying)
  | ({ t: 'enable'; id: string } & Flying)
  | { t: 'answer'; id: string; problem?: Problem | undefined }
  | { t: 'disable' }
  | ({ t: 'change' } & Flying)
const wire = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('tgcs:joystick')
const say = (m: Wire): void => wire?.postMessage(m)
const flying = (): Flying => {
  const { chosen, type, config, elevons, manual, rate } = now()
  return { chosen, type, config, elevons, manual, rate }
}
const answers = new Map<string, (p: Problem | undefined) => void>()

/** what HID lists, heard from or not */
let found: readonly Found[] = []
async function list(): Promise<void> {
  found = await controllers()
  tick()
}

/** Starts looking for joysticks; again does nothing. `mine`: this is the main window. */
export function startJoysticks(mine = false): void {
  if (timer !== undefined) return
  owner = mine
  set({ rate: clampRate(readSetting('joystick_rate_hz', DEFAULT_RATE)), elevons: readSetting('joy_elevons', false), manual: readSetting('joy_manual_control', false) })
  if (owner) link.on('joystickButton', ({ action, ok, text }) => toast({ key: `joystick ${action}`, tone: ok ? 'success' : 'error', title: ok ? action : `${action} failed`, text: ok ? undefined : text }))
  window.addEventListener('gamepadconnected', tick)
  window.addEventListener('gamepaddisconnected', tick)
  // TP JoystickDevices: listed as one comes or goes, and again a little later, as a system can list one a moment after it arrives
  onControllers(() => {
    void list()
    setTimeout(() => void list(), 2500)
  })
  void list()
  wire?.addEventListener('message', (e: MessageEvent<Wire>) => void hear(e.data))
  if (!owner) say({ t: 'ask' })
  tick()
  pace()
}
/** What another window says. */
async function hear(m: Wire): Promise<void> {
  if (owner) {
    if (m.t === 'ask') say({ t: 'flying', enabled: now().enabled, ...flying() })
    else if (m.t === 'disable') disable()
    else if (m.t === 'change') {
      if (!now().enabled) return
      const { chosen: _, type: __, ...rest } = m
      set(rest)
      pace()
      apply()
    } else if (m.t === 'enable') {
      // with what that window shows, saved or not, as TP enables through its page
      const { t: _, id, ...with_ } = m
      set({ ...with_, dirty: false })
      preview = undefined
      say({ t: 'answer', id, problem: now().enabled ? undefined : enable() })
    }
    return
  }
  if (m.t === 'answer') {
    answers.get(m.id)?.(m.problem)
    answers.delete(m.id)
  } else if (m.t === 'flying') {
    const s = now()
    if (!m.enabled) {
      if (s.enabled) set({ enabled: false, connected: s.devices.length > 0 })
      preview = undefined
      return pace()
    }
    const { t: _, enabled: __, ...with_ } = m
    // what is changed here and not saved goes on flying: it is what the page shows
    if (s.dirty && s.chosen === m.chosen && s.type === m.type) say({ t: 'change', ...flying() })
    else set({ ...with_, dirty: false })
    set({ enabled: true, connected: true })
    preview = undefined
    pace()
  }
}
function pace(): void {
  const { enabled, rate } = now()
  const next = (owner && enabled) || watching > 0 ? Math.round(1000 / rate) : IDLE
  if (next === period) return
  period = next
  clearInterval(timer)
  timer = setInterval(tick, next)
}

/** A joystick heard for the first time has the name Chromium gives it too: what was saved under that one is its own. */
function know(all: ReadonlyMap<string, Joystick>): void {
  let mine = false
  for (const [name, { alias }] of all) {
    if (!alias || alias === name || aliases.get(name) === alias) continue
    aliases.set(name, alias)
    mine ||= name === now().chosen
  }
  const s = now()
  if (mine && watching > 0 && !s.enabled && !s.dirty) load(defaultType(s.chosen), s.chosen)
}

function tick(): void {
  const all = joysticks(navigator.getGamepads().filter((p) => p?.connected), found)
  let s = now()
  const devices = [...all.keys()], silent = devices.filter((d) => !all.get(d)!.pad)
  if (devices.join('\n') !== s.devices.join('\n') || silent.join('\n') !== s.silent.join('\n')) set({ devices, silent, connected: devices.length > 0 || s.enabled })
  know(all)
  s = now()
  const pad = all.get(s.chosen)?.pad
  const fly = owner && s.enabled
  if (fly && !pad) return lose()
  if (!pad) {
    if (s.axes.length) set({ axes: [] })
    if (live.getState().reading) live.setState({ reading: undefined, channels: [] })
    // none was there to choose when the page opened
    if (watching > 0 && s.chosen === '' && devices.length > 0) void choose(firstOf(devices))
    return
  }
  if (!fly && watching === 0) return
  const axes = padAxes(pad, linux)
  if (axes.length !== s.axes.length || axes.some((a, i) => a.name !== s.axes[i]!.name)) set({ axes })
  const reading = readPad(pad, linux)
  // another window's page shows what it reads itself: the main one flies
  if (!fly) {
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
  if (!now().enabled) return
  if (owner) link.call('joystick.change', setup()).catch((e: unknown) => showError('Joystick', e))
  else say({ t: 'change', ...flying() })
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

const noJoystick: Problem = { title: 'No joystick', text: 'No joystick detected. Connect one to list it.' }
/** Chromium reads one only after something on it was pressed. */
const pressFirst = (name: string): Problem => ({ title: 'Joystick', text: `Press any button on ${name}, then enable it. It is found, and read once something on it was pressed.` })
/** Why the chosen one can't fly, if it can't. */
function unable(): Problem | undefined {
  const s = now()
  if (!s.chosen || !s.devices.includes(s.chosen)) return noJoystick
  return s.silent.includes(s.chosen) ? pressFirst(s.chosen) : undefined
}
/** In the main window: flies with the chosen one, or says why not. What ends it later is said there. */
function enable(): Problem | undefined {
  tick()
  const no = unable()
  if (no) return no
  const s = now()
  writeSetting('joystick_name', s.chosen)
  const mine = new AbortController()
  flight = mine
  set({ enabled: true, connected: true })
  say({ t: 'flying', enabled: true, ...flying() })
  pace()
  const gone = (text: string) => void showMessage('Lost Joystick', text)
  link.call('joystick.run', setup(), { signal: mine.signal }).then(({ ended }) => {
    if (mine.signal.reason === 'lost') gone(`${s.chosen} disconnected. RC override released.`)
    else if (ended === 'silent') gone('No joystick input for 1 s. RC override released.')
  }, (e: unknown) => {
    if (mine.signal.reason === 'lost') gone(`${s.chosen} disconnected.`)
    else void showError('Joystick disabled', e)
  }).finally(() => {
    if (flight !== mine) return
    flight = undefined
    set({ enabled: false, connected: now().devices.length > 0 })
    say({ t: 'flying', enabled: false, ...flying() })
    preview = undefined
    pace()
  })
  return undefined
}
/** TP JoystickSetup.ToggleEnabled: without a page, the joystick last used if it is plugged in, else the first. */
export async function toggleEnabled(): Promise<void> {
  if (now().enabled) return owner ? disable() : say({ t: 'disable' })
  tick()
  if (watching === 0) {
    const device = firstOf(now().devices)
    if (device) load(defaultType(device), device)
  }
  const said = (p: Problem | undefined): Promise<void> | undefined => p && showMessage(p.title, p.text)
  if (owner) return said(enable())
  // the main window flies: what this one shows is what it flies with
  const no = unable()
  if (no) return said(no)
  const id = crypto.randomUUID()
  const answer = new Promise<Problem | undefined>((resolve) => {
    answers.set(id, resolve)
    setTimeout(() => { if (answers.delete(id)) resolve({ title: 'Joystick', text: "The main window didn't answer." }) }, 5000)
  })
  say({ t: 'enable', id, ...flying() })
  return said(await answer)
}
function disable(): void {
  flight?.abort('stopped')
}
function lose(): void {
  if (!flight?.signal.aborted) flight?.abort('lost')
}
