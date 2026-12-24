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
  /**
   * Off until someone turns it on. TP runs what is in its plugins folder (PluginLoader.cs 112, 224), and no longer ships upstream's
   * example plugins (MissionPlanner.csproj, Program.CleanupFiles: `164bd9793`): the ports of those are here to be turned on, as is
   * the one whose Init says false. What TP ships, or has made its own, runs: the generator's panel, the Shortcuts, and HUD Items,
   * which is in TP's HUD menu itself now (FlightData.cs AddHudItemsMenu).
   */
  optIn: boolean
}
const of = (id: string, m: { manifest: Omit<Manifest, 'main'>; plugin: Plugin }, optIn = false): Bundled => ({ id, manifest: { ...m.manifest, main: 'index.js' }, plugin: m.plugin, optIn })
export const bundled: readonly Bundled[] = [
  of('watch-button', watchButton, true), of('generator', generator), of('hud-items', hudItems), of('latency', latency, true), of('leds', leds, true),
  of('mass', mass, true), of('positions', positions, true), of('shortcuts', shortcuts), of('fix-mission', fixMission, true),
]
