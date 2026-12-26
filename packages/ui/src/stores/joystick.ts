import { create } from 'zustand'
import { emptyConfig, type Axis, type ConfigType, type JoyConfig } from '@tgcs/core/joystick/config.ts'
import { DEFAULT_RATE, type Reading } from '@tgcs/core/joystick/engine.ts'

export interface JoystickState {
  /** one is plugged in, or enabled: the chip shows */
  connected: boolean
  /** it flies the vehicle */
  enabled: boolean
  devices: readonly string[]
  /** those of them that are found and not read yet: Chromium reads a joystick once something on it was pressed */
  silent: readonly string[]
  /** the one whose settings are shown; it may be unplugged */
  chosen: string
  type: ConfigType
  config: JoyConfig
  elevons: boolean
  manual: boolean
  rate: number
  /** changed, and not saved yet */
  dirty: boolean
  /** what the chosen one has */
  axes: readonly { axis: Axis; name: string }[]
}
/** The joystick and its settings. Only joystick/session.ts changes it. */
export const useJoystick = create<JoystickState>(() => ({
  connected: false, enabled: false, devices: [], silent: [], chosen: '', type: '', config: emptyConfig(), elevons: false, manual: false, rate: DEFAULT_RATE, dirty: false, axes: [],
}))
/** What it reads, and the channels that makes, at its rate while a page shows it. */
export const useJoystickLive = create<{ reading: Reading | undefined; channels: readonly (number | null)[] }>(() => ({ reading: undefined, channels: [] }))
