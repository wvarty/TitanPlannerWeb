/**
 * Turning a motor the other way from the autopilot. An output's bit in SERVO_BLH_RVMASK has the autopilot send that output's
 * ESC DShot's reverse command (21) every second while it is disarmed, from when it starts, so a change takes a reboot. It takes
 * the output on DShot (a vehicle's motors by their PWM type, any output by SERVO_BLH_MASK with SERVO_BLH_OTYPE) and the
 * autopilot's DShot commands on (SERVO_DSHOT_ESC). The ESC doesn't save it: one that was told to keeps turning the other way
 * until it is powered off. TP Utilities/MotorReversal.cs.
 */
import type { ParamValues as Params, Write } from './types.ts'

export const REVERSE_MASK = 'SERVO_BLH_RVMASK', DSHOT_COMMANDS = 'SERVO_DSHOT_ESC'
/** SERVO_DSHOT_ESC's BLHeli32/Kiss/AM32: the commands, in the DShot timing that None has. */
export const COMMANDS_ON = 1

const value = (params: Params, name: string): number | undefined => params.get(name)?.value
/** Whether an output, from 1, has its bit in a mask, which the vehicle's int32 makes negative with bit 32. */
const has = (mask: number | undefined, servo: number): boolean => mask !== undefined && servo >= 1 && servo <= 32 && ((Math.round(mask) >>> (servo - 1)) & 1) === 1
/** DShot150, 300, 600 and 1200, from the first. */
const isDShot = (type: number | undefined, first: number): boolean => type !== undefined && type >= first && type <= first + 3

/** Whether the vehicle's firmware can reverse its ESCs. */
export const canReverse = (params: Params): boolean => params.has(REVERSE_MASK)
export const isReversed = (params: Params, servo: number): boolean => has(value(params, REVERSE_MASK), servo)
/** A mask with an output's bit set or cleared, as the vehicle takes it. */
export const withReversed = (mask: number, servo: number, reversed: boolean): number => {
  const bit = 1 << (servo - 1), bits = Math.round(mask) | 0
  return reversed ? bits | bit : bits & ~bit
}
export const commandsAreOn = (params: Params): boolean => (value(params, DSHOT_COMMANDS) ?? 0) !== 0
/**
 * Whether an output, from 1, sends DShot. `motor`: it is one of a copter's, a quadplane's in hover or a rover's, which go by
 * their PWM type; a rover's types are numbered apart.
 */
export const onDShot = (params: Params, servo: number, motor: boolean, rover: boolean): boolean =>
  (motor && servo > 0 && isDShot(value(params, 'MOT_PWM_TYPE') ?? value(params, 'Q_M_PWM_TYPE'), rover ? 5 : 4))
  || (has(value(params, 'SERVO_BLH_MASK'), servo) && isDShot(value(params, 'SERVO_BLH_OTYPE'), 4))
/** What to write, in order: the commands first where they are off, as none is sent without them. */
export const reversal = (params: Params, servo: number, reversed: boolean): Write[] => [
  ...(reversed && !commandsAreOn(params) ? [{ name: DSHOT_COMMANDS, value: COMMANDS_ON }] : []),
  { name: REVERSE_MASK, value: withReversed(value(params, REVERSE_MASK) ?? 0, servo, reversed) },
]
