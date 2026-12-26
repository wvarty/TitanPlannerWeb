/** The link host's features that need Node: what the app sends on to others, and what it takes in beside MAVLink. */
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { dronecan } from './dronecan.ts'
import { rtk } from './rtk.ts'
import { modules, sik, terminal } from './sik.ts'
import { scripts } from './scripts.ts'
import { ftpFiles } from './ftp.ts'
import { aircraft, traffic } from './traffic.ts'
import { places } from './places.ts'
import { mirror } from './mirror.ts'
import { streams } from './streams.ts'
import { webWith } from './web.ts'
import { signing } from './signing.ts'
import { tracker } from './tracker.ts'
import { dowding } from './dowding.ts'
import { remoteid } from './remoteid.ts'
import { passthrough } from './passthrough.ts'

// any: each factory's own method map, which the spread in linkMethods types for callers
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const nodeFeatures: Record<string, FeatureFactory<any>> = {
  rtk,
  scripts,
  dronecan,
  sik,
  terminal,
  modules,
  ftpFiles,
  traffic,
  places,
  mirror,
  streams,
  web: webWith({ adsb: aircraft }),
  signing,
  tracker,
  dowding,
  remoteid,
  passthrough,
}
