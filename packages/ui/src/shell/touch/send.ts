import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { readField } from '../../stores/vehicles.ts'
import { armOrDisarm, setMode } from '../commands.ts'
import { askSlide, clearTouch } from './state.ts'

/** Loiter is one tap; every other mode is a slide. */
export async function chooseMode(vehicle: VehicleKey, mode: string): Promise<void> {
  clearTouch()
  if (readField<string>('mode', vehicle)?.toLowerCase() === mode.toLowerCase()) return
  if (mode.toLowerCase() === 'loiter' || (await askSlide(`Slide to ${mode}`))) await setMode(vehicle, mode, true)
}
/** What the red slide in the sheet sends: that and not the opposite, whatever the vehicle did meanwhile. */
export async function slidArm(vehicle: VehicleKey, arm: boolean): Promise<void> {
  clearTouch()
  if (readField<boolean>('armed', vehicle) !== arm) await armOrDisarm(vehicle, true)
}
