/** SETUP's Bluetooth Setup and ESP8266 Setup. TP ConfigHWBT.cs, ConfigHWESP8266.cs. */
import { z } from 'zod'
import type { EspSettings, EspState } from '../modules/esp8266.ts'
import { bluetoothBauds } from '../modules/bluetooth.ts'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

export const modulesMethods = {
  /** Looks for an HC-05 or HC-06 at each speed, and gives it these. False: none answered. */
  'bluetooth.program': method(z.object({ path: z.string(), name: z.string().regex(/^[ -~]{1,20}$/), baud: z.number().refine((b) => b in bluetoothBauds), pin: z.string().regex(/^\d{4}$/) })).returns<boolean, Progress>(),
  /** Asks the vehicle's Wi-Fi bridge for its settings; null when none answers. */
  'esp8266.read': method(z.object({ vehicle: z.string() })).returns<EspState | null>(),
  /** Writes them, keeps them, and restarts the module. */
  'esp8266.write': method(z.object({ vehicle: z.string(), settings: z.custom<EspSettings>((v) => typeof v === 'object' && v !== null) })).returns<void, Progress>(),
  'esp8266.reset': method(z.object({ vehicle: z.string() })).returns<void>(),
} as const
