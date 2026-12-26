import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'

export type Position = 'low' | 'mid' | 'high'
/** One command, and where it puts the output. */
export interface Step { command: number; params: number[]; position: Position }

/** The servos TP works, by output. TP ServoOptions starts at 5. */
export const servos = Array.from({ length: 12 }, (_, i) => i + 5)
export const LOW = 1100, HIGH = 1900, PWM_MAX = 2500
/** TP ServoOptions: halfway, a whole number toward Low. */
export function servoPwm(position: Position, low: number, high: number): number {
  return position === 'low' ? low : position === 'high' ? high : Math.trunc((high - low) / 2) + low
}
export const servoStep = (servo: number, position: Position, low: number, high: number): Step =>
  ({ command: MAV_CMD.DO_SET_SERVO, params: [servo, servoPwm(position, low, high)], position })
/** Which button is lit: where the vehicle says the output is, or where it doesn't say, where it was last put from here. */
export function servoIsAt(position: Position, low: number, high: number, output: number, last: Position | undefined): boolean {
  return output > 0 ? output === servoPwm(position, low, high) : last === position
}
export const relayStep = (relay: number, position: 'low' | 'high'): Step => ({ command: MAV_CMD.DO_SET_RELAY, params: [relay, position === 'high' ? 1 : 0], position })
/** A switch of the transmitter, worked from here. TP FlightDataActions.Run. */
export const auxStep = (fn: number, position: Position): Step => ({ command: MAV_CMD.DO_AUX_FUNCTION, params: [fn, { low: 0, mid: 1, high: 2 }[position]], position })

/** TP BUT_Repeat_Click: low, high, and low again. */
export const toggleOrder = ['low', 'high', 'low'] as const
export const TOGGLE_PAUSE = 200

/** A PWM kept as text. TP reads what is not a whole number as 0; here the usual one stands in, as no servo wants 0. */
export function keptPwm(text: string, otherwise: number): number {
  const t = text.trim()
  return /^\d{1,4}$/.test(t) && Number(t) <= PWM_MAX ? Number(t) : otherwise
}
