/** Cameras and gimbals that speak MAVLink's protocols, of the vehicle that is selected. */
import { z } from 'zod'
import type { CameraInfo } from '../camera/camera.ts'
import type { GimbalInfo } from '../camera/gimbal.ts'
import type { CameraSettingsView } from '../camera/session.ts'
import type { LatLngAlt } from '../state/geo.ts'
import { method } from '../rpc/index.ts'
import type { CommandResult } from './link.ts'

const key = z.string()
/** right and down from the middle, -1 to 1 */
const part = z.number().min(-1).max(1)
const fov = z.object({ hfov: z.number(), vfov: z.number(), useReported: z.boolean() })
const point = { x: part, y: part, fov }

export interface CameraView {
  /** of every vehicle, as a stream may be another one's */
  cameras: CameraInfo[]
  /** the selected vehicle's: the one that commands without a `camera` go to */
  active: string | null
  gimbal: GimbalInfo | null
  /** nothing may be sent on this link */
  readOnly: boolean
}
export const cameraActions = ['takePicture', 'startRecording', 'stopRecording', 'retract', 'neutral', 'pointDown', 'pointHome'] as const
export type CameraAction = (typeof cameraActions)[number]

export const cameraMethods = {
  'camera.view': method(z.object({})).returns<CameraView>(),
  'camera.act': method(z.object({ action: z.enum(cameraActions), camera: key.optional() })).returns<CommandResult>(),
  /** -1 to 1 for as long as it isn't 0 */
  'camera.zoom': method(z.object({ rate: part, camera: key.optional() })).returns<CommandResult>(),
  /** degrees a second, until the next one */
  'camera.rates': method(z.object({ pitch: z.number(), yaw: z.number(), lock: z.boolean() })).returns<CommandResult>(),
  /** turns the gimbal until that point is in the middle */
  'camera.lookAt': method(z.object({ ...point, lock: z.boolean(), camera: key.optional() })).returns<CommandResult>(),
  /** keeps the gimbal on the ground that is there */
  'camera.roiAt': method(z.object({ ...point, camera: key.optional() })).returns<CommandResult>(),
  'camera.track': method(z.object({ x1: part, y1: part, x2: part.optional(), y2: part.optional(), camera: key.optional() })).returns<CommandResult>(),
  /** where on the ground that is; null when the camera hasn't told enough */
  'camera.imagePoint': method(z.object({ ...point, camera: key.optional() })).returns<LatLngAlt | null>(),
  /** TP's Ctrl+Z: asks component 100 for all it has and has it start its stream. Null without one. */
  'camera.wake': method(z.object({})).returns<CommandResult | null>(),
  /** Asks the camera anew what it is (5 s), and says where the definition of its own settings lies; null when it has none. */
  'camera.about': method(z.object({ camera: key })).returns<{ uri: string; version: number; model: string } | null>(),
  /** Downloads a definition from the camera itself (mftp://). */
  'camera.definition': method(z.object({ camera: key, uri: z.string() })).returns<Uint8Array, { done: number; total: number }>(),
  /** The camera's own settings, as they change, until canceled. Reads them all first. */
  'camera.settings': method(z.object({ camera: key, definition: z.instanceof(Uint8Array) })).returns<void, CameraSettingsView>(),
  'camera.setting': method(z.object({ camera: key, name: z.string(), value: z.string() })).returns<void>(),
} as const

export interface CameraEvents { camera: CameraView }
