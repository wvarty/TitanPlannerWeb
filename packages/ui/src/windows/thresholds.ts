import type { StatusMessage } from '@tgcs/core/api/link.ts'
import { EKF_STATUS_FLAGS as F } from '@tgcs/core/mavlink/generated/enums.ts'

export type Level = 'good' | 'caution' | 'bad'
/** Past the first a bar is yellow, past the second red; at them it is not yet. */
export const level = (value: number, [doubtful, bad]: readonly [number, number]): Level => (value > bad ? 'bad' : value > doubtful ? 'caution' : 'good')

/** TP EKFStatus.cs: a limit to look into it, and one past which its position can't be relied on. */
export const EKF_LIMITS = [0.5, 0.8] as const
export const ekfErrors = [
  ['ekfvelv', 'Velocity'], ['ekfposhor', 'Horizontal position'], ['ekfposvert', 'Vertical position'], ['ekfcompv', 'Compass'], ['ekfteralt', 'Terrain'],
] as const
/** `needed`: one that is missing is red; the others are only not in use. */
const estimates: readonly (readonly [flag: number, name: string, needed: boolean])[] = [
  [F.EKF_ATTITUDE, 'Attitude', true], [F.EKF_VELOCITY_HORIZ, 'Horizontal velocity', true], [F.EKF_VELOCITY_VERT, 'Vertical velocity', false],
  [F.EKF_POS_HORIZ_ABS, 'Absolute position', true], [F.EKF_POS_HORIZ_REL, 'Relative position', false], [F.EKF_POS_VERT_ABS, 'Altitude', true],
  [F.EKF_POS_VERT_AGL, 'Height above ground', false], [F.EKF_PRED_POS_HORIZ_ABS, 'Predicted absolute position', false],
  [F.EKF_PRED_POS_HORIZ_REL, 'Predicted relative position', false],
]
/** What is wrong while it is set. */
const faults = [[F.EKF_UNINITIALIZED, 'Not initialized'], [F.EKF_CONST_POS_MODE, 'Constant position mode'], [F.EKF_GPS_GLITCHING, 'GPS glitching']] as const
export const ekfFaults = (flags: number): string[] => faults.filter(([flag]) => (flags & flag) !== 0).map(([, name]) => name)
export interface Estimate { name: string; light: 'good' | 'bad' | 'off' }
export const ekfEstimates = (flags: number): Estimate[] =>
  estimates.map(([flag, name, needed]) => ({ name, light: (flags & flag) !== 0 ? 'good' : needed ? 'bad' : 'off' }))

/** TP Vibration.cs, in m/s²; ArduPilot's guide has over 30 as too much and over 60 as almost always trouble. */
export const VIBRATION_LIMITS = [30, 60] as const
export const VIBRATION_MAX = 90
export const clips = [['vibeclip0', 'First accelerometer'], ['vibeclip1', 'Second'], ['vibeclip2', 'Third']] as const

/** A vehicle that fails its checks says so by itself every 30 s: ArduPilot AP_Arming.cpp, PREARM_DISPLAY_PERIOD. */
const REPEATED = 35_000
/** Given this long after being asked, it has answered, and what it said before no longer counts. TP PrearmStatus.cs. */
const ANSWERED = 1000
/** The time from which its messages count. `asked` is 0 until it is. */
export const prearmSince = (asked: number, now: number): number => Math.max(now - REPEATED, now > asked + ANSWERED ? asked : 0)
/** The checks that fail, each once. */
export const prearmFailures = (messages: readonly Pick<StatusMessage, 'time' | 'text'>[], since: number): string[] =>
  [...new Set(messages.filter((m) => m.time > since && m.text.toLowerCase().startsWith('prearm:')).map((m) => m.text))]
