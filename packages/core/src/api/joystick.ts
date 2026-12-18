/** Flying with a joystick. The main window reads it; the link host works out the channels, sends them and does what the buttons say. */
import { z } from 'zod'
import { axes, buttonFunctions } from '../joystick/config.ts'
import { MAX_RATE, MIN_RATE } from '../joystick/engine.ts'
import { method } from '../rpc/index.ts'
import type { VehicleKey } from './link.ts'

const num = z.number()
const axis = z.enum(axes)
export const joystickSetup = z.object({
  config: z.object({
    channels: z.array(z.object({ axis, reverse: z.boolean(), expo: num })),
    buttons: z.array(z.object({ buttonno: num.int(), function: z.enum(buttonFunctions), mode: z.string(), p1: num, p2: num, p3: num, p4: num, state: z.boolean() })),
  }),
  options: z.object({ elevons: z.boolean(), manual: z.boolean() }),
  rate: num.min(MIN_RATE).max(MAX_RATE),
})
export type JoystickSetup = z.infer<typeof joystickSetup>
/** 'silent': no reading came for a second */
export interface JoystickEnd { ended: 'stopped' | 'silent' }

export const joystickMethods = {
  /**
   * Flies the selected vehicle with the joystick for as long as the call is open. Cancelled, or with its window gone, the
   * channels go back to the transmitter before it answers.
   */
  'joystick.run': method(joystickSetup).returns<JoystickEnd>(),
  /** Other settings for the one that is running. */
  'joystick.change': method(joystickSetup).returns<void>(),
  /** One reading; answers with the channels it makes, null for one left to the transmitter. `sent`: to a vehicle. */
  'joystick.reading': method(z.object({ axes: z.partialRecord(axis, num.min(0).max(65535)), hat: num, buttons: z.array(z.boolean()).max(128) }))
    .returns<{ channels: (number | null)[]; sent: boolean } | null>(),
} as const

export interface JoystickEvents {
  /** what came of a button's function, with the vehicle's answer */
  joystickButton: { vehicle: VehicleKey; action: string; ok: boolean; text: string }
}
