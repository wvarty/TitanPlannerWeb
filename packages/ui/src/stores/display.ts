/** Which parts of the interface are shown: Basic, Advanced, or a layout of one's own. TP ExtLibs/Utilities/DisplayView.cs, under its key `displayview`. */
import { useMemo } from 'react'
import { inBrowser } from './browser.ts'
import { readSetting, useSetting, writeSetting } from './settings.ts'

/** Every flag of TP's, in its order, with what a layout that does not name it has (DisplayView's own defaults). */
const defaults = {
  displayRTKInject: true, displayGPSOrder: true, displayHWIDs: true, displayADSB: true,
  displaySimulation: false, displayTerminal: true, displayDonate: true, displayHelp: true, displayAnenometer: true,
  displayQuickTab: true, displayPreFlightTab: true, displayAdvActionsTab: false, displaySimpleActionsTab: true, displayGaugesTab: false, displayStatusTab: false, displayScriptsTab: false,
  displayTelemetryTab: true, displayDataflashTab: true, displayMessagesTab: true, displayTransponderTab: true, displayPayloadTab: true, displayParamsTab: true, displayVideoTab: true,
  displayTuningTab: true, displayInspectorTab: true, displaySwarmTab: true,
  displayRallyPointsMenu: true, displayGeoFenceMenu: true, displaySplineCircleAutoWp: true, displayTextAutoWp: true, displayCircleSurveyAutoWp: true, displayPoiMenu: true,
  displayTrackerHomeMenu: true, displayCheckHeightBox: true, displayPluginAutoWp: true,
  displayInstallFirmware: true, displayWizard: true, displayFrameType: true, displayAccelCalibration: true, displayCompassConfiguration: true, displayRadioCalibration: true, displayEscCalibration: true,
  displayFlightModes: true, displayFailSafe: true, displaySikRadio: true, displayBattMonitor: true, displayCAN: true, displayCompassMotorCalib: true, displayRangeFinder: true, displayAirSpeed: true,
  displayPx4Flow: true, displayOpticalFlow: true, displayOsd: true, displayCameraGimbal: true, displayMotorTest: true, displayBluetooth: true, displayParachute: true, displayEsp: true,
  displayAntennaTracker: true, displaySerialPorts: true, displayGeoFence: true, displayBasicTuning: true, displayExtendedTuning: true, displayStandardParams: false, displayAdvancedParams: false,
  displayMavFTP: true, displayFullParamList: true, displayFullParamTree: true, displayParamCommitButton: false, displayBaudCMB: true, displaySerialPortCMB: true,
  standardFlightModesOnly: false, autoHideMenuForce: false, displayInitialParams: true, isAdvancedMode: false, displayREPL: true, displayServoOutput: true, displayJoystick: true, displayOSD: true,
  displayUserParam: true, displayPlannerSettings: true, displayFFTSetup: true, displayPreFlightTabEdit: true, displayPlannerLayout: true, lockQuickView: false,
}
export type DisplayFlag = keyof typeof defaults
export type LayoutName = 'Basic' | 'Advanced' | 'Custom'
export type Display = Readonly<Record<DisplayFlag, boolean>>
export interface Layout { name: LayoutName; display: Display }

export const displayFlags = Object.keys(defaults) as DisplayFlag[]
export const layoutNames: readonly LayoutName[] = ['Basic', 'Advanced', 'Custom']
// the Gauges tab is off in all of TP's layouts, so nothing there can open it; here "+" offers it, as spec/docs/06-screens.md has it
const basic: Display = { ...defaults, displaySimulation: true, displayTerminal: false, displayGaugesTab: true }
const advanced: Display = { ...basic, displayAdvActionsTab: true, displaySimpleActionsTab: false, displayStatusTab: true, displayScriptsTab: true, displayTerminal: true, isAdvancedMode: true }
export const presets = { Basic: basic, Advanced: advanced }
/** The two pages of chosen parameters are gone in TP, whatever a layout says; their place is the full list. MainV2.cs. */
const always = { displayStandardParams: false, displayAdvancedParams: false, displayFullParamList: true }

const isTrue = (v: unknown) => v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'true')
function named(v: unknown): LayoutName | undefined {
  const name = typeof v === 'number' ? layoutNames[v] : /^\d+$/.test(String(v)) ? layoutNames[Number(v)] : layoutNames.find((n) => n === v)
  return name
}
/** A layout as TP keeps it: JSON, or the XML of its older ones. Undefined when it is neither. */
export function parseLayout(text: string): Layout | undefined {
  let has: Record<string, unknown>
  if (text.trimStart().startsWith('{')) {
    try {
      has = JSON.parse(text) as Record<string, unknown>
    } catch {
      return undefined
    }
  } else {
    if (!/<DisplayView[\s>]/.test(text)) return undefined
    has = Object.fromEntries([...text.matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map(([, k, v]) => [k!, v!]))
  }
  const name = named(has['displayName']) ?? 'Basic'
  const display = Object.fromEntries(displayFlags.map((f) => [f, f in has ? isTrue(has[f]) : defaults[f]])) as Record<DisplayFlag, boolean>
  return { name, display: { ...display, ...always, ...(name !== 'Custom' && { displayGaugesTab: true }) } }
}
export const formatLayout = ({ name, display }: Layout): string => JSON.stringify({ displayName: layoutNames.indexOf(name), ...display })

/** Without a layout kept, TP starts in Advanced. One that can't be read is Advanced too. */
const layoutOf = (text: string): Layout => (text && parseLayout(text)) || { name: 'Advanced', display: advanced }

/** What a browser can't do is not shown whatever the layout says, and the layout keeps what it says. SITL and Python start programs. */
const possible = (d: Display): Display => (inBrowser ? { ...d, displaySimulation: false, displayScriptsTab: false } : d)
export const readDisplay = (): Display => possible(layoutOf(readSetting('displayview', '')).display)
export const writeLayout = (layout: Layout): void => writeSetting('displayview', formatLayout(layout))
export function useLayout(): Layout {
  const [text] = useSetting('displayview', '')
  return useMemo(() => layoutOf(text), [text])
}
/** Every flag: `useDisplay().displayJoystick`. */
export function useDisplay(): Display {
  const { display } = useLayout()
  return useMemo(() => possible(display), [display])
}
