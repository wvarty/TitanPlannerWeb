/** The features every link host has. One line each: `name: factory`. */
import type { AnyMethods } from '../rpc/index.ts'
import type { FeatureFactory } from './feature.ts'
import { params } from './params.ts'
import { vehicleLogs } from './logs.ts'
import { planFeature } from './plan.ts'
import { speech } from './speech.ts'
import { camera } from './camera.ts'
import { calibration } from './calibration.ts'
import { osd } from './osd.ts'
import { joystick } from './joystick.ts'
import { compassmot } from './compassmot.ts'
import { px4flow } from './px4flow.ts'
import { cubeid } from './cubeid.ts'
import { flights } from './flights.ts'
import { transponder } from './transponder.ts'
import { warnings } from './warnings.ts'
import { linkTools } from './link-tools.ts'
import { plugins } from './plugins.ts'
import { map3d } from './map3d.ts'
import { swarm } from './swarm.ts'
import { homeOnArm } from './home-on-arm.ts'
import { ais } from './ais.ts'

// any: each factory's own method map, which the spread in linkMethods types for callers
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const features: Record<string, FeatureFactory<any>> = {
  params,
  vehicleLogs,
  plan: planFeature,
  speech,
  calibration,
  camera,
  osd,
  joystick,
  compassmot,
  px4flow,
  cubeid,
  flights,
  transponder,
  warnings,
  linkTools,
  map3d,
  plugins,
  swarm,
  homeOnArm,
  ais,
}
export type { AnyMethods }
