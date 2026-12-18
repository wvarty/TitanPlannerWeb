/**
 * A fixed-wing plane's motors, as its servo outputs set them: each output set to Throttle, Throttle Left or Throttle Right
 * drives one. ArduPlane has no motor test for them (MAV_CMD_DO_MOTOR_TEST is the quadplane's), so Motor Setup spins one by
 * borrowing its output: its function is set to none, which lets DO_SET_SERVO drive it, and then set back.
 * TP Utilities/FixedWingMotors.cs.
 */
export const NONE = 0, THROTTLE = 70, THROTTLE_LEFT = 73, THROTTLE_RIGHT = 74
export interface WingMotor {
  name: string
  /** its output, from 1; 0 for none */
  servo: number
  function: number
}
export type Functions = ReadonlyMap<number, number>

const rank = (f: number) => (f === THROTTLE_LEFT ? 0 : f === THROTTLE_RIGHT ? 1 : 2)
export const isWingMotor = (f: number): boolean => f === THROTTLE || f === THROTTLE_LEFT || f === THROTTLE_RIGHT

/**
 * The motors of the outputs' functions (output to function): the left ones first, then the right ones, then those on
 * Throttle, each in output order. One is "Motor"; with more, Throttle Left and Right are the left and right motors and the
 * rest are lettered.
 */
export function findWingMotors(functions: Functions): WingMotor[] {
  const outputs = [...functions].filter(([, f]) => isWingMotor(f)).sort(([a, f], [b, g]) => rank(f) - rank(g) || a - b)
  if (outputs.length === 1) return [{ name: 'Motor', servo: outputs[0]![0], function: outputs[0]![1] }]
  const seen = new Map<number, number>()
  return outputs.map(([servo, f]) => {
    const side = f === THROTTLE_LEFT ? 'Left motor' : f === THROTTLE_RIGHT ? 'Right motor' : 'Motor'
    const lettered = f === THROTTLE || outputs.filter(([, g]) => g === f).length > 1
    const n = seen.get(f) ?? 0
    seen.set(f, n + 1)
    return { name: lettered ? `${side} ${String.fromCharCode(65 + n)}` : side, servo, function: f }
  })
}
/** The output's pulse for a throttle in percent, between its SERVOn_MIN and SERVOn_MAX. */
export function throttlePwm(min: number, max: number, reversed: boolean, percent: number): number {
  const travel = ((max - min) * Math.min(100, Math.max(0, percent))) / 100
  return Math.round(reversed ? max - travel : min + travel)
}
/** What to write to move a motor (on `servo`, 0 for none) to `target`: their functions swap, so nothing is lost. */
export function moveWingMotor(servo: number, f: number, target: number, targetFunction: number): Map<number, number> {
  const writes = new Map<number, number>()
  if (servo > 0 && servo !== target) writes.set(servo, targetFunction)
  return writes.set(target, f)
}
/** What to write for two motors when the one that spun is the left (or right) one. */
export const assignTwin = (spun: WingMotor, other: WingMotor, spunIsLeft: boolean): Map<number, number> => new Map([
  [spun.servo, spunIsLeft ? THROTTLE_LEFT : THROTTLE_RIGHT], [other.servo, spunIsLeft ? THROTTLE_RIGHT : THROTTLE_LEFT],
])

/** A vehicle's borrowed outputs and the functions to set back, as TP keeps them in its settings: "7:3=73;4=74". */
export const formatBorrowed = (sysid: number, functions: Functions): string => `${sysid}:${[...functions].map(([s, f]) => `${s}=${f}`).join(';')}`
export function parseBorrowed(text: string | null | undefined): { sysid: number; functions: Map<number, number> } | undefined {
  const m = /^(\d+):(.+)$/.exec(text ?? '')
  if (!m) return undefined
  const functions = new Map<number, number>()
  for (const pair of m[2]!.split(';').filter(Boolean)) {
    const p = /^(-?\d+)=(-?\d+)$/.exec(pair)
    if (!p) return undefined
    functions.set(Number(p[1]), Number(p[2]))
  }
  return functions.size > 0 ? { sysid: Number(m[1]), functions } : undefined
}
