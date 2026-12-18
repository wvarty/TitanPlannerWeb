import { createElement, lazy, type ComponentType } from 'react'
import { navigate } from '../../shell/navigation.ts'
import type { AppWindow, ToolGroup } from '../registry.ts'

/** A plain component around it, as a pop-out wraps its view in lazy() again, which React does not take. */
const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
const none = () => null
type Runs = { [K in keyof typeof import('./run.ts')]: (typeof import('./run.ts'))[K] extends () => Promise<void> ? K : never }[keyof typeof import('./run.ts')]
/** A tool with no window: what it runs is in run.ts. */
const act = (id: string, title: string, group: ToolGroup, text: string, press: string, name: Runs, more: Partial<AppWindow> & { danger?: boolean } = {}): AppWindow => {
  const { danger, ...rest } = more
  return { id, title, View: none, tool: { group, text, press, ...(danger ? { danger } : {}) }, run: async () => (await import('./run.ts'))[name](), ...rest }
}
const vehicle = { needsVehicle: true }

/** TP temp.Layout.cs: the tools that need little more than a question, with its names and descriptions. */
export const windows: AppWindow[] = [
  act('reboot-vehicle', 'Reboot Vehicle', 'Vehicle', 'Restart the autopilot', 'Reboot', 'rebootVehicle', vehicle),
  act('safety-switch', 'Toggle Safety Switch', 'Vehicle', 'Press the safety switch remotely', 'Toggle', 'toggleSafetySwitch', { ...vehicle, danger: true }),
  act('set-qnh', 'Set QNH', 'Vehicle', "Set the barometer's ground pressure", 'Set', 'setQnh', { ...vehicle, keywords: 'GND_ABS_PRESS BARO1_GND_PRESS altimeter' }),
  { id: 'baro-height', title: 'Adjust Baro Height', width: 420, ...vehicle, View: later(() => import('./BaroHeight.tsx')), tool: { group: 'Vehicle', text: 'Shift the height the barometer gives' } },
  { id: 'message-intervals', title: 'Message Intervals', width: 480, ...vehicle, keywords: 'SET_MESSAGE_INTERVAL rate hz stream', View: later(() => import('./MessageIntervals.tsx')), tool: { group: 'Vehicle', text: 'Set how often a MAVLink message is sent' } },
  act('restore-parameters', 'Restore Parameters', 'Vehicle', 'Write a parameter file, enabling features first', 'Pick a file', 'restoreParameters', vehicle),
  act('force-accel', 'Force Accel Calibration', 'Vehicle', 'Count as calibrated after a restore', 'Mark', 'forceAccel', vehicle),
  act('force-compass', 'Force Compass Calibration', 'Vehicle', 'Count as calibrated after a restore', 'Mark', 'forceCompass', vehicle),
  { id: 'proximity', title: 'Proximity', width: 470, popOut: { width: 480, height: 560 }, ...vehicle, keywords: 'DISTANCE_SENSOR OBSTACLE_DISTANCE lidar avoid radar', View: later(() => import('./Proximity.tsx')), tool: { group: 'Vehicle', text: 'Show what the proximity sensors see' } },
  { id: 'optical-flow-image', title: 'Optical Flow Image', View: none, keywords: 'px4flow focus', run: () => navigate('setup', 'px4flow'), tool: { group: 'Vehicle', text: "Show a PX4Flow sensor's camera image" } },
  { id: 'gps-passthrough', title: 'GPS Serial Passthrough', desktopOnly: true, width: 440, keywords: 'u-center ublox tcp 500 serial', View: later(() => import('./GpsPassthrough.tsx')), tool: { group: 'Outputs & Links', text: 'Pass a TCP port on to the GPS port' } },
  act('clear-custom-imagery', 'Clear Custom Imagery', 'Maps & Terrain', 'Delete custom imagery from the cache', 'Delete', 'clearCustomImagery', { danger: true }),
  act('age-map-data', 'Age Map Data', 'Maps & Terrain', 'Delete tiles older than 30 days', 'Delete', 'ageMapData', { danger: true }),
  act('shapefile-to-polygon', 'Shapefile to Polygon', 'Maps & Terrain', 'Convert a .shp file to a polygon file', 'Pick a file', 'shapefileToPolygon', { keywords: 'shp poly' }),
  { id: 'mission-commands', title: 'Mission Command List', width: 940, keywords: 'extra commands MAV_CMD plan', View: later(() => import('./MissionCommands.tsx')), tool: { group: 'Planner', text: "Choose the PLAN screen's commands" } },
  act('parameter-descriptions', 'Parameter Descriptions', 'Planner', 'Get the latest of them', 'Download', 'parameterDescriptions'),
  act('decode-hex-packet', 'Decode Hex Packet', 'Developer', 'Decode a packet from a hex string', 'Decode', 'decodeHexPacket'),
  act('decode-packet-bytes', 'Decode Packet Bytes', 'Developer', 'Decode a packet from a list of bytes', 'Decode', 'decodePacketBytes'),
  act('fetch-threads', 'Fetch threads.txt', 'Developer', 'Download @SYS/threads.txt by MAVFTP', 'Download', 'fetchThreads', vehicle),
  act('struct-speed-test', 'Struct Speed Test', 'Developer', 'Time the MAVLink struct conversions', 'Run', 'structSpeedTest'),
  act('gimbal-point-test', 'Gimbal Point Test', 'Developer', 'Run the gimbal pointing calculation', 'Run', 'gimbalPointTest', vehicle),
  act('arm-and-takeoff', 'Arm and Takeoff', 'Developer', 'Copter: arm, Guided, take off to 10 m', 'Take off', 'armAndTakeoff', { ...vehicle, danger: true }),
  act('lock-up-autopilot', 'Lock Up Autopilot', 'Developer', 'Hang the autopilot (crashes in flight)', 'Hang', 'lockUpAutopilot', { ...vehicle, danger: true }),
]
