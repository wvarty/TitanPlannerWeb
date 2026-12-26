import type { LatLngAlt } from './geo.ts'

/** DateTime.MinValue in ms since 1970: a time that has not been set. */
export const MIN_DATE = -62135596800000

/** System.Version, whose parts are -1 when not given. */
export interface Version {
  major: number
  minor: number
  build: number
  revision: number
}
export const NO_VERSION: Version = Object.freeze({ major: 0, minor: 0, build: -1, revision: -1 })

/** CurrentState's plain data: TP's auto-properties and public fields, SI. Times are ms since 1970. */
export class StateFields {
  // No group
  hilch1 = 0; hilch2 = 0; hilch3 = 0; hilch4 = 0; hilch5 = 0; hilch6 = 0; hilch7 = 0; hilch8 = 0; lastautowp = -1
  rcoverridech1 = 0; rcoverridech10 = 0; rcoverridech11 = 0; rcoverridech12 = 0; rcoverridech13 = 0
  rcoverridech14 = 0; rcoverridech15 = 0; rcoverridech16 = 0; rcoverridech17 = 0; rcoverridech18 = 0
  rcoverridech2 = 0; rcoverridech3 = 0; rcoverridech4 = 0; rcoverridech5 = 0; rcoverridech6 = 0; rcoverridech7 = 0
  rcoverridech8 = 0; rcoverridech9 = 0; customfield0 = 0; customfield1 = 0; customfield2 = 0; customfield3 = 0
  customfield4 = 0; customfield5 = 0; customfield6 = 0; customfield7 = 0; customfield8 = 0; customfield9 = 0
  customfield10 = 0; customfield11 = 0; customfield12 = 0; customfield13 = 0; customfield14 = 0; customfield15 = 0
  customfield16 = 0; customfield17 = 0; customfield18 = 0; customfield19 = 0; lowairspeed = false
  lowgroundspeed = false
  /** the vehicle's clock: the last packet's time */
  datetime = MIN_DATE

  // Attitude
  roll = 0; pitch = 0; SSA = 0; AOA = 0

  // Position
  lat = 0; lng = 0; vx = 0; vy = 0; vz = 0; altoffsethome = 0; gpsstatus = 0; gpshdop = 0; gpsvdop = 0; satcount = 0
  gpsh_acc = 0; gpsv_acc = 0; gpsvel_acc = 0; gpshdg_acc = 0; gpsyaw = 0; lat2 = 0; lng2 = 0; altasl2 = 0
  gpsstatus2 = 0; gpshdop2 = 0; gpsvdop2 = 0; satcount2 = 0; groundspeed2 = 0; groundcourse2 = 0; gpsh_acc2 = 0
  gpsv_acc2 = 0; gpsvel_acc2 = 0; gpshdg_acc2 = 0; gpsyaw2 = 0; gpstime = MIN_DATE; timeSinceArmInAir = 0
  timeInAir = 0; wind_dir = 0; wind_vel = 0; TargetLocation: LatLngAlt = { lat: 0, lng: 0, alt: 0 }; posn = 0
  pose = 0; posd = 0

  // NAV
  targetairspeed = 0; nav_roll = 0; nav_pitch = 0; nav_bearing = 0; target_bearing = 0; xtrack_error = 0; wpno = 0
  mode = 'Unknown'; targetalt = 0

  // Calibration
  asratio = 0

  // Sensor
  airspeed1_temp = 0; airspeed2_temp = 0; ax = 0; ay = 0; az = 0; gx = 0; gy = 0; gz = 0; mx = 0; my = 0; mz = 0
  imu1_temp = 0; ax2 = 0; ay2 = 0; az2 = 0; gx2 = 0; gy2 = 0; gz2 = 0; mx2 = 0; my2 = 0; mz2 = 0; imu2_temp = 0
  ax3 = 0; ay3 = 0; az3 = 0; gx3 = 0; gy3 = 0; gz3 = 0; mx3 = 0; my3 = 0; mz3 = 0; imu3_temp = 0; hygrotemp1 = 0
  hygrohumi1 = 0; hygrotemp2 = 0; hygrohumi2 = 0; sonarvoltage = 0; rangefinder1 = 0; rangefinder2 = 0
  rangefinder3 = 0; rangefinder4 = 0; rangefinder5 = 0; rangefinder6 = 0; rangefinder7 = 0; rangefinder8 = 0
  rangefinder9 = 0; rangefinder10 = 0; press_abs = 0; press_temp = 0; press_abs2 = 0; press_temp2 = 0; rpm1 = 0
  rpm2 = 0

  // RadioIn
  ch1in = 0; ch2in = 0; ch3in = 0; ch4in = 0; ch5in = 0; ch6in = 0; ch7in = 0; ch8in = 0; ch9in = 0; ch10in = 0
  ch11in = 0; ch12in = 0; ch13in = 0; ch14in = 0; ch15in = 0; ch16in = 0

  // RadioOut
  ch1out = 0; ch2out = 0; ch3out = 0; ch4out = 0; ch5out = 0; ch6out = 0; ch7out = 0; ch8out = 0; ch9out = 0
  ch10out = 0; ch11out = 0; ch12out = 0; ch13out = 0; ch14out = 0; ch15out = 0; ch16out = 0; ch17out = 0; ch18out = 0
  ch19out = 0; ch20out = 0; ch21out = 0; ch22out = 0; ch23out = 0; ch24out = 0; ch25out = 0; ch26out = 0; ch27out = 0
  ch28out = 0; ch29out = 0; ch30out = 0; ch31out = 0; ch32out = 0

  // ESC
  esc1_volt = 0; esc1_curr = 0; esc1_rpm = 0; esc1_temp = 0; esc2_volt = 0; esc2_curr = 0; esc2_rpm = 0; esc2_temp = 0
  esc3_volt = 0; esc3_curr = 0; esc3_rpm = 0; esc3_temp = 0; esc4_volt = 0; esc4_curr = 0; esc4_rpm = 0; esc4_temp = 0
  esc5_volt = 0; esc5_curr = 0; esc5_rpm = 0; esc5_temp = 0; esc6_volt = 0; esc6_curr = 0; esc6_rpm = 0; esc6_temp = 0
  esc7_volt = 0; esc7_curr = 0; esc7_rpm = 0; esc7_temp = 0; esc8_volt = 0; esc8_curr = 0; esc8_rpm = 0; esc8_temp = 0
  esc9_volt = 0; esc9_curr = 0; esc9_rpm = 0; esc9_temp = 0; esc10_volt = 0; esc10_curr = 0; esc10_rpm = 0
  esc10_temp = 0; esc11_volt = 0; esc11_curr = 0; esc11_rpm = 0; esc11_temp = 0; esc12_volt = 0; esc12_curr = 0
  esc12_rpm = 0; esc12_temp = 0; esc13_volt = 0; esc13_curr = 0; esc13_rpm = 0; esc13_temp = 0; esc14_volt = 0
  esc14_curr = 0; esc14_rpm = 0; esc14_temp = 0; esc15_volt = 0; esc15_curr = 0; esc15_rpm = 0; esc15_temp = 0
  esc16_volt = 0; esc16_curr = 0; esc16_rpm = 0; esc16_temp = 0

  // Software
  failsafe = false; freemem = 0; load = 0; brklevel = 0; armed = false; landed = false; safetyactive = false
  version: Version = NO_VERSION; uid = 0n; uid2 = ''; capabilities = 0; speedup = 0; vtol_state = 0; landed_state = 0

  // Telem
  rxrssi = 0; rssi = 0; remrssi = 0; txbuffer = 0; noise = 0; remnoise = 0; rxerrors = 0; fixedp = 0
  packetdropremote = 0; linkqualitygcs = 0; rateattitude = 0; rateposition = 0; ratestatus = 0; ratesensors = 0
  raterc = 0

  // RadioLink: the MLRS_RADIO_LINK_* messages, which TP doesn't read. NaN and '' while the radio hasn't said, or says it doesn't know
  mlrs_lq_up = NaN; mlrs_lq_up_mav = NaN; mlrs_rssi_up1 = NaN; mlrs_rssi_up2 = NaN; mlrs_snr_up1 = NaN
  mlrs_snr_up2 = NaN; mlrs_lq_down = NaN; mlrs_rssi_down1 = NaN; mlrs_rssi_down2 = NaN; mlrs_snr_down1 = NaN
  mlrs_snr_down2 = NaN; mlrs_antenna_rx = NaN; mlrs_antenna_tx = NaN; mlrs_frequency1 = NaN
  mlrs_frequency2 = NaN; mlrs_type = NaN; mlrs_power_tx = NaN; mlrs_power_rx = NaN; mlrs_rate_up = NaN
  mlrs_rate_down = NaN; mlrs_serial_up = NaN; mlrs_serial_down = NaN; mlrs_sensitivity_up = NaN
  mlrs_sensitivity_down = NaN
  mlrs_mode = ''; mlrs_band = ''

  // Other
  messageHighSeverity = 0; timesincelastshot = 0

  // Battery
  battery_voltage3 = 0; battery_voltage4 = 0; battery_voltage5 = 0; battery_voltage6 = 0; battery_voltage7 = 0
  battery_voltage8 = 0; battery_voltage9 = 0; battery_remaining2 = 0; battery_remaining3 = 0; battery_remaining4 = 0
  battery_remaining5 = 0; battery_remaining6 = 0; battery_remaining7 = 0; battery_remaining8 = 0
  battery_remaining9 = 0; current3 = 0; current4 = 0; current5 = 0; current6 = 0; current7 = 0; current8 = 0
  current9 = 0; battery_usedwh = 0; battery_usedmah = 0; battery_cell1 = 0; battery_cell2 = 0; battery_cell3 = 0
  battery_cell4 = 0; battery_cell5 = 0; battery_cell6 = 0; battery_cell7 = 0; battery_cell8 = 0; battery_cell9 = 0
  battery_cell10 = 0; battery_cell11 = 0; battery_cell12 = 0; battery_cell13 = 0; battery_cell14 = 0; battery_temp = 0
  battery_temp2 = 0; battery_temp3 = 0; battery_temp4 = 0; battery_temp5 = 0; battery_temp6 = 0; battery_temp7 = 0
  battery_temp8 = 0; battery_temp9 = 0; battery_remainmin = 0; battery_remainmin2 = 0; battery_remainmin3 = 0
  battery_remainmin4 = 0; battery_remainmin5 = 0; battery_remainmin6 = 0; battery_remainmin7 = 0
  battery_remainmin8 = 0; battery_remainmin9 = 0; battery_usedmah2 = 0; battery_usedmah3 = 0; battery_usedmah4 = 0
  battery_usedmah5 = 0; battery_usedmah6 = 0; battery_usedmah7 = 0; battery_usedmah8 = 0; battery_usedmah9 = 0

  // Hardware
  errors_count1 = 0; errors_count2 = 0; errors_count3 = 0; errors_count4 = 0; hwvoltage = 0; boardvoltage = 0
  servovoltage = 0; voltageflag = 0; i2cerrors = 0

  // Mount
  campointa = 0; campointb = 0; campointc = 0; GimbalPoint: LatLngAlt | null = null

  // Terrain
  terrainactive = false; ter_load = 0; ter_pend = 0; ter_space = 0

  // Flow
  opt_m_x = 0; opt_m_y = 0; opt_x = 0; opt_y = 0; opt_qua = 0

  // EKF
  ekfstatus = 0; ekfflags = 0; ekfvelv = 0; ekfcompv = 0; ekfposhor = 0; ekfposvert = 0; ekfteralt = 0
  ekfposhoracc = 0; ekfposvertacc = 0

  // PID
  pidff = 0; pidP = 0; pidI = 0; pidD = 0; pidaxis = 0; piddesired = 0; pidachieved = 0; pidSRate = 0; pidPDmod = 0
  pidSRateRoll = 0; pidSRatePitch = 0; pidSRateYaw = 0; pidSRateAccZ = 0; pidSRateSteer = 0; pidSRateLanding = 0

  // Vibe
  vibeclip0 = 0; vibeclip1 = 0; vibeclip2 = 0; vibex = 0; vibey = 0; vibez = 0

  // Generator
  gen_status = 0; gen_speed = 0; gen_current = 0; gen_voltage = 0; gen_runtime = 0; gen_maint_time = 0

  // EFI
  efi_baro = 0; efi_headtemp = 0; efi_load = 0; efi_health = 0; efi_exhasttemp = 0; efi_intaketemp = 0; efi_rpm = 0
  efi_fuelflow = 0; efi_fuelconsumed = 0; efi_fuelpressure = 0

  // Transponder Status
  xpdr_es1090_tx_enabled = false; xpdr_mode_S_enabled = false; xpdr_mode_C_enabled = false
  xpdr_mode_A_enabled = false; xpdr_ident_active = false; xpdr_x_bit_status = false
  xpdr_interrogated_since_last = false; xpdr_airborne_status = false; xpdr_mode_A_squawk_code = 0; xpdr_nic = 0
  xpdr_nacp = 0; xpdr_board_temperature = 0; xpdr_maint_req = false; xpdr_adsb_tx_sys_fail = false
  xpdr_gps_unavail = false; xpdr_gps_no_fix = false; xpdr_status_unavail = false; xpdr_status_pending = false
  xpdr_flight_id = ''

  // AHRS2
  ahrs2_roll = 0; ahrs2_pitch = 0; ahrs2_yaw = 0; ahrs2_alt = 0; ahrs2_lat = 0; ahrs2_lng = 0

  // MCU
  mcumaxvolt = 0; mcuminvolt = 0; mcuvoltage = 0; mcutemp = 0

  // Fence
  fenceb_count = 0; fenceb_status = 0; fenceb_type = 0
}
