import { describe, expect, it } from 'vitest'
import { FIRMWARE_VERSION_TYPE, MAV_AUTOPILOT, MAV_SEVERITY, MAV_TYPE } from '../../src/mavlink/index.ts'
import { NO_VERSION } from '../../src/state/fields.ts'
import * as FlightInfo from '../../src/state/flight-info.ts'
import { emptySample, FlightRecord, type FlightProperties, type FlightSample } from '../../src/state/flight-record.ts'
import { displayUnits, SI_UNITS, type DisplayUnits } from '../../src/util/units.ts'
import { Rig, T0 } from './vehicle.ts'

/** TP MissionPlannerTests/ArduPilot/FlightRecordTests.cs */
describe('FlightRecordTests', () => {
  // a copter at Apollo XI Field, on the ground with a full 4S battery; CurrentState's time in the air so far
  const Ground = (seconds: number, inAir = 0): FlightSample => ({
    ...emptySample(T0 + seconds * 1000, true), mode: 'Loiter', hasPosition: true, lat: 34.2, lng: -118.5, timeInAir: inAir, distance: 5 * inAir,
    voltage: 16.8, current: 1, remaining: 100, usedMah: 50, usedWh: 0.5, cells: 4, minCell: 4.2, gpsFix: 6, satellites: 22, hdop: 0.6,
    ekf: 0.05, vibration: 3, clipping: 0, linkQuality: 100,
  })
  // flying north at 5 m/s, 20 m up, drawing 20 A at 16 V, after `inAir` seconds of it
  const Flying = (seconds: number, inAir: number): FlightSample => ({
    ...Ground(seconds, inAir), altitude: 20, groundSpeed: 5, lat: 34.2 + (5 * inAir) / 111319.5, voltage: 16, current: 20,
    remaining: 100 - Math.trunc(seconds / 6), usedMah: 50 + (20000 / 3600) * seconds, usedWh: 0.5 + (320 / 3600) * seconds, minCell: 3.9,
  })
  const lost = (seconds: number) => emptySample(T0 + seconds * 1000, false)
  const copter = () => new FlightRecord('Copter', Ground(0), false)
  const Fly = (vehicle: FlightInfo.VehicleKind, seconds: number, step = 0.2): FlightRecord => {
    const record = new FlightRecord(vehicle, Ground(0), false)
    for (let t = step; t <= seconds + 1e-9; t += step) record.add(Flying(t, t))
    return record
  }
  const near = (p: FlightProperties, name: string, value: number, delta = 1e-9): void => {
    expect(p, name).toHaveProperty(name)
    expect(Math.abs((p[name] as number) - value), `${name} ${String(p[name])}`).toBeLessThanOrEqual(delta)
  }

  it('AFlightIsWhatTheCountsWentUpByAndItsExtremes', () => {
    const s = Fly('Copter', 60).summary('disarmed')
    expect(s.end_reason).toBe('disarmed')
    expect(s.armed_before_connect).toBe(false)
    near(s, 'armed_time_s', 60, 0.5)
    near(s, 'time_in_air_s', 60, 0.5)
    near(s, 'distance_m', 300, 1)
    near(s, 'max_distance_from_home_m', 300, 1)
    near(s, 'max_altitude_m', 20, 0.01)
    near(s, 'max_ground_speed_mps', 5, 0.01)
    near(s, 'avg_ground_speed_mps', 5, 0.1)
    near(s, 'battery_start_v', 16.8, 0.001)
    near(s, 'battery_end_v', 16, 0.001)
    near(s, 'battery_min_v', 16, 0.001)
    near(s, 'battery_start_pct', 100)
    near(s, 'battery_end_pct', 90)
    near(s, 'battery_used_pct', 10)
    near(s, 'battery_used_mah', 333, 1)
    near(s, 'energy_used_wh', (320 * 60) / 3600, 0.05)
    near(s, 'max_current_a', 20, 0.01)
    near(s, 'avg_current_a', 20, 0.1)
    near(s, 'max_power_w', 320, 1)
    near(s, 'wh_per_km', 5.33 / 0.3, 0.2)
    near(s, 'mah_per_km', 1111, 2)
    near(s, 'battery_cells', 4)
    near(s, 'battery_min_cell_v', 3.9, 0.001)
  })
  it('NothingSaysWhereTheVehicleIs', () => {
    const record = Fly('Copter', 10)
    for (const [key, value] of [...Object.entries(record.summary('disarmed')), ...Object.entries(record.armedProperties())]) {
      expect(key.toLowerCase()).not.toMatch(/lat|lng|lon|position|asl/)
      if (typeof value === 'number') expect(Math.abs(value - 34.2) < 0.01 || Math.abs(value + 118.5) < 0.01, key).toBe(false)
    }
  })
  it('TheTimeInTheAirIsCurrentStatesCount', () => {
    const record = copter()
    for (let t = 1; t <= 10; t++) record.add(Ground(t))
    for (let t = 11; t <= 30; t++) record.add(Flying(t, t - 10))
    for (let t = 31; t <= 40; t++) record.add(Ground(t, 20))
    const s = record.summary('disarmed')
    near(s, 'armed_time_s', 40, 0.5)
    near(s, 'time_in_air_s', 20, 0.5)
    near(s, 'distance_m', 100, 0.5)
  })
  it('CountsThatStartAgainWithANewConnectionKeepAddingUp', () => {
    const record = copter()
    for (let t = 1; t <= 10; t++) record.add(Flying(t, t))
    // reconnected: CurrentState's counts start again, and the battery's read 0 until its next report
    record.add({ ...Flying(10.5, 0), usedMah: 0, usedWh: 0 })
    for (let t = 11; t <= 20; t++) record.add(Flying(t, t - 10))
    const s = record.summary('disarmed')
    near(s, 'time_in_air_s', 20, 0.5)
    near(s, 'distance_m', 100, 0.5)
    near(s, 'battery_used_mah', (20000 / 3600) * 20, 1)
    near(s, 'energy_used_wh', (320 / 3600) * 20, 0.05)
  })
  it('ALinkLostIsCounted', () => {
    const record = copter()
    for (let t = 1; t <= 10; t++) record.add(Flying(t, t))
    for (let t = 11; t <= 30; t++) record.add(lost(t))
    for (let t = 31; t <= 40; t++) record.add(Flying(t, t - 20))
    const s = record.summary('disarmed')
    near(s, 'link_lost_count', 1)
    near(s, 'link_lost_s', 20, 1)
    near(s, 'time_in_air_s', 20, 0.5)
    near(s, 'distance_m', 100, 0.5)
    near(s, 'armed_time_s', 40, 0.5)
  })
  it('AFlightEndsWhereTheVehicleWasLastHeard', () => {
    const record = copter()
    for (let t = 1; t <= 10; t++) record.add(Flying(t, t))
    for (let t = 11; t <= 600; t++) record.add(lost(t))
    const s = record.summary('app_closed')
    expect(s.end_reason).toBe('app_closed')
    near(s, 'armed_time_s', 10, 0.5)
  })
  it('AGroundVehicleIsUnderWayRatherThanInTheAir', () => {
    const s = Fly('Rover', 30).summary('disarmed')
    near(s, 'time_moving_s', 30, 0.5)
    for (const name of ['time_in_air_s', 'max_altitude_m', 'max_climb_rate_mps', 'max_tilt_deg']) expect(s).not.toHaveProperty(name)
  })
  it('ASubReportsItsDepth', () => {
    const record = new FlightRecord('Sub', Ground(0), false)
    for (let t = 1; t <= 20; t++) record.add({ ...Ground(t, t), altitude: -t * 0.5, climbRate: -0.5 })
    const s = record.summary('disarmed')
    near(s, 'max_depth_m', 10, 0.01)
    near(s, 'time_moving_s', 20, 0.5)
    expect(s).not.toHaveProperty('max_altitude_m')
  })
  it('ModesAreListedInTheOrderFirstFlown', () => {
    const record = copter()
    ;['Loiter', 'Auto', 'Auto', 'RTL', 'Unknown', 'Loiter', 'Land'].forEach((mode, i) => record.add({ ...Flying(i + 1, i + 1), mode }))
    const s = record.summary('disarmed')
    expect(s.flight_modes).toEqual(['Loiter', 'Auto', 'RTL', 'Land'])
    expect(s.mode_changes).toBe(4)
    expect(s.end_mode).toBe('Land')
  })
  it('StatusTextsBecomeAlertsWithoutTheirNumbers', () => {
    const record = Fly('Copter', 5)
    record.addMessage(MAV_SEVERITY.CRITICAL, 'Battery 1 is low 14.10V used 2210 mAh')
    record.addMessage(MAV_SEVERITY.CRITICAL, 'Battery 1 is critical 13.20V used 2600 mAh')
    record.addMessage(MAV_SEVERITY.ERROR, 'GPS Glitch or Compass error')
    record.addMessage(MAV_SEVERITY.INFO, 'Mission complete, changing mode to RTL')
    record.addMessage(MAV_SEVERITY.INFO, 'EKF3 IMU0 is using GPS')
    const s = record.summary('disarmed')
    expect(s.alerts).toEqual(['battery_failsafe', 'gps_glitch'])
    expect(s.error_messages).toBe(3)
    expect(s.mission_complete).toBe(true)
  })
  it('TheWorstOfGpsEkfVibrationAndLink', () => {
    const record = copter()
    for (let t = 1; t <= 10; t++) {
      const sample = Flying(t, t)
      if (t === 5) Object.assign(sample, { gpsFix: 1, satellites: 4, hdop: 99.99, ekf: 0.9, vibration: 45, linkQuality: 62 })
      if (t === 6) sample.hdop = 1.8
      sample.clipping = t >= 7 ? 12 : 0
      record.add(sample)
    }
    const s = record.summary('disarmed')
    expect(s).toMatchObject({
      gps_min_satellites: 4, gps_worst_fix: 'No Fix', gps_fix_lost: true, gps_max_hdop: 1.8, max_ekf_variance: 0.9,
      max_vibration_ms2: 45, vibration_clipping: 12, min_link_quality_pct: 62,
    })
  })
  it('TheArmedPropertiesAreTheStateAsItArmed', () => {
    expect(copter().armedProperties()).toMatchObject({
      flight_mode: 'Loiter', battery_voltage_v: 16.8, battery_remaining_pct: 100, battery_cells: 4, gps_fix: 'RTK Fixed',
      gps_satellites: 22, gps_hdop: 0.6, link_quality_pct: 100,
    })
  })

  const WithoutBattery = (vehicle: FlightInfo.VehicleKind = 'Copter'): FlightRecord => {
    const first = { ...Ground(0), voltage: 0, current: 0, remaining: 0, usedMah: 0, usedWh: 0, cells: 0 }
    const record = new FlightRecord(vehicle, first, true)
    record.add({ ...first, time: T0 + 5000 })
    return record
  }
  it('UnknownBatteryReadingsAreLeftOut', () => {
    const record = WithoutBattery()
    const s = record.summary('app_closed')
    expect(s.armed_before_connect).toBe(true)
    for (const name of Object.keys(s)) expect(name).not.toMatch(/^battery_|^energy|current|power|per_km/)
    for (const name of Object.keys(record.armedProperties())) expect(name).not.toMatch(/^battery_/)
  })
  it('SummaryValuesAreNumbersTextYesNoOrLists', () => {
    for (const [name, value] of Object.entries(Fly('VTOL', 30).summary('disarmed'))) {
      expect(['number', 'string', 'boolean'].includes(typeof value) || Array.isArray(value), name).toBe(true)
      if (typeof value === 'number') expect(Number.isFinite(value), name).toBe(true)
    }
  })

  const Text = (record: FlightRecord, vehicle: FlightInfo.VehicleKind, units: DisplayUnits) =>
    FlightInfo.summaryText(record.summary('disarmed'), vehicle, units, 'en-US')
  it('TheSummaryReadsInTheDisplaysUnits', () => {
    const record = Fly('Copter', 754, 1)
    record.addMessage(MAV_SEVERITY.CRITICAL, 'Battery 1 is low 14.10V used 2210 mAh')
    let lines = Text(record, 'Copter', SI_UNITS).split('\n')
    expect(lines).toEqual(expect.arrayContaining([
      'Time armed: 12 min 34 sec', 'Time in the air: 12 min 34 sec', 'Distance: 3.77 km', 'Farthest from home: 3.77 km',
      'Highest: 20 m above home', 'Top speed: 5.0 m/s, average 5.0 m/s', 'Battery: 16.80 V to 16.00 V, lowest 16.00 V',
      'Modes: Loiter', 'Alerts: battery failsafe',
    ]))
    expect(lines.some((l) => l.startsWith('Battery used: 4,189 mAh, ')), lines.join('|')).toBe(true)
    lines = Text(record, 'Copter', displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'mph' })).split('\n')
    expect(lines).toEqual(expect.arrayContaining([
      'Distance: 2.34 mi', 'Highest: 66 ft above home', 'Top speed: 11.2 mph, average 11.2 mph',
    ]))
    expect(FlightInfo.summaryTitle('VTOL')).toBe('Flight Summary')
    expect(FlightInfo.summaryTitle('Boat')).toBe('Drive Summary')
    expect(FlightInfo.summaryTitle('Sub')).toBe('Dive Summary')
  })
  it('TimesAreInTheirUnits', () => {
    const times: [number, string][] = [
      [0, '0 sec'], [44.6, '45 sec'], [140, '2 min 20 sec'], [120, '2 min'], [3723, '1 hr 2 min 3 sec'], [3605, '1 hr 5 sec'], [7200, '2 hr'],
    ]
    for (const [seconds, text] of times) expect(FlightInfo.duration(seconds)).toBe(text)
    // sent in their units too, with the seconds kept for sums and averages
    const s = Fly('Copter', 140, 1).summary('disarmed')
    expect(s).toMatchObject({ armed_time: '2 min 20 sec', time_in_air: '2 min 20 sec', link_lost_time: '0 sec' })
    near(s, 'armed_time_s', 140, 0.5)
    expect(Fly('Rover', 140, 1).summary('disarmed').time_moving).toBe('2 min 20 sec')
  })
  it('TheSummaryLeavesOutWhatWasNotMeasured', () => {
    const text = Text(WithoutBattery('Rover'), 'Rover', SI_UNITS)
    expect(text).toContain('Time under way: 0 sec')
    expect(text).not.toMatch(/Battery|Efficiency|Highest|Alerts/)
  })
  it('VehiclesAreClassifiedByTheirMavType', () => {
    const kinds: [number, FlightInfo.VehicleKind][] = [
      [MAV_TYPE.QUADROTOR, 'Copter'], [MAV_TYPE.OCTOROTOR, 'Copter'], [MAV_TYPE.HELICOPTER, 'Helicopter'], [MAV_TYPE.FIXED_WING, 'Plane'],
      [MAV_TYPE.VTOL_TILTROTOR, 'VTOL'], [MAV_TYPE.VTOL_TAILSITTER_QUADROTOR, 'VTOL'], [MAV_TYPE.GROUND_ROVER, 'Rover'],
      [MAV_TYPE.SURFACE_BOAT, 'Boat'], [MAV_TYPE.SUBMARINE, 'Sub'], [MAV_TYPE.AIRSHIP, 'Blimp'], [MAV_TYPE.GCS, 'None'],
      [MAV_TYPE.GIMBAL, 'None'], [MAV_TYPE.CAMERA, 'None'], [MAV_TYPE.ANTENNA_TRACKER, 'None'], [MAV_TYPE.ONBOARD_CONTROLLER, 'None'],
      [MAV_TYPE.ADSB, 'None'], [MAV_TYPE.GENERIC, 'None'],
    ]
    for (const [type, kind] of kinds) expect(FlightInfo.classify(type), String(type)).toBe(kind)
    expect(FlightInfo.isAircraft('VTOL')).toBe(true)
    expect(FlightInfo.isAircraft('Boat')).toBe(false)
  })
  it('NamesReadAsWords', () => {
    expect(FlightInfo.words('QUADROTOR')).toBe('Quadrotor')
    expect(FlightInfo.words('FIXED_WING')).toBe('Fixed Wing')
    expect(FlightInfo.words('VTOL_TILTROTOR')).toBe('VTOL Tiltrotor')
    expect(FlightInfo.autopilotName(MAV_AUTOPILOT.ARDUPILOTMEGA)).toBe('ArduPilot')
    expect(FlightInfo.autopilotName(MAV_AUTOPILOT.PX4)).toBe('PX4')
    expect(FlightInfo.firmwareName(MAV_AUTOPILOT.ARDUPILOTMEGA, 'Helicopter')).toBe('ArduCopter')
    expect(FlightInfo.firmwareName(MAV_AUTOPILOT.ARDUPILOTMEGA, 'VTOL')).toBe('ArduPlane')
    expect(FlightInfo.firmwareName(MAV_AUTOPILOT.ARDUPILOTMEGA, 'Boat')).toBe('ArduRover')
    expect(FlightInfo.firmwareName(MAV_AUTOPILOT.ARDUPILOTMEGA, 'Sub')).toBe('ArduSub')
    expect(FlightInfo.firmwareName(MAV_AUTOPILOT.PX4, 'Copter')).toBe('PX4')
    expect(FlightInfo.gpsFixName(6)).toBe('RTK Fixed')
    expect(FlightInfo.gpsFixName(3)).toBe('3D')
    expect(FlightInfo.linkTypeName('TcpSerial')).toBe('TCP')
    expect(FlightInfo.linkTypeName('SerialPort')).toBe('Serial')
    expect(FlightInfo.linkTypeName('UdpSerialConnect')).toBe('UDP Client')
    expect(FlightInfo.alertName('gps_glitch')).toBe('GPS glitch')
    expect(FlightInfo.alertName('ekf_lane_switch')).toBe('EKF lane switch')
  })
  it('TheFirmwareVersionAndRelease', () => {
    const version = (major: number, minor: number, build: number, revision: number) => ({ major, minor, build, revision })
    const official = version(4, 5, 7, FIRMWARE_VERSION_TYPE.OFFICIAL)
    expect(FlightInfo.firmwareVersion(official, '')).toBe('4.5.7')
    expect(FlightInfo.firmwareRelease(official)).toBe('official')
    expect(FlightInfo.firmwareRelease(version(4, 6, 0, FIRMWARE_VERSION_TYPE.BETA))).toBe('beta')
    expect(FlightInfo.firmwareRelease(version(4, 7, 0, FIRMWARE_VERSION_TYPE.DEV))).toBe('dev')
    // before AUTOPILOT_VERSION, the banner's
    expect(FlightInfo.firmwareVersion(NO_VERSION, 'ArduCopter V4.5.7 (2a3dc4b7)')).toBe('4.5.7')
    expect(FlightInfo.firmwareRelease(NO_VERSION)).toBeNull()
    expect(FlightInfo.firmwareVersion(NO_VERSION, '')).toBeNull()
  })
  it('TheBoardIsNamedWithoutItsSerialNumber', () => {
    expect(FlightInfo.boardName('CubeOrange 003F0036 3133510D 36383430')).toBe('CubeOrange')
    expect(FlightInfo.boardName('MatekH743 00260035 3330510E 36383534')).toBe('MatekH743')
    expect(FlightInfo.boardName('fmuv3 0029002F 3136510F 36363734')).toBe('fmuv3')
    // a serial number alone, or one whose first group could be read as a name
    expect(FlightInfo.boardName('003F0036 3133510D 36383430')).toBeNull()
    expect(FlightInfo.boardName('E0360021 3133510D 36383430')).toBeNull()
    expect(FlightInfo.boardName('ChibiOS: 6d40c5e1')).toBeNull()
    expect(FlightInfo.boardName(null)).toBeNull()
    expect(FlightInfo.frameName('Frame: QUAD/X')).toBe('QUAD/X')
    expect(FlightInfo.frameName('Frame: HEXA/PLUS ')).toBe('HEXA/PLUS')
    expect(FlightInfo.frameName('ArduCopter V4.5.7')).toBeNull()
  })
  it('TheVehicleIdIsStableAndHidesTheSerialNumber', () => {
    const uid2 = '003f00363133510d363834300000000000'
    const id = FlightInfo.vehicleId(0n, uid2)!
    expect(id).toHaveLength(16)
    expect(FlightInfo.vehicleId(0n, uid2.toUpperCase())).toBe(id)
    expect(FlightInfo.vehicleId(0n, '003f00363133510d363834310000000000')).not.toBe(id)
    expect(uid2.includes(id) || id.includes('003f0036')).toBe(false)
    expect(FlightInfo.vehicleId(0x1234567890abcdefn, '')).not.toBeNull()
    expect(FlightInfo.vehicleId(0n, '000000000000000000')).toBeNull()
    expect(FlightInfo.vehicleId(0n, null)).toBeNull()
  })
  it('AlertsFromArduPilotsTexts', () => {
    const alerts: [string | null, string | null][] = [
      ['Crash: Disarming', 'crash'], ['Radio Failsafe', 'radio_failsafe'], ['Throttle failsafe on', 'radio_failsafe'],
      ['GCS Failsafe', 'gcs_failsafe'], ['EKF variance', 'ekf_failsafe'], ['Fence Breached', 'fence_breach'],
      ['Potential Thrust Loss (3)', 'thrust_loss'], ['Vibration compensation ON', 'vibration_compensation'],
      ['EKF3 lane switch 1', 'ekf_lane_switch'], ['Failsafe. Short event on: type=1/reason=3', 'failsafe'],
      ['Arming motors', null], ['Crash dump present', null], [null, null],
    ]
    for (const [text, alert] of alerts) expect(FlightInfo.alert(text), String(text)).toBe(alert)
  })

  // CurrentState on a link: a copter's heartbeats and status texts read from it
  const OnLink = () => {
    const rig = new Rig()
    const started: FlightRecord[] = []
    const ended: { flight: FlightRecord; reason: string; summary: FlightProperties }[] = []
    rig.cs.onFlightStarted((flight) => started.push(flight))
    rig.cs.onFlightEnded(({ flight, reason }) => ended.push({ flight, reason, summary: flight.summary(reason) }))
    return { rig, started, ended }
  }
  it('ArmingAndDisarmingOnALinkMakeAFlight', () => {
    const { rig, started, ended } = OnLink()
    rig.heartbeat(false)
    rig.heartbeat(false)
    expect(started).toHaveLength(0)
    expect(rig.cs.getFlight()).toBeNull()
    rig.heartbeat(true)
    expect(started).toHaveLength(1)
    expect(started[0]!.armedBeforeConnect).toBe(false)
    expect(started[0]!.vehicle).toBe('Copter')
    expect(rig.cs.getFlight()).toBe(started[0])
    rig.read('STATUSTEXT', { severity: MAV_SEVERITY.CRITICAL, text: 'Battery 1 is low 14.10V used 2210 mAh' })
    rig.heartbeat(true)
    rig.heartbeat(false)
    expect(started).toHaveLength(1)
    expect(ended).toHaveLength(1)
    expect(ended[0]!.flight).toBe(started[0])
    expect(ended[0]!.reason).toBe('disarmed')
    expect(ended[0]!.summary.alerts).toEqual(['battery_failsafe'])
  })
  it('AVehicleFirstHeardArmedWasArmedBeforeTheConnection', () => {
    const { rig, started } = OnLink()
    rig.heartbeat(true)
    rig.heartbeat(true)
    expect(started).toHaveLength(1)
    expect(started[0]!.armedBeforeConnect).toBe(true)
  })
  it('ALinksVehiclesClearedEndTheirFlights', () => {
    const { rig, ended } = OnLink()
    rig.heartbeat(false)
    rig.heartbeat(true)
    // what the link does with each vehicle it lets go
    rig.cs.endFlight('disconnected')
    rig.cs.endFlight('disconnected')
    expect(ended.map((e) => e.reason)).toEqual(['disconnected'])
  })
  it('EveryVehiclesClockRunsOnALink', () => {
    const first = new Rig()
    const second = new Rig((v) => (v.sysid = 2))
    for (const rig of [first, second]) {
      rig.read('HEARTBEAT', { type: 2 }, 0, { sysid: 1 })
      rig.read('HEARTBEAT', { type: 2 }, 1000, { sysid: 2 })
    }
    // the selected vehicle's and the other's: their distance and time in the air count by it
    expect(first.cs.datetime).toBe(T0)
    expect(second.cs.datetime).toBe(T0 + 1000)
  })

  it('a flight is sampled by update, and a link gone quiet counts as lost', () => {
    const { rig, ended } = OnLink()
    rig.heartbeat(false)
    rig.read('GLOBAL_POSITION_INT', { lat: 342000000, lon: -1185000000, relative_alt: 1000 })
    rig.heartbeat(true)
    for (let i = 0; i < 20; i++) {
      rig.read('GLOBAL_POSITION_INT', { lat: 342000000, lon: -1185000000, relative_alt: 1000 * (i + 1) }, 250)
      rig.cs.update()
    }
    for (let i = 0; i < 20; i++) {
      rig.vehicle.time += 250
      rig.cs.update()
    }
    rig.heartbeat(false)
    expect(ended[0]!.summary).toMatchObject({ max_altitude_m: 20, link_lost_count: 1, armed_time_s: 10, end_mode: 'Loiter' })
  })
})
