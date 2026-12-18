/** The plugins that come with the app, ported from TP's Plugins folder. docs/parity/plugins.md has every one of TP's. */
import type { Manifest, Plugin } from '../api.ts'
import * as fixMission from './fix-mission.ts'
import * as generator from './generator.ts'
import * as hudItems from './hud-items.ts'
import * as latency from './latency.ts'
import * as leds from './leds.ts'
import * as mass from './mass.ts'
import * as positions from './positions.ts'
import * as shortcuts from './shortcuts.ts'
import * as watchButton from './watch-button.ts'

export interface Bundled {
  id: string
  manifest: Manifest
  plugin: Plugin
  /** off until someone turns it on: those whose Init says false in TP. Every other one TP runs on a fresh install (PluginLoader.cs 112, 224) */
  optIn: boolean
}
const of = (id: string, m: { manifest: Omit<Manifest, 'main'>; plugin: Plugin }, optIn = false): Bundled => ({ id, manifest: { ...m.manifest, main: 'index.js' }, plugin: m.plugin, optIn })
export const bundled: readonly Bundled[] = [
  of('watch-button', watchButton), of('generator', generator), of('hud-items', hudItems), of('latency', latency, true), of('leds', leds),
  of('mass', mass), of('positions', positions), of('shortcuts', shortcuts), of('fix-mission', fixMission),
]
