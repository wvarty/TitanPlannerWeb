import { describe, expect, it } from 'vitest'
import { MAV_FRAME, MAV_MODE_FLAG } from '../../src/mavlink/index.ts'
import type { CurrentState } from '../../src/state/current-state.ts'
import { Rig, T0 } from './vehicle.ts'

/** expects each number to be near: float32 fields do not survive exactly */
const near = (cs: CurrentState, values: Record<string, number>): void => {
  for (const [name, value] of Object.entries(values)) {
    const got = (cs as unknown as Record<string, number>)[name]
    expect(got, name).toBeTypeOf('number')
    expect(Math.abs(got! - value), `${name}: ${got} is not ${value}`).toBeLessThan(1e-4)
  }
}
const U16 = 65535
const INT32 = 2147483647

describe('whose packets count', () => {
  it("leaves out another vehicle's, and another component's but for NAMED_VALUE_FLOAT", () => {
    const { cs, read } = bind(new Rig())
    read('ATTITUDE', { roll: 1 }, 0, { sysid: 2 })
    read('ATTITUDE', { roll: 1 }, 0, { compid: 154 })
    expect(cs.roll).toBe(0)
    read('NAMED_VALUE_FLOAT', { name: 'Flow', value: 2.5 }, 0, { compid: 154 })
    expect(cs.customfield0).toBe(2.5)
    read('NAMED_VALUE_FLOAT', { name: 'Flow', value: 3 }, 0, { sysid: 2 })
    expect(cs.customfield0).toBe(2.5)
    cs.options.propagateNamedFloats = false
    read('NAMED_VALUE_FLOAT', { name: 'Flow', value: 3 }, 0, { compid: 154 })
    expect(cs.customfield0).toBe(2.5)
  })
  it("takes the radio's from anyone", () => {
    const { cs, read } = bind(new Rig())
    read('RADIO_STATUS', { rssi: 190, remrssi: 150, txbuf: 90, rxerrors: 3, noise: 57, remnoise: 55, fixed: 4 }, 0, { sysid: 51, compid: 68 })
    near(cs, { rssi: 190, remrssi: 150, txbuffer: 90, rxerrors: 3, noise: 57, remnoise: 55, fixedp: 4, localsnrdb: 70, remotesnrdb: 50 })
    expect(cs.datetime).toBeLessThan(0)
  })
  const stats = {
    flags: 1 | 2 | 32 | 64, rx_LQ_rc: 98, rx_LQ_ser: 255, rx_rssi1: 62, rx_rssi2: 255, rx_snr1: 9, rx_snr2: 127,
    tx_LQ_ser: 87, tx_rssi1: 71, tx_rssi2: 74, tx_snr1: -4, tx_snr2: 127,
  }
  it("takes a TitanLRS transmitter's report, a component of the vehicle", () => {
    const { cs, read } = bind(new Rig())
    expect([cs.mlrs_lq_up, cs.mlrs_mode]).toEqual([NaN, ''])
    // as its src/tx_mavlink.cpp fills them in: what it doesn't know has the message's number for that
    read('MLRS_RADIO_LINK_STATS', stats, 0, { sysid: 1, compid: 241 })
    expect(cs).toMatchObject({
      mlrs_lq_up: 98, mlrs_lq_up_mav: NaN, mlrs_rssi_up1: -62, mlrs_rssi_up2: NaN, mlrs_snr_up1: 9, mlrs_snr_up2: NaN,
      mlrs_lq_down: 87, mlrs_rssi_down1: -71, mlrs_rssi_down2: -74, mlrs_snr_down1: -4, mlrs_snr_down2: NaN, mlrs_antenna_rx: 2, mlrs_antenna_tx: 3, mlrs_frequency1: NaN,
    })
    read('MLRS_RADIO_LINK_INFORMATION', {
      type: 5, mode: 3, tx_power: 20, rx_power: 127, tx_frame_rate: 100, rx_frame_rate: 50, mode_str: '100HzF', band_str: 'FCC915', tx_receive_sensitivity: 112, rx_receive_sensitivity: 112,
    }, 0, { sysid: 1, compid: 241 })
    expect(cs).toMatchObject({
      mlrs_type: 5, mlrs_power_tx: 20, mlrs_power_rx: NaN, mlrs_rate_up: 100, mlrs_rate_down: 50, mlrs_mode: '100HzF', mlrs_band: 'FCC915', mlrs_sensitivity_up: -112, mlrs_sensitivity_down: -112, mlrs_serial_up: NaN,
    })
    // out of reach
    read('MLRS_RADIO_LINK_STATS', { ...stats, rx_LQ_rc: 0, rx_rssi1: 0 }, 0, { sysid: 1, compid: 241 })
    expect([cs.mlrs_lq_up, cs.mlrs_rssi_up1]).toEqual([0, NaN])
  })
  it("another vehicle's radio is not this one's, and an RSSI not in dBm is not shown as dBm", () => {
    const { cs, read } = bind(new Rig())
    read('MLRS_RADIO_LINK_STATS', stats, 0, { sysid: 2, compid: 241 })
    expect(cs.mlrs_lq_up).toBeNaN()
    read('MLRS_RADIO_LINK_STATS', { ...stats, flags: 0, target_system: 1 }, 0, { sysid: 51, compid: 68 })
    expect([cs.mlrs_lq_up, cs.mlrs_rssi_up1]).toEqual([98, NaN])
  })
  it("in playback the vehicle's clock is the log's", () => {
    const rig = new Rig((v) => (v.playback = true))
    rig.read('ATTITUDE', {}, 5000)
    expect(rig.cs.datetime).toBe(T0 + 5000)
  })
})

describe('attitude, position and speed', () => {
  it('ATTITUDE in radians', () => {
    const { cs, read } = bind(new Rig())
    read('ATTITUDE', { roll: 0.5, pitch: -0.25, yaw: -1 })
    near(cs, { roll: 28.6478898, pitch: -14.3239449, yaw: 302.7042205 })
  })
  it('AHRS2', () => {
    const { cs, read } = bind(new Rig())
    read('AHRS2', { roll: 1, pitch: 0.5, yaw: -1, altitude: 120, lat: 342000000, lng: -1185000000 })
    near(cs, { ahrs2_roll: 57.2957795, ahrs2_pitch: 28.6478898, ahrs2_yaw: -57.2957795, ahrs2_alt: 120, ahrs2_lat: 34.2, ahrs2_lng: -118.5 })
  })
  it('GLOBAL_POSITION_INT in 1e7 degrees, millimeters and centimeters a second', () => {
    const { cs, read } = bind(new Rig())
    read('GLOBAL_POSITION_INT', { lat: 342000000, lon: -1185000000, alt: 250500, relative_alt: 12300, vx: 300, vy: -400, vz: -150, hdg: 9000 })
    near(cs, { lat: 34.2, lng: -118.5, altasl: 250.5, alt: 12.3, vx: 3, vy: -4, vz: -1.5, vlen: Math.hypot(3, 4, 1.5), glide_ratio: 5 / -1.5 })
    near(cs, { verticalspeed_fpm: 1.5 * 3.28084 * 60 })
    expect(cs.Location).toEqual({ lat: 34.2, lng: -118.5, alt: 250.5 })
  })
  it('GPS_RAW_INT gives the position only while GLOBAL_POSITION_INT does not', () => {
    const { cs, read } = bind(new Rig())
    read('GPS_RAW_INT', { fix_type: 3, lat: 100000000, lon: 200000000, alt: 5000, eph: 121, epv: 190, vel: 1250, cog: 27000, satellites_visible: 14 })
    near(cs, { lat: 10, lng: 20, altasl: 5, gpshdop: 1.21, gpsvdop: 1.9, groundspeed: 12.5, groundcourse: 270, satcount: 14, gpsstatus: 3 })
    expect(cs.gpshdopvdop).toBe('HDOP: 1.2 VDOP: 1.9')
    read('GLOBAL_POSITION_INT', { lat: 342000000, lon: -1185000000, alt: 250500 })
    read('GPS_RAW_INT', { fix_type: 3, lat: 100000000, lon: 200000000, alt: 5000 })
    near(cs, { lat: 34.2, lng: -118.5, altasl: 250.5 })
    read('GLOBAL_POSITION_INT', { lat: 0, lon: 0, alt: 1000, relative_alt: 7000 })
    near(cs, { lat: 34.2, altasl: 250.5, alt: 7 })
    read('GPS_RAW_INT', { fix_type: 3, lat: 100000000, lon: 200000000, alt: 5000 })
    near(cs, { lat: 10, lng: 20 })
  })
  it('GPS_RAW_INT unknown values keep the last ones, and no fix keeps the ground speed', () => {
    const { cs, read } = bind(new Rig())
    read('GPS_RAW_INT', { fix_type: 3, lat: 100000000, lon: 200000000, eph: 121, epv: 190, vel: 1250, cog: 27000, satellites_visible: 14 })
    read('GPS_RAW_INT', { fix_type: 3, lat: INT32, lon: INT32, eph: U16, epv: U16, vel: U16, cog: U16, satellites_visible: 255 })
    near(cs, { lat: 10, lng: 20, gpshdop: 1.21, gpsvdop: 1.9, groundspeed: 12.5, groundcourse: 270, satcount: 14 })
    read('GPS_RAW_INT', { fix_type: 1, vel: 0, cog: 100 })
    near(cs, { groundspeed: 12.5, groundcourse: 270 })
    // standing still, the course is noise
    read('GPS_RAW_INT', { fix_type: 3, vel: 40, cog: 100 })
    near(cs, { groundspeed: 0.4, groundcourse: 270 })
  })
  it('the GPS accuracies are MAVLink 2 only', () => {
    const { cs, read } = bind(new Rig())
    const acc = { h_acc: 1200, v_acc: 2300, vel_acc: 150, hdg_acc: 250000, yaw: 18050 }
    read('GPS_RAW_INT', { fix_type: 3, ...acc })
    near(cs, { gpsh_acc: 1.2, gpsv_acc: 2.3, gpsvel_acc: 0.15, gpshdg_acc: 2.5, gpsyaw: 180.5 })
    read('GPS_RAW_INT', { fix_type: 3 }, 0, { v1: true })
    near(cs, { gpsh_acc: -1, gpsv_acc: -1, gpsvel_acc: -1, gpshdg_acc: -1, gpsyaw: -1 })
    read('GPS2_RAW', { fix_type: 6, lat: 342000000, lon: -1185000000, alt: 1500, eph: 80, epv: 90, vel: 500, cog: 9000, satellites_visible: 9, ...acc })
    near(cs, {
      lat2: 34.2, lng2: -118.5, altasl2: 1.5, gpsstatus2: 6, gpshdop2: 0.8, gpsvdop2: 0.9, groundspeed2: 5, groundcourse2: 90, satcount2: 9,
      gpsh_acc2: 1.2, gpsv_acc2: 2.3, gpsvel_acc2: 0.15, gpshdg_acc2: 2.5, gpsyaw2: 180.5, satcountB: cs.satcount + 9,
    })
  })
  it('VFR_HUD, with a reversed throttle below zero', () => {
    const { cs, read } = bind(new Rig())
    read('VFR_HUD', { airspeed: 18.5, groundspeed: 20.25, heading: 90, throttle: 55, climb: 2.5 })
    near(cs, { airspeed: 18.5, groundspeed: 20.25, ch3percent: 55, climbrate: 2.5 })
    read('SYS_STATUS', { onboard_control_sensors_present: 0x800000, onboard_control_sensors_enabled: 0x800000, onboard_control_sensors_health: 0x800000 })
    read('VFR_HUD', { throttle: 55 })
    expect(cs.ch3percent).toBe(-55)
  })
  it('HOME_POSITION and POSITION_TARGET_GLOBAL_INT', () => {
    const { cs, read } = bind(new Rig())
    read('HOME_POSITION', { latitude: 342000000, longitude: -1185000000, altitude: 250000 })
    expect(cs.HomeLocation).toEqual({ lat: 34.2, lng: -118.5, alt: 250 })
    expect(cs.HomeAlt).toBe(250)
    const target = { lat_int: 343000000, lon_int: -1186000000, alt: 30, type_mask: 3576 }
    read('POSITION_TARGET_GLOBAL_INT', { ...target, coordinate_frame: MAV_FRAME.GLOBAL_RELATIVE_ALT })
    expect(cs.TargetLocation).toEqual({ lat: 34.3, lng: -118.6, alt: 280, tag: '3576' })
    read('POSITION_TARGET_GLOBAL_INT', { ...target, coordinate_frame: MAV_FRAME.GLOBAL_INT })
    expect(cs.TargetLocation?.alt).toBe(30)
  })
  it('LOCAL_POSITION_NED, WIND and NAV_CONTROLLER_OUTPUT', () => {
    const { cs, read } = bind(new Rig())
    read('LOCAL_POSITION_NED', { x: 1, y: 2, z: -3 })
    near(cs, { posn: 1, pose: 2, posd: -3 })
    read('WIND', { direction: -90, speed: 6.5, speed_z: 0 })
    near(cs, { wind_dir: 270, wind_vel: 6.5 })
    read('GLOBAL_POSITION_INT', { relative_alt: 20000 })
    read('VFR_HUD', { airspeed: 15 })
    read('NAV_CONTROLLER_OUTPUT', { nav_roll: 12, nav_pitch: -3, nav_bearing: 45, target_bearing: 50, wp_dist: 320, alt_error: 10.4, aspd_error: 250, xtrack_error: 4 })
    near(cs, { nav_roll: 12, nav_pitch: -3, nav_bearing: 45, target_bearing: 50, wp_dist: 320, aspd_error: 2.5, xtrack_error: 4, ber_error: 50 })
    // the targets are rounded, and 17.5 goes to the even 18
    near(cs, { targetalt: 30, targetairspeed: 18 })
  })
})

describe('mode and arming', () => {
  it('HEARTBEAT', () => {
    const { rig, cs, read } = bind(new Rig())
    rig.heartbeat(false, 5)
    expect([cs.mode, cs.armed, cs.landed, cs.failsafe]).toEqual(['Loiter', false, true, false])
    rig.heartbeat(true, 6)
    expect([cs.mode, cs.armed, cs.landed]).toEqual(['RTL', true, false])
    // a mode TP has no name for keeps the last one's
    rig.heartbeat(true, 99)
    expect(cs.mode).toBe('RTL')
    read('HEARTBEAT', { type: 2, base_mode: 1, custom_mode: 3, system_status: 5 })
    expect([cs.mode, cs.failsafe, cs.armed]).toEqual(['Auto', true, false])
    // a GCS's is not the vehicle's
    read('HEARTBEAT', { type: 6, base_mode: 0x81, custom_mode: 0 })
    expect([cs.mode, cs.armed]).toEqual(['Auto', false])
  })
  it('a plane has INITIALISING, a sub its own modes', () => {
    const plane = new Rig((v) => (v.firmware = 'ArduPlane'))
    plane.heartbeat(false, 16)
    expect(plane.cs.mode).toBe('Initialising')
    const sub = new Rig((v) => (v.firmware = 'ArduSub'))
    sub.heartbeat(false, 19)
    expect(sub.cs.mode).toBe('Manual')
  })
  it('armed with the safety switch on', () => {
    const { rig, cs, read } = bind(new Rig())
    rig.heartbeat(true)
    expect(cs.messageHigh).toBe('')
    read('SYS_STATUS', { onboard_control_sensors_enabled: 0 })
    expect(cs.safetyactive).toBe(true)
    rig.heartbeat(true)
    expect(cs.messageHigh).toBe('(SAFETY)')
  })
  it('MISSION_CURRENT: the last waypoint flown in Auto', () => {
    const { rig, cs, read } = bind(new Rig())
    read('MISSION_CURRENT', { seq: 4 })
    expect([cs.wpno, cs.lastautowp]).toEqual([4, -1])
    rig.heartbeat(true, 3)
    read('MISSION_CURRENT', { seq: 5 })
    read('MISSION_CURRENT', { seq: 0 })
    expect([cs.wpno, cs.lastautowp]).toEqual([0, 5])
  })
  it('speaks the mode and the waypoint, for the selected vehicle', () => {
    const { rig, cs, read } = bind(new Rig())
    const spoken: string[] = []
    Object.assign(cs.options, {
      speak: (t: string) => spoken.push(t), speechenable: true, speechmodeenabled: true, speechmode: 'Mode changed to {mode}',
      speechwaypointenabled: true, speechwaypoint: 'Heading to Waypoint {wpn}',
    })
    rig.heartbeat(false, 5)
    read('MISSION_CURRENT', { seq: 2 })
    cs.options.speech_armed_only = true
    rig.heartbeat(false, 6)
    cs.options.speech_armed_only = false
    cs.options.selected = false
    rig.heartbeat(false, 5)
    expect(spoken).toEqual(['Mode changed to Loiter', 'Heading to Waypoint 2'])
  })
  it('HIGH_LATENCY and HIGH_LATENCY2', () => {
    const { cs, read } = bind(new Rig())
    read('HOME_POSITION', { altitude: 100000 })
    read('HIGH_LATENCY', {
      base_mode: MAV_MODE_FLAG.CUSTOM_MODE_ENABLED, custom_mode: 5, landed_state: 1, roll: 1050, pitch: -250, heading: 18000, throttle: 40,
      latitude: 342000000, longitude: -1185000000, altitude_amsl: 150, altitude_sp: 60, airspeed: 15, airspeed_sp: 16, groundspeed: 14,
      climb_rate: -2, gps_nsat: 11, gps_fix_type: 3, battery_remaining: 77, temperature: 30, temperature_air: 20, failsafe: 1, wp_num: 3, wp_distance: 250,
    })
    near(cs, {
      roll: 10.5, pitch: -2.5, yaw: 180, ch3percent: 40, lat: 34.2, lng: -118.5, altasl: 150, alt: 50, targetalt: 60, airspeed: 15,
      targetairspeed: 16, groundspeed: 14, climbrate: -2, satcount: 11, gpsstatus: 3, battery_remaining: 77, press_temp: 30, airspeed1_temp: 20,
      wpno: 3, wp_dist: 250,
    })
    expect([cs.mode, cs.landed, cs.failsafe]).toEqual(['Loiter', true, true])
    read('HIGH_LATENCY2', {
      custom_mode: 6, latitude: 342000000, longitude: -1185000000, altitude: 170, target_altitude: 90, target_distance: 12, wp_num: 4,
      failure_flags: 1 | 2, heading: 45, target_heading: 50, throttle: 30, airspeed: 75, airspeed_sp: 80, groundspeed: 70, windspeed: 20,
      wind_heading: 100, eph: 12, epv: 15, temperature_air: 18, climb_rate: 3, battery: 60,
    })
    near(cs, {
      altasl: 170, alt: 70, targetalt: 90, wp_dist: 120, wpno: 4, yaw: 90, target_bearing: 100, ch3percent: 30, airspeed: 15,
      targetairspeed: 16, groundspeed: 14, wind_vel: 4, wind_dir: 200, gpshdop: 12, gpsvdop: 15, airspeed1_temp: 18, climbrate: 30, battery_remaining: 60,
    })
    expect(cs.mode).toBe('RTL')
    // as TP: the GPS failure alone is told of
    expect(cs.messageHigh).toBe('Error GPS ')
  })
})

describe('battery', () => {
  const cells = (...mv: number[]) => [...mv, ...Array<number>(10).fill(U16)].slice(0, 10)
  it('BATTERY_STATUS by cells', () => {
    const { cs, read } = bind(new Rig())
    read('BATTERY_STATUS', {
      id: 0, voltages: cells(4100, 4050, 4000, 3950), voltages_ext: [0, 0, 0, 0], current_battery: 1234, current_consumed: 850, energy_consumed: 360,
      battery_remaining: 66, temperature: 3150, time_remaining: 600,
    })
    near(cs, {
      battery_voltage: 16.1, battery_cell1: 4.1, battery_cell4: 3.95, battery_cell5: 0, battery_cell11: 0, current: 12.34, battery_usedmah: 850,
      battery_usedwh: 10, battery_remaining: 66, battery_temp: 31.5, battery_remainmin: 10, watts: 16.1 * 12.34,
    })
  })
  it('BATTERY_STATUS over ten cells, and what it does not know', () => {
    const { cs, read } = bind(new Rig())
    read('BATTERY_STATUS', {
      id: 0, voltages: Array<number>(10).fill(4000), voltages_ext: [4000, 3900, 0, 0], current_battery: -1, battery_remaining: -1, temperature: 32767,
    })
    near(cs, { battery_voltage: 47.9, battery_cell12: 3.9, battery_cell13: 0, battery_remaining: 0, battery_temp: 0 })
    // as TP: an ammeter missing reads -0.01 here, 0 from SYS_STATUS
    near(cs, { current: -0.01 })
    read('SYS_STATUS', { current_battery: -1, battery_remaining: 55, load: 345, drop_rate_comm: 12 })
    near(cs, { current: 0, battery_remaining: 55, load: 34.5, packetdropremote: 12 })
    read('SYS_STATUS', { current_battery: -500 })
    near(cs, { current: -5 })
  })
  it('batteries 2 to 9', () => {
    const { cs, read } = bind(new Rig())
    for (let id = 1; id <= 9; id++)
      read('BATTERY_STATUS', { id, voltages: cells(10000 + id), current_battery: id * 100, current_consumed: id, battery_remaining: 90 - id, temperature: id * 100, time_remaining: 60 * id })
    for (let n = 2; n <= 9; n++)
      near(cs, {
        [`battery_voltage${n}`]: 10 + (n - 1) / 1000, [`current${n}`]: n - 1, [`battery_usedmah${n}`]: n - 1, [`battery_remaining${n}`]: 91 - n,
        [`battery_temp${n}`]: n - 1, [`battery_remainmin${n}`]: n - 1,
      })
    expect(cs).not.toHaveProperty('battery_voltage10')
    expect(cs.battery_cell1).toBe(0)
  })
  it('shows the latest reading, not one blended with those before', () => {
    const { cs, read } = bind(new Rig())
    for (const v of [12000, 10000]) {
      read('BATTERY_STATUS', { id: 0, voltages: cells(v), current_battery: v / 10 })
      read('BATTERY_STATUS', { id: 1, voltages: cells(v), current_battery: v / 10 })
      read('VFR_HUD', { climb: v / 10000, airspeed: v / 1000, groundspeed: v / 1000 })
      read('NAV_CONTROLLER_OUTPUT', { alt_error: v / 1000, aspd_error: v / 10 })
      read('RADIO_STATUS', { rssi: v / 100, noise: 20, remrssi: v / 100, remnoise: 40 }, 0, { sysid: 51, compid: 68 })
      cs.update()
    }
    near(cs, { battery_voltage: 10, battery_voltage2: 10, climbrate: 1, localsnrdb: (100 - 20) / 1.9, remotesnrdb: (100 - 40) / 1.9 })
    expect([cs.targetalt - cs.alt, cs.targetairspeed - cs.airspeed].map((x) => Math.round(x * 100) / 100)).toEqual([10, 10])
  })
  it('BATTERY2 adds up what it used', () => {
    const { cs, read } = bind(new Rig())
    read('BATTERY2', { voltage: 12000, current_battery: 1000 })
    read('BATTERY2', { voltage: 12000, current_battery: 1000 }, 36_000)
    near(cs, { current2: 10, battery_usedmah2: 100 })
    read('BATTERY2', { current_battery: -1 }, 36_000)
    near(cs, { current2: 10, battery_usedmah2: 100 })
  })
})

describe('health', () => {
  it('SYS_STATUS tells of the first bad sensor', () => {
    const { cs, read } = bind(new Rig())
    const status = (health: number, on = 0x1fffffff) =>
      read('SYS_STATUS', { onboard_control_sensors_present: on, onboard_control_sensors_enabled: on, onboard_control_sensors_health: health }, 11_000)
    status(0x1fffffff)
    expect(cs.messageHigh).toBe('')
    status(0x1fffffff & ~0x20)
    expect(cs.messageHigh).toBe('Unhealthy GPS Signal')
    status(0x1fffffff & ~0x20 & ~0x10000000)
    expect(cs.messageHigh).toBe('') // a PreArm failure that has no text yet
    cs.addStatusText(6, 'PreArm: RC not found')
    status(0x1fffffff & ~0x20 & ~0x10000000)
    expect(cs.messageHigh).toBe('PreArm: RC not found')
    status(0x1fffffff & ~0x10000 & ~0x2000000)
    expect(cs.messageHigh).toBe(cs.options.strings.NORCReceiver)
    cs.options.norcreceiver = true
    status(0x1fffffff & ~0x10000 & ~0x2000000)
    expect(cs.messageHigh).toBe('')
    status(0x1fffffff & ~0x20, 0x1fffffff & ~0x20)
    expect(cs.messageHigh).toBe('')
  })
  it('the sensors by name, and prearmstatus', () => {
    const { rig, cs, read } = bind(new Rig())
    read('SYS_STATUS', { onboard_control_sensors_enabled: 0x10008001, onboard_control_sensors_health: 0x8002 })
    expect(cs.sensors_enabled).toMatchObject({ gyro: true, accelerometer: false, motor_control: true, prearm: true, seen: true })
    expect(cs.sensors_health).toMatchObject({ gyro: false, accelerometer: true })
    expect(cs.prearmstatus).toBe(false)
    read('SYS_STATUS', { onboard_control_sensors_enabled: 0x10000000, onboard_control_sensors_health: 0x10000000 })
    expect(cs.prearmstatus).toBe(true)
    rig.vehicle.connected = false
    expect(cs.prearmstatus).toBe(false)
    rig.vehicle.playback = true
    expect(cs.prearmstatus).toBe(true)
  })
  it('InternalError in hex', () => {
    const { cs, read } = bind(new Rig())
    read('SYS_STATUS', { errors_count1: 0x20, errors_count2: 1, errors_count3: 7, errors_count4: 8 })
    expect(cs.messageHigh).toBe('InternalError 0x10020')
    near(cs, { errors_count1: 32, errors_count2: 1, errors_count3: 7, errors_count4: 8 })
  })
  it('EKF_STATUS_REPORT: the worst variance, red on one over 1 or a missing estimate', () => {
    const { cs, read } = bind(new Rig())
    const good = 1 | 2 | 4 | 8 | 16 | 32
    read('EKF_STATUS_REPORT', { velocity_variance: 0.1, pos_horiz_variance: 0.2, pos_vert_variance: 0.3, compass_variance: 0.4, terrain_alt_variance: 0.05, flags: good })
    near(cs, { ekfvelv: 0.1, ekfposhor: 0.2, ekfposvert: 0.3, ekfcompv: 0.4, ekfteralt: 0.05, ekfflags: good, ekfstatus: 0.4 })
    read('EKF_STATUS_REPORT', { compass_variance: 1.5, flags: good })
    expect(cs.ekfstatus).toBe(1.5)
    expect(cs.messageHigh).toBe(`Error ${cs.options.strings.compass_variance}`)
    read('EKF_STATUS_REPORT', { flags: good & ~1 })
    expect(cs.ekfstatus).toBe(1)
    read('EKF_STATUS_REPORT', { flags: good & ~2 })
    expect(cs.ekfstatus).toBe(0) // no GPS, so no horizontal velocity expected
    read('GPS_RAW_INT', { fix_type: 3 })
    read('EKF_STATUS_REPORT', { flags: good & ~2 })
    expect(cs.ekfstatus).toBe(1)
    read('EKF_STATUS_REPORT', { flags: good | 1024 })
    expect(cs.ekfstatus).toBe(1)
  })
  it('ESTIMATOR_STATUS counts only without EKF_STATUS_REPORT', () => {
    const { cs, read } = bind(new Rig())
    read('ESTIMATOR_STATUS', { vel_ratio: 0.5, pos_horiz_ratio: NaN, hagl_ratio: Infinity, flags: 0x3f, pos_horiz_accuracy: 1.5, pos_vert_accuracy: 2.5 })
    near(cs, { ekfvelv: 0.5, ekfposhor: 0, ekfteralt: 0, ekfstatus: 0.5, ekfposhoracc: 1.5, ekfposvertacc: 2.5 })
    read('EKF_STATUS_REPORT', { velocity_variance: 0.1, flags: 0x3f })
    read('ESTIMATOR_STATUS', { vel_ratio: 0.7, flags: 0x3f, pos_horiz_accuracy: 3 }, 4999)
    near(cs, { ekfvelv: 0.1, ekfposhoracc: 3 })
    // 1024 is a GPS glitch here and 2048 an accelerometer error, which the other message has no flag for
    read('ESTIMATOR_STATUS', { vel_ratio: 0.7, flags: 0x3f | 1024 | 2048 }, 1)
    near(cs, { ekfvelv: 0.7, ekfstatus: 1, ekfflags: 0x3f | 32768 })
    expect(cs.messageHigh).toBe(`Error ${cs.options.strings.ekf_accel_error}`)
  })
  it('VIBRATION, FENCE_STATUS and POWER_STATUS', () => {
    const { cs, read } = bind(new Rig())
    read('VIBRATION', { vibration_x: 1, vibration_y: 2, vibration_z: 3, clipping_0: 4, clipping_1: 5, clipping_2: 6 })
    near(cs, { vibex: 1, vibey: 2, vibez: 3, vibeclip0: 4, vibeclip1: 5, vibeclip2: 6 })
    read('FENCE_STATUS', { breach_status: 1, breach_count: 2, breach_type: 3 })
    near(cs, { fenceb_status: 1, fenceb_count: 2, fenceb_type: 3 })
    expect(cs.messageHigh).toBe('Fence Breach BOUNDARY')
    read('POWER_STATUS', { Vcc: 5100, Vservo: 4900, flags: 8 })
    near(cs, { boardvoltage: 5100, servovoltage: 4900, voltageflag: 8 })
    expect(cs.messageHigh).toBe('PERIPH_OVERCURRENT')
  })
})

describe('sensors', () => {
  it('RC_CHANNELS and RC_CHANNELS_RAW, with the RSSI each in its own scale', () => {
    const { cs, read } = bind(new Rig())
    read('RC_CHANNELS', { chan1_raw: 1100, chan8_raw: 1800, chan16_raw: 1600, rssi: 127 })
    near(cs, { ch1in: 1100, ch8in: 1800, ch16in: 1600, rxrssi: 50 })
    read('RC_CHANNELS', { rssi: 254 })
    expect(cs.rxrssi).toBe(100)
    read('RC_CHANNELS', { rssi: 255, chan9_raw: 1234 })
    expect(cs.rxrssi).toBe(0)
    read('RC_CHANNELS_RAW', { chan1_raw: 1200, rssi: 127 })
    near(cs, { ch1in: 1200, ch9in: 1234, rxrssi: 49 })
  })
  it('SERVO_OUTPUT_RAW, and the percent of a servo', () => {
    const { rig, cs, read } = bind(new Rig())
    expect(cs.ch3percent).toBe(0)
    read('SERVO_OUTPUT_RAW', { port: 0, servo1_raw: 1250, servo3_raw: 1750, servo16_raw: 1600 })
    read('SERVO_OUTPUT_RAW', { port: 1, servo1_raw: 1700, servo16_raw: 3200 })
    near(cs, { ch1out: 1250, ch16out: 1600, ch17out: 1700, ch32out: 3200, ch1percent: -50, ch3percent: 50 })
    for (const [name, value] of [['MIN', 1000], ['TRIM', 1500], ['MAX', 1900], ['REVERSED', 1]] as const) rig.vehicle.param(`SERVO3_${name}`, value)
    near(cs, { ch3percent: -62.5 })
  })
  it('ESC telemetry 1 to 16', () => {
    const { cs, read } = bind(new Rig())
    const m = { voltage: [1650, 1660, 1670, 1680], current: [100, 200, 300, 400], rpm: [5000, 5100, 5200, 5300], temperature: [40, 41, 42, 43] }
    read('ESC_TELEMETRY_1_TO_4', m)
    read('ESC_TELEMETRY_5_TO_8', m)
    read('ESC_TELEMETRY_9_TO_12', m)
    read('ESC_TELEMETRY_13_TO_16', m)
    for (const last of [4, 8, 12, 16])
      near(cs, { [`esc${last}_volt`]: 16.8, [`esc${last}_curr`]: 4, [`esc${last}_rpm`]: 5300, [`esc${last}_temp`]: 43, [`esc${last - 3}_volt`]: 16.5 })
  })
  it('the IMUs', () => {
    const { cs, read } = bind(new Rig())
    const m = { xacc: 3, yacc: 4, zacc: -1000, xgyro: 1, ygyro: 2, zgyro: 2, xmag: 2, ymag: 3, zmag: 6, temperature: 4512 }
    read('RAW_IMU', m)
    read('SCALED_IMU2', { ...m, xacc: 30 })
    read('SCALED_IMU3', { ...m, xacc: 300 })
    near(cs, { ax: 3, ax2: 30, ax3: 300, gy2: 2, mz3: 6, imu1_temp: 45.12, imu2_temp: 45.12, imu3_temp: 45.12, gyrosq: 3, magfield: 7, magfield2: 7, gyrosq3: 3 })
    near(cs, { accelsq: Math.hypot(3, 4, 1000) / 1000 })
    read('SCALED_IMU', { xacc: 9 })
    near(cs, { ax: 9 })
    read('HIGHRES_IMU', { id: 1, xacc: 7, xgyro: 8, xmag: 9, abs_pressure: 990, temperature: 21.7, pressure_alt: 55, fields_updated: 0x1 | 0x40 | 0x200 | 0x1000 })
    near(cs, { ax: 9, ax2: 7, gx2: 1, mx2: 9, press_abs: 990, press_temp: 21, altasl: 0 })
  })
  it('RAW_IMU times a simulation', () => {
    const { cs, read } = bind(new Rig())
    for (let i = 1; i < 200; i++) read('RAW_IMU', { time_usec: BigInt(i * 500_000) }, 100)
    expect(cs.speedup).toBeGreaterThan(4.9)
    expect(cs.speedup).toBeLessThan(5.001)
  })
  it('DISTANCE_SENSOR: the first that faces down is the altitude, RANGEFINDER before them all', () => {
    const { cs, read } = bind(new Rig())
    read('DISTANCE_SENSOR', { id: 1, orientation: 0, current_distance: 900 })
    expect([cs.rangefinder2, cs.sonarrange]).toEqual([900, 0])
    read('DISTANCE_SENSOR', { id: 3, orientation: 25, current_distance: 450 })
    expect([cs.rangefinder4, cs.sonarrange]).toEqual([450, 4.5])
    read('DISTANCE_SENSOR', { id: 2, orientation: 25, current_distance: 250 })
    read('DISTANCE_SENSOR', { id: 3, orientation: 25, current_distance: 460 })
    expect(cs.sonarrange).toBe(2.5)
    read('DISTANCE_SENSOR', { id: 2, orientation: 0, current_distance: 111 })
    read('DISTANCE_SENSOR', { id: 3, orientation: 25, current_distance: 460 })
    expect(cs.sonarrange).toBe(4.6)
    read('RANGEFINDER', { distance: 3, voltage: 1.5 })
    read('DISTANCE_SENSOR', { id: 0, orientation: 25, current_distance: 999 })
    expect([cs.rangefinder1, cs.sonarrange, cs.sonarvoltage]).toEqual([999, 3, 1.5])
  })
  it('terrain, pressure, airspeed, hygrometer, board', () => {
    const { cs, read } = bind(new Rig())
    read('TERRAIN_REPORT', { current_height: 12.5, terrain_height: 300, loaded: 10, pending: 2, spacing: 100 })
    near(cs, { ter_curalt: 12.5, ter_alt: 300, ter_load: 10, ter_pend: 2, ter_space: 100 })
    read('SCALED_PRESSURE', { press_abs: 1013.25, temperature: 2512, temperature_press_diff: 1800 })
    read('SCALED_PRESSURE2', { press_abs: 1012, temperature: 2400, temperature_press_diff: 1700 })
    near(cs, { press_abs: 1013.25, press_temp: 2512, airspeed1_temp: 1800, press_abs2: 1012, press_temp2: 2400, airspeed2_temp: 1700, QNH: 1013.25 })
    read('AIRSPEED', { id: 1, airspeed: 99, temperature: 100 })
    read('AIRSPEED', { id: 0, airspeed: 17, temperature: 2150 })
    near(cs, { airspeed: 17, airspeed1_temp: 21.5 })
    read('HYGROMETER_SENSOR', { id: 0, temperature: 2100, humidity: 4500 })
    read('HYGROMETER_SENSOR', { id: 1, temperature: 2200, humidity: 4600 })
    near(cs, { hygrotemp1: 2100, hygrohumi1: 4500, hygrotemp2: 2200, hygrohumi2: 4600 })
    read('HWSTATUS', { Vcc: 5012, I2Cerr: 3 })
    read('MCU_STATUS', { id: 0, MCU_temperature: 4250, MCU_voltage: 3300, MCU_voltage_min: 3250, MCU_voltage_max: 3350 })
    near(cs, { hwvoltage: 5.012, i2cerrors: 3, mcutemp: 42.5, mcuvoltage: 3.3, mcuminvolt: 3.25, mcumaxvolt: 3.35 })
    read('MEMINFO', { freemem: 100, brkval: 5 })
    expect(cs.freemem).toBe(100)
    read('MEMINFO', { freemem: 65535, freemem32: 200000 })
    expect(cs.freemem).toBe(200000)
  })
  it('EFI_STATUS of the first engine, whose fuel pressure of 0 is none', () => {
    const { cs, read } = bind(new Rig())
    read('EFI_STATUS', { ecu_index: 1, rpm: 1 })
    expect(cs.efi_rpm).toBe(0)
    read('EFI_STATUS', { ecu_index: 0, health: 1, rpm: 6500, barometric_pressure: 101, cylinder_head_temperature: 90, engine_load: 55, fuel_flow: 12 })
    near(cs, { efi_health: 1, efi_rpm: 6500, efi_baro: 101, efi_headtemp: 90, efi_load: 55, efi_fuelflow: 12, efi_fuelpressure: -1 })
    read('EFI_STATUS', { ecu_index: 0, fuel_pressure: 300 })
    expect(cs.efi_fuelpressure).toBe(300)
  })
  it('the gimbal, by angles and by quaternion', () => {
    const { cs, read } = bind(new Rig())
    read('MOUNT_STATUS', { pointing_a: -4500, pointing_b: 100, pointing_c: 9000 })
    near(cs, { campointa: -45, campointb: 1, campointc: 90 })
    const half = (deg: number) => (deg * Math.PI) / 360
    read('GIMBAL_DEVICE_ATTITUDE_STATUS', { q: [Math.cos(half(-30)), 0, Math.sin(half(-30)), 0] })
    near(cs, { campointa: -30, campointb: 0, campointc: 0 })
    read('GIMBAL_DEVICE_ATTITUDE_STATUS', { q: [Math.cos(half(-90)), 0, 0, Math.sin(half(-90))] })
    near(cs, { campointa: 0, campointc: 270 })
  })
  it('PID_TUNING keeps the slew rate of each axis', () => {
    const { cs, read } = bind(new Rig())
    read('PID_TUNING', { axis: 1, desired: 1, achieved: 2, FF: 3, P: 4, I: 5, D: 6, SRate: 7, PDmod: 8 })
    near(cs, { pidaxis: 1, piddesired: 1, pidachieved: 2, pidff: 3, pidP: 4, pidI: 5, pidD: 6, pidSRate: 7, pidPDmod: 8, pidSRateRoll: 7 })
    read('PID_TUNING', { axis: 2, SRate: 9 })
    near(cs, { pidSRateRoll: 7, pidSRatePitch: 9, pidSRate: 9 })
  })
  it('NAMED_VALUE_FLOAT takes the next free custom field, by its name in capitals', () => {
    const { rig, cs, read } = bind(new Rig())
    rig.shared.customFieldNames.set('customfield0', 'MAV_TEMP')
    read('NAMED_VALUE_FLOAT', { name: 'Flow', value: 1.5 })
    read('NAMED_VALUE_FLOAT', { name: 'temp', value: 25 })
    expect([cs.customfield0, cs.customfield1]).toEqual([25, 1.5])
    expect([...rig.shared.customFieldNames]).toEqual([['customfield0', 'MAV_TEMP'], ['customfield1', 'MAV_FLOW']])
    for (let i = 0; i < 25; i++) read('NAMED_VALUE_FLOAT', { name: `N${i}`, value: i })
    expect(rig.shared.customFieldNames.size).toBe(20)
    expect(cs.customfield19).toBe(17)
  })
})

describe('the rest', () => {
  it('AUTOPILOT_VERSION', () => {
    const { cs, read } = bind(new Rig())
    read('AUTOPILOT_VERSION', { flight_sw_version: 0x040507ff, uid: 0x1234567890abcdefn, capabilities: 0xf3ffn, uid2: [0, 63, 0, 54, ...Array<number>(14).fill(0)] })
    expect(cs.version).toEqual({ major: 4, minor: 5, build: 7, revision: 255 })
    expect(cs.uid).toBe(0x1234567890abcdefn)
    expect(cs.uid2).toMatch(/^003f00360{28}$/)
    expect(cs.capabilities).toBe(0xf3ff)
  })
  it('SYSTEM_TIME, but not past the last year there is', () => {
    const { cs, read } = bind(new Rig())
    read('SYSTEM_TIME', { time_unix_usec: BigInt(T0) * 1000n })
    expect(cs.gpstime).toBe(T0)
    read('SYSTEM_TIME', { time_unix_usec: 0xffffffffffffffffn })
    expect(cs.gpstime).toBe(T0)
  })
  it('the transponder', () => {
    const { cs, read } = bind(new Rig())
    read('UAVIONIX_ADSB_OUT_STATUS', { state: 128 | 32 | 1, fault: 64 | 16, squawk: 1200, NIC_NACp: 0xa8, boardTemp: 41, flight_id: 'N123AB' })
    expect(cs).toMatchObject({
      xpdr_es1090_tx_enabled: true, xpdr_mode_S_enabled: false, xpdr_mode_C_enabled: true, xpdr_airborne_status: false, xpdr_adsb_tx_sys_fail: true,
      xpdr_gps_no_fix: true, xpdr_gps_unavail: false, xpdr_mode_A_squawk_code: 1200, xpdr_nic: 8, xpdr_nacp: 10, xpdr_board_temperature: 41,
      xpdr_flight_id: 'N123AB', xpdr_status_pending: true,
    })
  })
  it('HIL, optical flow, generator, RPM and the state of a VTOL', () => {
    const { cs, read } = bind(new Rig())
    read('HIL_CONTROLS', { roll_ailerons: 0.5, pitch_elevator: -0.25, throttle: 1, yaw_rudder: 0 })
    near(cs, { hilch1: 5000, hilch2: -2500, hilch3: 10000, hilch4: 0 })
    read('RC_CHANNELS_SCALED', { chan1_scaled: -100, chan8_scaled: 200 })
    near(cs, { hilch1: -100, hilch8: 200 })
    read('OPTICAL_FLOW', { flow_x: 1, flow_y: 2, flow_comp_m_x: 3, flow_comp_m_y: 4, quality: 99 })
    near(cs, { opt_x: 1, opt_y: 2, opt_m_x: 3, opt_m_y: 4, opt_qua: 99 })
    read('GENERATOR_STATUS', { status: 2n, generator_speed: 7000, load_current: 20, bus_voltage: 50, runtime: 3600, time_until_maintenance: -5 })
    near(cs, { gen_status: 2, gen_speed: 7000, gen_current: 20, gen_voltage: 50, gen_runtime: 3600, gen_maint_time: -5 })
    read('RPM', { rpm1: 1000, rpm2: 2000 })
    read('AOA_SSA', { AOA: 4, SSA: -1 })
    read('AIRSPEED_AUTOCAL', { ratio: 1.9 })
    read('EXTENDED_SYS_STATE', { vtol_state: 3, landed_state: 2 })
    near(cs, { rpm1: 1000, rpm2: 2000, AOA: 4, SSA: -1, asratio: 1.9, vtol_state: 3, landed_state: 2 })
  })
})

/** The rig with its `read` free of `this`. */
function bind(rig: Rig) {
  return { rig, cs: rig.cs, read: rig.read.bind(rig) }
}
