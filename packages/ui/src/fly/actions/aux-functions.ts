import type { Option } from '../../components/index.ts'

// What a switch can do, for each vehicle type: the choices of RC6_OPTION in packages/core/data/ParameterMetaDataBackup.xml,
// which is what TP falls back to as well. The interface has no way yet to ask for the newer list of the vehicle's version.
const names: Record<string, string> = {
  ArduCopter2:
    '0:Do Nothing|2:Flip|3:Simple Mode|4:RTL|5:Save Trim|7:Save WP|9:Camera Trigger|10:RangeFinder|11:Fence|13:Super Simple Mode|14:Acro Trainer|15:Sprayer|' +
    '16:Auto|17:AutoTune|18:Land|19:Gripper|21:Parachute Enable|22:Parachute Release|23:Parachute 3pos|24:Auto Mission Reset|25:AttCon Feed Forward|' +
    '26:AttCon Accel Limits|27:Retract Mount|28:Relay On/Off|29:Landing Gear|30:Lost Copter Sound|31:Motor Emergency Stop|32:Motor Interlock|33:Brake|' +
    '34:Relay2 On/Off|35:Relay3 On/Off|36:Relay4 On/Off|37:Throw|38:ADSB Avoidance En|39:PrecLoiter|40:Proximity Avoidance|41:ArmDisarm (4.1 and lower)|' +
    '42:SmartRTL|43:InvertedFlight|46:RC Override Enable|47:User Function 1|48:User Function 2|49:User Function 3|52:Acro|55:Guided|56:Loiter|57:Follow|' +
    '58:Clear Waypoints|60:ZigZag|61:ZigZag SaveWP|62:Compass Learn|65:GPS Disable|66:Relay5 On/Off|67:Relay6 On/Off|68:Stabilize|69:PosHold|70:AltHold|' +
    '71:FlowHold|72:Circle|73:Drift|75:SurfaceTrackingUpDown|76:Standby Mode|78:RunCam Control|79:RunCam OSD Control|80:VisOdom Align|81:Disarm|' +
    '83:ZigZag Auto|84:Air Mode|85:Generator|90:EKF Pos Source|94:VTX Power|99:AUTO RTL|100:KillIMU1|101:KillIMU2|102:Camera Mode Toggle|' +
    '105:GPS Disable Yaw|151:Turtle|152:simple heading reset|153:ArmDisarm (4.2 and higher)|154:ArmDisarm with AirMode  (4.2 and higher)|' +
    '158:Optflow Calibration|159:Force Flying|161:Turbine Start(heli)|300:Scripting1|301:Scripting2|302:Scripting3|303:Scripting4|304:Scripting5|' +
    '305:Scripting6|306:Scripting7|307:Scripting8',
  ArduPlane:
    '0:Do Nothing|4:ModeRTL|9:Camera Trigger|11:Fence|16:ModeAuto|22:Parachute Release|24:Auto Mission Reset|27:Retract Mount|28:Relay On/Off|' +
    '29:Landing Gear|30:Lost Plane Sound|31:Motor Emergency Stop|34:Relay2 On/Off|35:Relay3 On/Off|36:Relay4 On/Off|38:ADSB Avoidance En|' +
    '41:ArmDisarm (4.1 and lower)|43:InvertedFlight|46:RC Override Enable|51:ModeManual|52:ModeACRO|55:ModeGuided|56:ModeLoiter|58:Clear Waypoints|' +
    '62:Compass Learn|64:Reverse Throttle|65:GPS Disable|66:Relay5 On/Off|67:Relay6 On/Off|72:ModeCircle|77:ModeTakeoff|78:RunCam Control|' +
    '79:RunCam OSD Control|81:Disarm|82:QAssist 3pos|84:Air Mode|85:Generator|86:Non Auto Terrain Follow Disable|87:Crow Select|88:Soaring Enable|' +
    '89:Landing Flare|90:EKF Pos Source|91:Airspeed Ratio Calibration|92:FBWA|94:VTX Power|95:FBWA taildragger takeoff mode|' +
    '96:trigger re-reading of mode switch|98:ModeTraining|100:KillIMU1|101:KillIMU2|102:Camera Mode Toggle|105:GPS Disable Yaw|106:Disable Airspeed Use|' +
    '107:EnableFixedWingAutotune|108:ModeQRTL|150:CRUISE|153:ArmDisarm (4.2 and higher)|154:ArmDisarm with Quadplane AirMode (4.2 and higher)|' +
    '155:set roll pitch and yaw trim to current servo and RC|157:Force FS Action to FBWA|158:Optflow Calibration|160:Weathervane Enable|208:Flap|' +
    '209:Forward Throttle|300:Scripting1|301:Scripting2|302:Scripting3|303:Scripting4|304:Scripting5|305:Scripting6|306:Scripting7|307:Scripting8',
  ArduRover:
    '0:Do Nothing|4:RTL|5:Save Trim (4.1 and lower)|7:Save WP|9:Camera Trigger|11:Fence|16:Auto|19:Gripper|24:Auto Mission Reset|27:Retract Mount|' +
    '28:Relay On/Off|30:Lost Rover Sound|31:Motor Emergency Stop|34:Relay2 On/Off|35:Relay3 On/Off|36:Relay4 On/Off|40:Proximity Avoidance|' +
    '41:ArmDisarm (4.1 and lower)|42:SmartRTL|46:RC Override Enable|50:LearnCruise|51:Manual|52:Acro|53:Steering|54:Hold|55:Guided|56:Loiter|57:Follow|' +
    '58:Clear Waypoints|59:Simple Mode|62:Compass Learn|63:Sailboat Tack|65:GPS Disable|66:Relay5 On/Off|67:Relay6 On/Off|74:Sailboat motoring 3pos|' +
    '78:RunCam Control|79:RunCam OSD Control|80:Viso Align|81:Disarm|90:EKF Pos Source|94:VTX Power|97:Windvane home heading direction offset|100:KillIMU1|' +
    '101:KillIMU2|102:Camera Mode Toggle|105:GPS Disable Yaw|106:Disable Airspeed Use|153:ArmDisarm (4.2 and higher)|' +
    '155:set steering trim to current servo and RC|156:Torqeedo Clear Err|201:Roll|202:Pitch|207:MainSail|208:Flap|211:Walking Height|300:Scripting1|' +
    '301:Scripting2|302:Scripting3|303:Scripting4|304:Scripting5|305:Scripting6|306:Scripting7|307:Scripting8',
}

const table = (firmware: string): Option<number>[] =>
  // as TP's list has them: a sub and a tracker have the copter's
  (names[firmware] ?? names['ArduCopter2']!).split('|').map((e) => ({ value: Number.parseInt(e, 10), label: e.slice(e.indexOf(':') + 1) }))
const tables = new Map<string, Option<number>[]>()
/** TP FlightDataActions.AuxChoices: the functions of this kind of vehicle, and the chosen one even if the list does not have it. */
export function auxChoices(firmware: string, chosen: number): Option<number>[] {
  let list = tables.get(firmware)
  if (!list) tables.set(firmware, (list = table(firmware)))
  return list.some((o) => o.value === chosen) ? list : [...list, { value: chosen, label: `Function ${chosen}` }]
}
