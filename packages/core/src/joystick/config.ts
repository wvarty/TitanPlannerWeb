/** A joystick's configuration and how it is kept: TP ExtLibs/ArduPilot/Joystick/JoystickBase.cs, JoyChannel.cs, JoyButton.cs. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { XMLParser } from 'fast-xml-parser'

/** TP joystickaxis, in its order. Pass is the channel's trim; Custom1 and 2 are set by a button; UINT16_MAX sends 65535. */
export const axes = [
  'None', 'Pass', 'ARx', 'ARy', 'ARz', 'AX', 'AY', 'AZ', 'FRx', 'FRy', 'FRz', 'FX', 'FY', 'FZ', 'Rx', 'Ry', 'Rz', 'VRx', 'VRy', 'VRz', 'VX', 'VY', 'VZ',
  'X', 'Y', 'Z', 'Slider1', 'Slider2', 'Hatud1', 'Hatlr2', 'Custom1', 'Custom2', 'UINT16_MAX',
] as const
export type Axis = (typeof axes)[number]
/** TP buttonfunction, in its order. */
export const buttonFunctions = [
  'ChangeMode', 'Do_Set_Relay', 'Do_Repeat_Relay', 'Do_Set_Servo', 'Do_Repeat_Servo', 'Arm', 'Disarm', 'Digicam_Control', 'TakeOff', 'Mount_Mode',
  'Toggle_Pan_Stab', 'Gimbal_pnt_track', 'Mount_Control_0', 'Button_axis0', 'Button_axis1',
] as const
export type ButtonFunction = (typeof buttonFunctions)[number]

export interface JoyChannel { axis: Axis; reverse: boolean; expo: number }
export interface JoyButton { buttonno: number; function: ButtonFunction; mode: string; p1: number; p2: number; p3: number; p4: number; state: boolean }
export interface JoyConfig {
  /** channel 1 is [1], as in TP's file */
  channels: JoyChannel[]
  buttons: JoyButton[]
}
export const CHANNELS = 18
const CHANNEL_SLOTS = 20
export const BUTTON_SLOTS = 128

export const noChannel: JoyChannel = { axis: 'None', reverse: false, expo: 0 }
export const noButton: JoyButton = { buttonno: -1, function: 'ChangeMode', mode: '', p1: 0, p2: 0, p3: 0, p4: 0, state: false }
export const emptyConfig = (): JoyConfig => ({
  channels: Array.from({ length: CHANNEL_SLOTS }, () => ({ ...noChannel })), buttons: Array.from({ length: BUTTON_SLOTS }, () => ({ ...noButton })),
})

/** The vehicle types with a configuration of their own, and '' for every other. */
export const configTypes = ['ArduPlane', 'ArduCopter2', 'ArduRover', ''] as const
export type ConfigType = (typeof configTypes)[number]
export const configTypeName = (t: ConfigType): string => ({ ArduPlane: 'Plane', ArduCopter2: 'Copter', ArduRover: 'Rover', '': 'Other vehicles' })[t]
export const configTypeFor = (firmware: string): ConfigType => configTypes.find((t) => t === firmware) ?? ''

export type Kind = 'joystickbuttons' | 'joystickaxis'
/** A joystick's name as it is put in a file name: what Windows does not allow in one is an underscore, on every system. */
// eslint-disable-next-line no-control-regex
export const configFileDevice = (device: string | null | undefined): string => (device ?? '').trim().replace(/[\x00-\x1f"<>|:*?\\/]/g, '_')
/** For a type and a joystick; '' for the files from before, one per type. */
export function configFileName(kind: Kind, type: ConfigType, device: string | null | undefined): string {
  const name = configFileDevice(device)
  return `${kind}${type}${name === '' ? '' : `-${name}`}.xml`
}
export function parseConfigFileName(kind: Kind, file: string): { type: ConfigType; device: string } | null {
  const low = file.toLowerCase()
  if (!low.startsWith(kind) || !low.endsWith('.xml')) return null
  const rest = file.slice(kind.length, -4)
  const dash = rest.indexOf('-')
  const type = configTypes.find((t) => t === (dash < 0 ? rest : rest.slice(0, dash)))
  return type === undefined ? null : { type, device: dash < 0 ? '' : rest.slice(dash + 1) }
}

// ---- the files, as .NET's XmlSerializer writes them, so that TP reads ours and we read its

const escape = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
const document = (root: string, item: string, list: readonly Record<string, string | number | boolean>[]): string => [
  '<?xml version="1.0" encoding="utf-8"?>', `<${root} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">`,
  ...list.flatMap((o) => [`  <${item}>`, ...Object.entries(o).map(([k, v]) => `    <${k}>${escape(String(v))}</${k}>`), `  </${item}>`]), `</${root}>`,
].join('\n')
export const writeChannels = (c: JoyConfig): string =>
  document('ArrayOfJoyChannel', 'JoyChannel', c.channels.map((o, i) => ({ channel: o.axis === 'None' && !o.expo && !o.reverse ? 0 : i, axis: o.axis, reverse: o.reverse, expo: o.expo })))
export const writeButtons = (c: JoyConfig): string =>
  document('ArrayOfJoyButton', 'JoyButton', c.buttons.map(({ mode, ...o }) => ({ buttonno: o.buttonno, function: o.function, ...(mode && { mode }), p1: o.p1, p2: o.p2, p3: o.p3, p4: o.p4, state: o.state })))

const parser = new XMLParser({ parseTagValue: false, isArray: (name) => name === 'JoyChannel' || name === 'JoyButton' })
function items(xml: string, root: string, item: string): Record<string, unknown>[] {
  const list = ((parser.parse(xml) as Record<string, unknown>)[root] as Record<string, unknown> | undefined)?.[item]
  if (!Array.isArray(list)) throw new Error(`Not a joystick's ${item} file`)
  return list as Record<string, unknown>[]
}
const number = (v: unknown, or = 0): number => (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : or)
const yes = (v: unknown) => v === 'true' || v === '1'
export const readChannels = (xml: string): JoyChannel[] => {
  const read = items(xml, 'ArrayOfJoyChannel', 'JoyChannel').map((o): JoyChannel => ({ axis: axes.find((a) => a === o['axis']) ?? 'None', reverse: yes(o['reverse']), expo: Math.trunc(number(o['expo'])) }))
  return Array.from({ length: CHANNEL_SLOTS }, (_, i) => read[i] ?? { ...noChannel })
}
export const readButtons = (xml: string): JoyButton[] => {
  const read = items(xml, 'ArrayOfJoyButton', 'JoyButton').map((o): JoyButton => {
    const known = buttonFunctions.find((f) => f === o['function'])
    return {
      // one whose function we don't know must not become the first one
      buttonno: known ? Math.trunc(number(o['buttonno'], -1)) : -1, function: known ?? 'ChangeMode', mode: typeof o['mode'] === 'string' ? o['mode'] : '',
      p1: number(o['p1']), p2: number(o['p2']), p3: number(o['p3']), p4: number(o['p4']), state: yes(o['state']),
    }
  })
  return Array.from({ length: BUTTON_SLOTS }, (_, i) => read[i] ?? { ...noButton })
}

// ---- which of those saved is used

/** Where they are kept, by TP's file names. */
export interface ConfigStore {
  read(file: string): string | undefined
  write(files: Record<string, string>): void
  /** newest last */
  files(): string[]
}
const saved = (s: ConfigStore, type: ConfigType, device: string) =>
  s.read(configFileName('joystickaxis', type, device)) !== undefined || s.read(configFileName('joystickbuttons', type, device)) !== undefined
/** Whether a type has one a joystick would start with: its own, or the type's from before. */
export const configSaved = (s: ConfigStore, type: ConfigType, device: string): boolean => saved(s, type, device) || saved(s, type, '')
/** The one saved last that a joystick can start from: its own, or one from before, of any type. */
export function newestSaved(s: ConfigStore, device: string): { type: ConfigType; device: string } | undefined {
  const name = configFileDevice(device)
  return s.files().map((f) => parseConfigFileName('joystickaxis', f)).filter((c) => c !== null).filter((c) => c.device === '' || c.device === name).at(-1)
}
/** `vehicle`: the connected one's type. `last`: the type saved last (TP joystick_config_type). */
export function defaultConfigType(s: ConfigStore, device: string, vehicle: ConfigType | undefined, last: string | undefined): ConfigType {
  return vehicle ?? configTypes.find((t) => t === last) ?? newestSaved(s, device)?.type ?? ''
}
/**
 * The configuration of a type for a joystick: its own, the type's from before, then the one saved last; with none of them
 * an empty one. Throws when what is saved can't be read. `keep`: what to go on with in place of the last two, so that it can be saved as that type's.
 */
export function loadConfig(s: ConfigStore, type: ConfigType, device: string, keep?: JoyConfig): JoyConfig {
  const from = saved(s, type, device) ? { type, device } : saved(s, type, '') ? { type, device: '' } : keep ? undefined : newestSaved(s, device)
  if (!from) return keep ?? emptyConfig()
  const out = emptyConfig()
  const channels = s.read(configFileName('joystickaxis', from.type, from.device)), buttons = s.read(configFileName('joystickbuttons', from.type, from.device))
  if (channels !== undefined) out.channels = readChannels(channels)
  if (buttons !== undefined) out.buttons = readButtons(buttons)
  return out
}
export const saveConfig = (s: ConfigStore, type: ConfigType, device: string, c: JoyConfig): void =>
  s.write({ [configFileName('joystickbuttons', type, device)]: writeButtons(c), [configFileName('joystickaxis', type, device)]: writeChannels(c) })

const ours = (name: string) => /^joystick(button|axis).*\.xml$/.test(name)
/** Every configuration in one file. TP ExportConfig. */
export function exportConfigs(s: ConfigStore): Uint8Array {
  const files = s.files().filter(ours)
  if (!files.length) throw new Error('No joystick configurations are saved')
  return zipSync(Object.fromEntries(files.map((f) => [f, strToU8(s.read(f) ?? '')])))
}
/**
 * Takes the configurations out of an exported file. One from before joysticks had their own has one per type: as the
 * joystick's own would be read before it, that is replaced too, unless the file has it. TP ImportConfig.
 */
export function importConfigs(s: ConfigStore, file: Uint8Array, device: string): void {
  let found: Record<string, Uint8Array>
  try {
    found = unzipSync(file)
  } catch {
    throw new Error('This is not a joystick config file')
  }
  const out: Record<string, string> = {}
  for (const [path, data] of Object.entries(found)) {
    const name = path.split(/[\\/]/).at(-1) ?? ''
    if (!ours(name)) continue
    const text = strFromU8(data)
    if (name.startsWith('joystickaxis')) readChannels(text)
    else readButtons(text)
    out[name] = text
  }
  if (!Object.keys(out).length) throw new Error('The file has no joystick configurations')
  if (device !== '') {
    const names = new Set(Object.keys(out).map((n) => n.toLowerCase()))
    for (const [name, text] of Object.entries(out)) for (const kind of ['joystickbuttons', 'joystickaxis'] as const) {
      const c = parseConfigFileName(kind, name)
      if (c?.device !== '') continue
      const own = configFileName(kind, c.type, device)
      if (!names.has(own.toLowerCase())) out[own] = text
    }
  }
  s.write(out)
}
