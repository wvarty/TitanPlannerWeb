/** Motor Setup: the motors a frame has, the outputs they are on, and what a test spins. TP ConfigMotorTest.cs, Utilities/MotorTestRun.cs. */
import { MAV_TYPE } from '../mavlink/generated/enums.ts'
import type { ParamValues as Params, Write } from './types.ts'

/** core/data/APMotorLayout.json, which ArduPilot's AP_Motors library test writes */
export interface MotorLayouts {
  Version: string
  layouts: { Class: number; Type: number; motors: { Number: number; TestOrder: number; Rotation: string }[] }[]
}
export interface Motor {
  /** its place in the order of a test, from 1: A, B, C... */
  order: number
  letter: string
  number: number
  turns: 'CW' | 'CCW' | undefined
  /** SERVOn_FUNCTION of its output */
  function: number
  /** the output it is on, 0 for none */
  servo: number
}


/** a vehicle has 16, or these where SERVO_32_ENABLE is on */
export const MAX_SERVOS = 32
export const functionOf = (params: Params, servo: number): number => Math.round(params.get(`SERVO${servo}_FUNCTION`)?.value ?? 0)
/** the number of the motor a function is of, or 0: 33 is Motor1 to 40 Motor8, 82 Motor9 to 85 Motor12, 160 Motor13 to 179 Motor32 */
export const motorOf = (f: number): number => (f >= 33 && f <= 40 ? f - 32 : f >= 82 && f <= 85 ? f - 73 : f >= 160 && f <= 179 ? f - 147 : 0)
export const motorFunction = (n: number): number => (n <= 8 ? n + 32 : n <= 12 ? n + 73 : n + 147)

const value = (params: Params, name: string): number | undefined => {
  const v = params.get(name)?.value
  return v === undefined ? undefined : Math.round(v)
}
/** The frame's class and type, a quadplane's under names of its own. */
export function frameOf(params: Params): { frameClass: number; frameType: number; classParam: string; typeParam: string } | undefined {
  for (const [classParam, typeParam] of [['FRAME_CLASS', 'FRAME_TYPE'], ['Q_FRAME_CLASS', 'Q_FRAME_TYPE']] as const) {
    const frameClass = value(params, classParam), frameType = value(params, typeParam)
    if (frameClass !== undefined && frameType !== undefined) return { frameClass, frameType, classParam, typeParam }
  }
  return undefined
}

/** How many motors there are where the list has no such frame. TP get_motormax. */
function countOf(params: Params, type: number): number {
  if (type === MAV_TYPE.GROUND_ROVER || type === MAV_TYPE.SURFACE_BOAT) return 4
  if (!['FRAME', 'Q_FRAME_TYPE', 'FRAME_TYPE'].some((n) => params.has(n))) return 0
  const q = value(params, 'Q_FRAME_CLASS')
  // 8 for a class it has no number for, such as a quadplane's deca
  if (q !== undefined) return ({ 0: 4, 1: 4, 2: 6, 5: 6, 3: 8, 4: 8, 6: 0, 7: 4 } as Record<number, number>)[q] ?? 8
  return ({ [MAV_TYPE.TRICOPTER]: 4, [MAV_TYPE.QUADROTOR]: 4, [MAV_TYPE.HEXAROTOR]: 6, [MAV_TYPE.OCTOROTOR]: 8, [MAV_TYPE.HELICOPTER]: 0, [MAV_TYPE.DODECAROTOR]: 12 } as Record<number, number>)[type] ?? 8
}

/** The motors, by their place in a test. `type`: MAV_TYPE. */
export function motorsOf(params: Params, type: number, layouts: MotorLayouts): Motor[] {
  const frame = frameOf(params)
  const rover = type === MAV_TYPE.GROUND_ROVER || type === MAV_TYPE.SURFACE_BOAT
  const layout = rover || !frame ? undefined : layouts.layouts.find((l) => l.Class === frame.frameClass && l.Type === frame.frameType)
  const servoOf = new Map<number, number>()
  for (let servo = 1; servo <= MAX_SERVOS; servo++) {
    const n = motorOf(functionOf(params, servo))
    if (n > 0) servoOf.set(n, servo)
  }
  const count = layout ? layout.motors.length : countOf(params, type)
  return Array.from({ length: count }, (_, i) => {
    const order = i + 1
    const m = layout?.motors.find((a) => a.TestOrder === order)
    const number = m?.Number ?? order
    return {
      order, number, letter: String.fromCharCode(64 + order), turns: m?.Rotation === 'CW' || m?.Rotation === 'CCW' ? m.Rotation : undefined,
      function: motorFunction(number), servo: servoOf.get(number) ?? 0,
    }
  })
}

/**
 * What to write to move a motor to an output (0 for none). Another motor on it gets this one's; anything else that was
 * there goes, which the person is asked about first.
 */
export function assignMotor(params: Params, motor: Motor, servo: number): Write[] {
  const now = Array.from({ length: MAX_SERVOS }, (_, i) => i + 1).find((s) => functionOf(params, s) === motor.function) ?? 0
  const write = (s: number, f: number): Write => ({ name: `SERVO${s}_FUNCTION`, value: f })
  if (servo <= 0) return now > 0 ? [write(now, 0)] : []
  const there = functionOf(params, servo)
  return [...(now > 0 && now !== servo ? [write(now, motorOf(there) > 0 ? there : 0)] : []), write(servo, motor.function)]
}
/** The motor that turned when another was spun gets its output, and that one its own. */
export function swapMotors(spun: Motor, turned: Motor): Write[] {
  if (spun === turned || spun.servo === 0) return []
  const write = (s: number, f: number): Write => ({ name: `SERVO${s}_FUNCTION`, value: f })
  return [...(turned.servo > 0 && turned.servo !== spun.servo ? [write(turned.servo, spun.function)] : []), write(spun.servo, turned.function)]
}

/**
 * Which motors a test is spinning. The autopilot runs a test by itself and doesn't say how it goes, so this goes by what it
 * was told, and when. One motor spins for the test's time; started while others do, it takes them with it, as they go on
 * until its time is up. A test in order spins one motor after another, each for the time, with half of that between them.
 */
export class MotorTestRun {
  #together: number[] = []
  #start = 0
  #seconds = 0
  #inOrder = 0
  /** `now` in ms */
  start(motor: number, seconds: number, now: number): void {
    this.#together = [...this.spinning(now).filter((m) => m !== motor), motor]
    this.#start = now
    this.#seconds = seconds
    this.#inOrder = 0
  }
  startInOrder(motors: number, seconds: number, now: number): void {
    this.#together = []
    this.#start = now
    this.#seconds = seconds
    this.#inOrder = motors
  }
  stop(): void {
    this.#together = []
    this.#inOrder = 0
  }
  /** seconds until it ends, if only between two of its motors; 0 when none goes on */
  left(now: number): number {
    const all = this.#inOrder > 0 ? (this.#inOrder * 1.5 - 0.5) * this.#seconds : this.#together.length > 0 ? this.#seconds : 0
    return Math.max(0, all - (now - this.#start) / 1000)
  }
  isRunning(now: number): boolean {
    return this.left(now) > 0
  }
  isInOrder(now: number): boolean {
    return this.#inOrder > 0 && this.isRunning(now)
  }
  /** by their place in the order, from 1 */
  spinning(now: number): number[] {
    if (!this.isRunning(now)) return []
    if (this.#inOrder === 0) return [...this.#together]
    const turn = (now - this.#start) / 1000 / (1.5 * this.#seconds)
    return turn - Math.floor(turn) < 1 / 1.5 ? [Math.floor(turn) + 1] : []
  }
}
