import type { ComponentType } from 'react'
import { lazy } from '../components/lazy.ts'
import { EmptyState } from '../components/index.ts'
import type { Display, DisplayFlag } from '../stores/display.ts'

export interface FlyTab {
  /** TP's name, which the kept arrangement uses */
  id: string
  label: string
  View: ComponentType
}
const modules = import.meta.glob<{ default: ComponentType }>('./*/index.tsx')
const view = (folder: string): ComponentType => {
  const load = modules[`./${folder}/index.tsx`]
  return load ? lazy(load) : function Missing() { return <EmptyState icon="clock" title="Not built yet">This tab is still to be ported.</EmptyState> }
}
/** In the screen's order. TP FlightData.cs HudTabDefaults and the rest. */
export const flyTabs: readonly FlyTab[] = ([
  ['tabQuick', 'Dashboard', 'dashboard'], ['tabActions', 'Actions', 'actions'], ['tabVideo', 'Video', 'video'], ['tabTuning', 'Tuning', 'tuning'],
  ['tabStatus', 'Status', 'status'], ['tabInspector', 'Inspector', 'inspector'], ['tabPagePreFlight', 'PreFlight', 'preflight'],
  ['tabScripts', 'Scripts', 'scripts'], ['tabTLogs', 'Logs', 'tlogs'], ['tabPagemessages', 'Messages', 'messages'], ['tabParams', 'Params', 'params'],
  ['tabGauges', 'Gauges', 'gauges'], ['tabTransponder', 'Transponder', 'transponder'], ['tabSwarm', 'Swarm', 'swarm'],
  ['tabLiveData', 'Live Data', 'livedata'], ['tab3DMap', '3D Map', 'map3d'],
] as const).map(([id, label, folder]) => ({ id, label, View: view(folder) }))
/** Which layout flags show each tab; one without any always does. TP FlightData.cs updateDisplayTabControlActions. */
const flags: Partial<Record<string, readonly DisplayFlag[]>> = {
  tabQuick: ['displayQuickTab'], tabPagePreFlight: ['displayPreFlightTab'], tabStatus: ['displayStatusTab'], tabScripts: ['displayScriptsTab'], tabTLogs: ['displayTelemetryTab'],
  tabPagemessages: ['displayMessagesTab'], tabTransponder: ['displayTransponderTab'], tabParams: ['displayParamsTab'], tabVideo: ['displayVideoTab'], tabTuning: ['displayTuningTab'],
  tabInspector: ['displayInspectorTab'], tabSwarm: ['displaySwarmTab'], tabGauges: ['displayGaugesTab'],
  // TP has two such tabs, of which a layout shows one; here the one tab has what the layout shows
  tabActions: ['displayAdvActionsTab', 'displaySimpleActionsTab'],
}
/** TP FlightData.cs Displayed */
export const isDisplayed = (id: string, display: Display): boolean => flags[id]?.some((f) => display[f]) ?? true
export const hudDefaults = ['tabQuick', 'tabActions', 'tabVideo', 'tabTuning', 'tabStatus', 'tabInspector', 'tabPagePreFlight', 'tabScripts', 'tabTLogs']
export const mapDefaults = ['tab3DMap', 'tabPagemessages', 'tabParams', 'tabLiveData']
export const removedDefaults = ['tabGauges', 'tabTransponder', 'tabSwarm']
/** none: the map has the whole of its side until a tab under it is opened (the maintainer's layout) */
export const mapOpenDefault = ''
