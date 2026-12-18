/** What the 3D map has to know of each vehicle beside its state. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Expect } from '../map3d/attitude.ts'
import type { ModelName } from '../map3d/model.ts'

export interface SceneVehicle {
  key: string
  /** its messages say where it is now */
  known: boolean
  model: ModelName
  /** For a tailsitter: the frame its state says its attitude is in, and how far that of hovering is turned from the airframe's */
  tailsitter?: { expect: Expect; hoverAngle: number } | undefined
}
export interface Map3DEvents {
  /** every vehicle, whenever something of this has changed */
  map3d: SceneVehicle[]
}
export const map3dMethods = {
  'map3d.vehicles': method(z.object({})).returns<SceneVehicle[]>(),
} as const
