/** The keys and mouse buttons of the gimbal's video, kept as TP keeps them. TP Controls/GimbalControlSettings.cs, GimbalVideoControl.cs */
/** .NET's Keys: a virtual key code with the modifiers above it */
export const SHIFT = 65536, CONTROL = 131072, ALT = 262144
/** .NET's MouseButtons, by the browser's button number */
export const BUTTONS = [1048576, 4194304, 2097152, 8388608, 16777216] as const
export interface MouseBinding { Item1: number; Item2: number }

export const defaultControls = {
  SlewLeft: 65, SlewRight: 68, SlewUp: 87, SlewDown: 83, ZoomIn: 69, ZoomOut: 81, SlewFastModifier: SHIFT, SlewSlowModifier: CONTROL,
  TakePicture: ALT | 70, ToggleRecording: ALT | 82, StartRecording: 0, StopRecording: 0, ToggleLockFollow: 76, SetLock: 0, SetFollow: 0, Retract: 0, Neutral: 78, PointDown: 0, Home: 72,
  MoveCameraToMouseLocation: { Item1: 0, Item2: BUTTONS[0] } as MouseBinding,
  MoveCameraPOIToMouseLocation: { Item1: CONTROL, Item2: BUTTONS[0] } as MouseBinding,
  TrackObjectUnderMouse: { Item1: ALT, Item2: BUTTONS[0] } as MouseBinding,
  SlewSpeedSlow: 1, SlewSpeedNormal: 5, SlewSpeedFast: 25, ZoomSpeed: 1, CameraHFOV: 40, CameraVFOV: 30, UseFOVReportedByCamera: true, DefaultLockedMode: false,
}
export type Controls = typeof defaultControls
type Of<T> = { [K in keyof Controls]: Controls[K] extends T ? K : never }[keyof Controls]
export type MouseKey = Of<MouseBinding>
export const keyNames = {
  SlewLeft: 'Slew Left', SlewRight: 'Slew Right', SlewUp: 'Slew Up', SlewDown: 'Slew Down', ZoomIn: 'Zoom In', ZoomOut: 'Zoom Out', SlewFastModifier: 'Slew Fast Modifier', SlewSlowModifier: 'Slew Slow Modifier',
  TakePicture: 'Take Picture', ToggleRecording: 'Toggle Recording', StartRecording: 'Start Recording', StopRecording: 'Stop Recording', ToggleLockFollow: 'Toggle Lock/Follow', SetLock: 'Set Lock', SetFollow: 'Set Follow',
  Retract: 'Retract', Neutral: 'Neutral', PointDown: 'Point Down', Home: 'Home',
} as const
export type KeyKey = keyof typeof keyNames
export const mouseNames: Record<MouseKey, string> = { MoveCameraToMouseLocation: 'Click Pan/Tilt', MoveCameraPOIToMouseLocation: 'Click Point-of-Interest', TrackObjectUnderMouse: 'Click Track Object' }
export const isModifierKey = (k: KeyKey): boolean => k === 'SlewFastModifier' || k === 'SlewSlowModifier'
/** held down, and so without modifiers of their own */
export const isHeld = (k: KeyKey): boolean => k.startsWith('Slew') || k.startsWith('Zoom')

/** The `GimbalControlPreferences` setting; what is missing or of another type is TP's default. */
export function parseControls(json: string): Controls {
  let kept: Record<string, unknown> = {}
  try { const j: unknown = JSON.parse(json || '{}'); if (j && typeof j === 'object') kept = j as Record<string, unknown> } catch { /* as if it was never kept */ }
  const out: Record<string, unknown> = { ...defaultControls }
  for (const [k, v] of Object.entries(defaultControls)) {
    const own = kept[k]
    if (typeof v !== 'object') { if (typeof own === typeof v) out[k] = own } else {
      const m = own as Partial<MouseBinding> | null | undefined
      if (typeof m?.Item1 === 'number' && typeof m.Item2 === 'number') out[k] = { Item1: m.Item1, Item2: m.Item2 }
    }
  }
  return out as Controls
}

const names: Record<number, string> = { 8: 'Backspace', 9: 'Tab', 13: 'Enter', 27: 'Esc', 32: 'Space', 33: 'Page Up', 34: 'Page Down', 35: 'End', 36: 'Home', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 45: 'Insert', 46: 'Delete', 186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`', 219: '[', 220: '\\', 221: ']', 222: "'" }
const modifiers = (v: number): string[] => [...(v & CONTROL ? ['Ctrl'] : []), ...(v & ALT ? ['Alt'] : []), ...(v & SHIFT ? ['Shift'] : [])]
export function keyText(v: number): string {
  const code = v & 0xffff
  const key = !code ? '' : code >= 112 && code <= 135 ? `F${code - 111}` : code >= 96 && code <= 105 ? `Num ${code - 96}` : names[code] ?? String.fromCharCode(code)
  return [...modifiers(v), ...(key ? [key] : [])].join('+')
}
export const mouseText = (b: MouseBinding): string =>
  b.Item2 ? [...modifiers(b.Item1), ['Left', 'Middle', 'Right', 'Back', 'Forward'][(BUTTONS as readonly number[]).indexOf(b.Item2)] ?? '?'].join('+') : ''

/** The other names that have the same binding. TP's "Key Binding Clash". */
export function clashes(c: Controls, name: KeyKey | MouseKey, value: number | MouseBinding): string[] {
  if (typeof value === 'object') return value.Item2 ? (Object.keys(mouseNames) as MouseKey[]).filter((k) => k !== name && c[k].Item1 === value.Item1 && c[k].Item2 === value.Item2).map((k) => mouseNames[k]) : []
  return value ? (Object.keys(keyNames) as KeyKey[]).filter((k) => k !== name && c[k] === value).map((k) => keyNames[k]) : []
}

/** What the held keys ask for. */
export function movement(c: Controls, held: ReadonlySet<number>, mods: number): { pitch: number; yaw: number; zoom: number } {
  const on = (k: number): number => (k !== 0 && held.has(k) ? 1 : 0)
  const speed = mods && mods === c.SlewFastModifier ? c.SlewSpeedFast : mods && mods === c.SlewSlowModifier ? c.SlewSpeedSlow : c.SlewSpeedNormal
  // 0 and never -0, which is another number to a comparison
  return { pitch: (on(c.SlewUp) - on(c.SlewDown)) * speed || 0, yaw: (on(c.SlewRight) - on(c.SlewLeft)) * speed || 0, zoom: (on(c.ZoomIn) - on(c.ZoomOut)) * c.ZoomSpeed || 0 }
}
/** What a key does once when pressed. */
export const pressed = (c: Controls, key: number): KeyKey[] => (Object.keys(keyNames) as KeyKey[]).filter((k) => !isHeld(k) && c[k] !== 0 && c[k] === key)
