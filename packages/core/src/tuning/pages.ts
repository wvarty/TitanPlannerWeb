/**
 * The tuning pages: each card's rows, with every name their parameter has had in ArduPilot. The first the vehicle has is
 * shown, and a row or card with none is not. TP ConfigArduplane.cs, ConfigArducopter.cs, ConfigArdurover.cs, ConfigAteryx.cs.
 */

/** Newest last or first, as TP has them; with a scale, the parameter is the number shown times it. */
export type RowNames = readonly (string | readonly [name: string, scale: number])[]
export interface TuningRow {
  readonly label: string
  readonly names: RowNames
  /** where the documentation has none */
  readonly unit?: string
  readonly min?: number
  readonly max?: number
  readonly step?: number
  /** one of a list or a set of bits, also where the parameter's type or range doesn't tell */
  readonly choice?: boolean
  /** a tick: what the parameter is when it is on and off, for each of the names */
  readonly tick?: readonly (readonly [on: number, off: number])[]
}
export interface TuningCard {
  readonly title: string
  readonly rows: readonly TuningRow[]
  /** the axis that follows the other while pitch and roll are locked */
  readonly axis?: 'roll' | 'pitch'
}
export interface TuningPage {
  readonly id: 'plane' | 'copter' | 'rover' | 'ateryx' | 'tracker'
  readonly cards: readonly TuningCard[]
  /** it has the pitch and roll lock */
  readonly lock?: boolean
}

type More = Omit<TuningRow, 'label' | 'names'>
const row = (label: string, names: string | RowNames, more?: More): TuningRow => ({ label, names: typeof names === 'string' ? [names] : names, ...more })
const pid = (names: (gain: string) => RowNames, more?: More): TuningRow[] => ['P', 'I', 'D'].map((g) => row(g, names(g), more))

// ---- plane ----

const oldPid = (title: string, name: string): TuningCard =>
  ({ title, rows: [...pid((g) => [`${name}_${g}`]), row('I max', [[`${name}_IMAX`, 100]])] })
const planeAxis = (title: string, old: string, now: string): TuningCard =>
  ({ title, rows: [...pid((g) => [`${old}_${g}`, `${now}_${g}`]), row('I max', [[`${old}_IMAX`, 100], `${now}_IMAX`])] })

export const PLANE: TuningPage = {
  id: 'plane',
  cards: [
    planeAxis('Roll PID', 'RLL2SRV', 'RLL_RATE'),
    planeAxis('Pitch PID', 'PTCH2SRV', 'PTCH_RATE'),
    { title: 'Yaw', rows: [
      row('Turn coordination', 'YAW2SRV_RLL'), row('Integral', 'YAW2SRV_INT'), row('Damping', 'YAW2SRV_DAMP'), row('Integral max', [['YAW2SRV_IMAX', 100]]),
    ] },
    { title: 'Turns (L1)', rows: [row('Period', 'NAVL1_PERIOD'), row('Damping', 'NAVL1_DAMPING')] },
    { title: 'Climb and descent (TECS)', rows: [
      row('Climb max', 'TECS_CLMB_MAX', { unit: 'm/s' }), row('Sink min', 'TECS_SINK_MIN', { unit: 'm/s' }), row('Sink max', 'TECS_SINK_MAX', { unit: 'm/s' }),
      row('Pitch damping', 'TECS_PTCH_DAMP'), row('Time constant', 'TECS_TIME_CONST', { unit: 's' }),
    ] },
    // the centidegree and cm/s names of firmware before 4.5 are ours: TP shows no row for them there
    { title: 'Navigation angles', rows: [
      row('Bank max', ['ROLL_LIMIT_DEG', ['LIM_ROLL_CD', 100]], { unit: 'deg', step: 1 }),
      row('Pitch max', ['PTCH_LIM_MAX_DEG', ['LIM_PITCH_MAX', 100]], { unit: 'deg', step: 1 }),
      row('Pitch min', ['PTCH_LIM_MIN_DEG', ['LIM_PITCH_MIN', 100]], { unit: 'deg', step: 1 }),
      row('Pitch trim', ['PTCH_TRIM_DEG', ['TRIM_PITCH_CD', 100]], { unit: 'deg', min: -45, max: 45, step: 0.1 }),
    ] },
    { title: 'Airspeed', rows: [
      row('Cruise', ['AIRSPEED_CRUISE', ['TRIM_ARSPD_CM', 100]], { unit: 'm/s', step: 1 }),
      row('Min', ['AIRSPEED_MIN', 'ARSPD_FBW_MIN'], { unit: 'm/s', step: 1 }), row('Max', ['AIRSPEED_MAX', 'ARSPD_FBW_MAX'], { unit: 'm/s', step: 1 }),
      row('Sensor ratio', 'ARSPD_RATIO', { min: 0, max: 2.5, step: 0.005 }),
    ] },
    { title: 'Throttle', rows: [row('Cruise', 'TRIM_THROTTLE'), row('Min', 'THR_MIN'), row('Max', 'THR_MAX'), row('Slew rate', 'THR_SLEWRATE')] },
    { title: 'Mixing', rows: [row('Throttle to pitch', ['KFF_THR2PTCH', 'KFF_PTCH2THR']), row('Rudder mix', 'KFF_RDDRMIX')] },
    oldPid('Pitch from airspeed PID', 'ARSP2PTCH'),
    oldPid('Pitch from altitude PID', 'ALT2PTCH'),
    oldPid('Throttle from energy PID', 'ENRGY2THR'),
  ],
}

// ---- copter, and a plane that can hover ----

const both = (name: string): string[] => [`ATC_${name}`, `Q_A_${name}`]
/** A position controller's gain, by the names it has had: PSC_ and, since 4.7, PSC_NE_ or PSC_D_; a plane's are Q_P_. */
const psc = (old: readonly string[], was: string, now: string, gain: string): string[] =>
  [...old.map((o) => `${o}_${gain}`), `PSC_${was}_${gain}`, `Q_P_${was}_${gain}`, `PSC_${now}_${gain}`, `Q_P_${now}_${gain}`]
/** The I max of one: shown in tenths up to 4.6, as TP has it. */
const pscMax = (old: readonly string[], was: string, now: string): TuningRow => row('I max', [
  `PSC_${now}_IMAX`, `Q_P_${now}_IMAX`, ...[...old.map((o) => `${o}_IMAX`), `PSC_${was}_IMAX`, `Q_P_${was}_IMAX`].map((n) => [n, 10] as const),
])

const stabilize = (title: string, axis: string, letter: string, of?: TuningCard['axis']): TuningCard => ({
  title, ...(of && { axis: of }),
  rows: [
    row('P', [`STB_${axis}_P`, ...both(`ANG_${axis}_P`)], { step: 0.001 }),
    row('Max acceleration', [...both(`ACCEL_${letter}_MAX`), ...both(`ACC_${letter}_MAX`)]),
  ],
})
const rate = (title: string, axis: string, of?: TuningCard['axis']): TuningCard => ({
  title, ...(of && { axis: of }),
  rows: [
    ...['P', 'I', 'D'].map((g) => row(g, [`RATE_${axis}_${g}`, ...both(`RAT_${axis}_${g}`)], { step: g === 'D' ? 0.0001 : 0.001 })),
    row('I max', [...both(`RAT_${axis}_IMAX`), [`RATE_${axis}_IMAX`, 10]], { step: 0.01 }),
    row('Error filter', [`RATE_${axis}_FILT`, `ATC_RAT_${axis}_FILT`, ...both(`RAT_${axis}_FLTE`)]),
    row('D filter', both(`RAT_${axis}_FLTD`)), row('Target filter', both(`RAT_${axis}_FLTT`)),
  ],
})
const wp = (label: string, was: string, now: string): TuningRow => row(label, [`WPNAV_${was}`, `Q_WP_${was}`, `WP_${now}`, `Q_WP_${now}`])
const notch = (kind: string, rows: readonly [string, string, boolean?][]): TuningRow[] =>
  rows.map(([label, name, choice]) => row(label, `INS_${kind}_${name}`, choice ? { choice } : { step: 1 }))

export const COPTER: TuningPage = {
  id: 'copter', lock: true,
  cards: [
    stabilize('Stabilize roll (error to rate)', 'RLL', 'R', 'roll'),
    stabilize('Stabilize pitch (error to rate)', 'PIT', 'P', 'pitch'),
    stabilize('Stabilize yaw (error to rate)', 'YAW', 'Y'),
    { title: 'Position XY (distance to speed)', rows: [
      row('P', psc(['HLD_LAT', 'POS_XY'], 'POSXY', 'NE_POS', 'P'), { step: 0.001 }), row('Input time constant', both('INPUT_TC'), { step: 0.001 }),
    ] },
    rate('Rate roll', 'RLL', 'roll'), rate('Rate pitch', 'PIT', 'pitch'), rate('Rate yaw', 'YAW'),
    { title: 'Velocity XY (speed to accel)', rows: [
      ...pid((g) => psc(g === 'D' ? ['LOITER_LAT'] : ['LOITER_LAT', 'VEL_XY'], 'VELXY', 'NE_VEL', g), { step: 0.001 }), pscMax(['LOITER_LAT', 'VEL_XY'], 'VELXY', 'NE_VEL'),
    ] },
    { title: 'Throttle accel (accel to motor)', rows: [
      ...pid((g) => psc(['THR_ACCEL', 'ACCEL_Z'], 'ACCZ', 'D_ACC', g), { step: 0.001 }), pscMax(['THR_ACCEL', 'ACCEL_Z'], 'ACCZ', 'D_ACC'),
    ] },
    { title: 'Throttle rate (climb to accel)', rows: [row('P', psc(['THR_RATE', 'VEL_Z'], 'VELZ', 'D_VEL', 'P'), { step: 0.001 })] },
    { title: 'Altitude hold (height to climb)', rows: [row('P', psc(['THR_ALT', 'POS_Z'], 'POSZ', 'D_POS', 'P'), { step: 0.001 })] },
    { title: 'Waypoints', rows: [
      wp('Speed', 'SPEED', 'SPD'), wp('Radius', 'RADIUS', 'RADIUS_M'), wp('Climb speed', 'SPEED_UP', 'SPD_UP'), wp('Descent speed', 'SPEED_DN', 'SPD_DN'),
      row('Loiter speed', ['WPNAV_LOIT_SPEED', 'LOIT_SPEED', 'Q_LOIT_SPEED', 'LOIT_SPEED_MS', 'Q_LOIT_SPEED_MS']),
    ] },
    { title: 'Transmitter tuning', rows: [
      row('Tunes', 'TUNE', { choice: true }),
      row('Min', ['TUNE_LOW', 'TUNE_MIN'], { min: 0, max: 10000, step: 0.01 }), row('Max', ['TUNE_HIGH', 'TUNE_MAX'], { min: 0, max: 10000, step: 0.01 }),
    ] },
    { title: 'RC options', rows: [6, 7, 8, 9, 10].map((n) => row(`RC${n}`, [`CH${n}_OPT`, `CH${n}_OPTION`, `RC${n}_OPTION`], { choice: true })) },
    { title: 'Basic filters', rows: [row('Gyro', 'INS_GYRO_FILTER'), row('Accel', 'INS_ACCEL_FILTER')] },
    { title: 'Harmonic notch filter', rows: notch('HNTCH', [
      ['Enabled', 'ENABLE', true], ['Mode', 'MODE', true], ['Reference', 'REF'], ['Frequency', 'FREQ'], ['Bandwidth', 'BW'], ['Attenuation', 'ATT'],
      ['Harmonics', 'HMNCS', true], ['Options', 'OPTS', true],
    ]).map((r) => (r.label === 'Reference' ? { ...r, step: 0.01 } : r)) },
    { title: 'Static notch filter', rows: notch('NOTCH', [['Enabled', 'ENABLE', true], ['Frequency', 'FREQ'], ['Bandwidth', 'BW'], ['Attenuation', 'ATT']]) },
    { title: 'Filter logs', rows: [row('IMUs', 'INS_LOG_BAT_MASK', { choice: true }), row('Options', 'INS_LOG_BAT_OPT', { choice: true })] },
  ],
}

// ---- rover ----

const tenth = { step: 0.1 }
export const ROVER: TuningPage = {
  id: 'rover',
  cards: [
    { title: 'Steering rate', rows: [
      ...pid((g) => [`STEER2SRV_${g}`, `ATC_STR_RAT_${g}`], { step: 0.01 }), row('I max', ['STEER2SRV_IMAX', 'ATC_STR_RAT_IMAX'], tenth),
      row('Feed forward', 'ATC_STR_RAT_FF', { min: 0, max: 100, step: 0.1 }),
    ] },
    { title: 'Speed and throttle', rows: [
      ...pid((g) => [`SPEED2THR_${g}`, `ATC_SPEED_${g}`], { step: 0.01 }), row('I max', ['SPEED2THR_IMAX', 'ATC_SPEED_IMAX'], tenth),
      row('Max acceleration', 'ATC_ACCEL_MAX', tenth), row('Brake', 'ATC_BRAKE', { choice: true }),
      row('Cruise speed', 'CRUISE_SPEED', tenth), row('Cruise throttle', 'CRUISE_THROTTLE', { step: 1 }),
    ] },
    { title: 'Navigation', rows: [
      row('Waypoint speed', 'WP_SPEED', { min: 0, max: 100, step: 0.1 }), row('Waypoint radius', 'WP_RADIUS', tenth), row('Waypoint overshoot', 'WP_OVERSHOOT', tenth),
      row('Turn G max', ['TURN_MAX_G', 'ATC_TURN_MAX_G'], tenth), row('Turn period (L1)', 'NAVL1_PERIOD', { step: 1 }), row('Turn damping (L1)', 'NAVL1_DAMPING', { step: 0.05 }),
    ] },
    { title: 'Steering mode', rows: [row('Turn radius', 'TURN_RADIUS', tenth)] },
    { title: 'Avoidance', rows: [
      row('Trigger distance', ['SONAR_TRIGGER_CM', 'RNGFND_TRIGGR_CM'], { unit: 'cm', step: 1 }), row('Turn angle', ['SONAR_TURN_ANGLE', 'RNGFND_TURN_ANGL'], { step: 1 }),
      row('Turn time', ['SONAR_TURN_TIME', 'RNGFND_TURN_TIME'], tenth), row('Sonar debounce', ['SONAR_DEBOUNCE', 'RNGFND_DEBOUNCE'], { step: 1 }),
    ] },
    { title: 'Throttle and motors', rows: [
      row('Motor type', 'MOT_PWM_TYPE', { choice: true }), row('Throttle min', ['THR_MIN', 'MOT_THR_MIN'], { unit: '%', step: 1 }), row('Throttle max', ['THR_MAX', 'MOT_THR_MAX'], { unit: '%', step: 1 }),
    ] },
    { title: 'RC options', rows: [7, 8, 9, 10].map((n) => row(`RC${n}`, [`CH${n}_OPTION`, `RC${n}_OPTION`], { choice: true })) },
  ],
}

// ---- Ateryx ----

const wide = { min: -9000, max: 9000 }
const gain = (label: string, name: string): TuningRow => row(label, name, { ...wide, step: 0.001 })
const whole = (label: string, name: string, unit?: string): TuningRow => row(label, name, { ...wide, step: 1, ...(unit && { unit }) })
const ateryx = (title: string, name: string, extra: TuningRow[] = []): TuningCard =>
  ({ title, rows: [...pid((g) => [`${name}_K${g}`], { ...wide, step: 0.001 }), gain('Effort Lim', `${name}_LIM`), gain('Int Lim', `${name}_INT_LIM`), ...extra] })
const servo = (title: string, name: string): TuningCard => ({ title, rows: [
  gain('P', `${name}_KP`), gain('I', `${name}_KI`), gain('D', `${name}_RATE_KP`), gain('Effort Lim', `${name}_LIM`), gain('Int Lim', `${name}_INT_LIM`),
] })
/** No documentation describes these: the ranges and steps are the page's own. */
export const ATERYX: TuningPage = {
  id: 'ateryx',
  cards: [
    servo('Servo Roll Pid', 'ROLL'), servo('Servo Pitch Pid', 'PITCH'),
    { title: 'Servo Yaw Pid', rows: [gain('P', 'YAW_RATE_KP'), gain('Yaw Rate Limit', 'YAW_RATE_LIM')] },
    ateryx('Energy Height', 'EH', [gain('EH Range', 'EH_RANGE')]), ateryx('Heading to Roll', 'HDG'), ateryx('Airspeed to Pitch', 'ARSPD'),
    { title: 'Throttle 0-100%', rows: [whole('Cruise', 'TRIM_THROTTLE', '%'), whole('Min', 'THR_MIN', '%'), whole('Max', 'THR_MAX', '%'), whole('FS Value', 'THR_FS_VALUE')] },
    { title: 'Track and Orbit', rows: [gain('Track Gain', 'XTRACK_GAIN'), gain('Entry Angle', 'ENTRY_ANGLE'), gain('Orbit Gain', 'ORBIT_GAIN'), gain('Default Radius', 'LOITER_RD')] },
    { title: 'Navigation Angles', rows: [whole('Bank Max', 'ROLL_U_LIM'), whole('Bank Min', 'ROLL_L_LIM'), whole('Pitch Max', 'PITCH_U_LIM'), whole('Pitch Min', 'PITCH_L_LIM')] },
    { title: 'Airspeed', rows: [whole('Cruise', 'CRUISE_ARSPD', 'm/s'), whole('Min Airspeed', 'ARSPD_L_LIM', 'm/s'), whole('Max Airspeed', 'ARSPD_U_LIM', 'm/s')] },
    { title: 'Altimeter Settings', rows: [gain('Field Elev', 'FLD_ELEV'), row('Pressure', 'FLD_ATM_PRESS', { ...wide, step: 0.001, unit: 'inHg' })] },
    { title: 'Take Off / Landing', rows: [gain('Min TO Pitch', 'T_OFF_PITCH'), gain('Approach Speed', 'LND_APCH_SPD')] },
    { title: 'Roll to Elev', rows: [gain('Roll to Elev', 'ROLL_TO_ELEV')] },
  ],
}

// ---- antenna tracker ----

/** The output a servo of the tracker is on: the one with its function (SERVO5_FUNCTION = 71), or where it has been from the start. */
export function trackerOutput(servo: 'yaw' | 'pitch', value: (name: string) => number | undefined): number {
  const [function_, usual] = servo === 'yaw' ? [71, 1] : [72, 2]
  for (let n = 1; n <= 32; n++) if (value(`SERVO${n}_FUNCTION`) === function_) return n
  return usual
}
/** TP ConfigAntennaTracker.cs. Newer firmware has a servo's limits with the output it is on; RC1_ and RC2_ are the radio's there. */
export function trackerPage(value: (name: string) => number | undefined): TuningPage {
  const pulse = { min: 900, max: 2200, step: 1, unit: 'PWM' }
  const limits = (servo: 'yaw' | 'pitch', rc: number): TuningRow[] => {
    const on = `SERVO${trackerOutput(servo, value)}`
    return [
      row('Type', `SERVO_${servo.toUpperCase()}_TYPE`, { choice: true }),
      row('Minimum', [`${on}_MIN`, `RC${rc}_MIN`], pulse), row('Maximum', [`${on}_MAX`, `RC${rc}_MAX`], pulse), row('Neutral', [`${on}_TRIM`, `RC${rc}_TRIM`], pulse),
      row('Reverse', [`${on}_REVERSED`, `RC${rc}_REV`], { tick: [[1, 0], [-1, 1]] }),
    ]
  }
  const gains = (name: string, slew: string): TuningRow[] => [
    ...pid((g) => [`${name}_${g}`], { min: 0, max: 100, step: 0.01 }), row('I max', `${name}_IMAX`, { min: 0, max: 100, step: 1 }),
    row('Time for the full range', slew, { min: 0, max: 100, step: 0.1, unit: 's' }),
  ]
  const angle = { min: -90, max: 90, step: 1, unit: 'deg' }
  return { id: 'tracker', cards: [
    { title: 'Yaw servo', rows: [...limits('yaw', 1), row('Range of movement', 'YAW_RANGE', { min: 0, max: 360, step: 1, unit: 'deg' })] },
    { title: 'Pitch servo', rows: [...limits('pitch', 2), row('Lowest angle', 'PITCH_MIN', angle), row('Highest angle', 'PITCH_MAX', angle)] },
    { title: 'Yaw gains', rows: gains('YAW2SRV', 'YAW_SLEW_TIME') },
    { title: 'Pitch gains', rows: gains('PITCH2SRV', 'PITCH_SLEW_TIME') },
    { title: 'Tracker', rows: [row('Board orientation', 'AHRS_ORIENTATION', { choice: true }), row('Altitude source', 'ALT_SOURCE', { choice: true })] },
  ] }
}
/** The pulse of a servo test: `at` from 0 to 1 between its ends, the other way round for a reversed one. TP TestPulse. */
export const testPulse = (at: number, min: number, max: number, reversed: boolean): number => Math.round(min + (reversed ? 1 - at : at) * (max - min))

/** Every name a page can ask a vehicle for. */
export const namesOf = (page: TuningPage): string[] =>
  [...new Set(page.cards.flatMap((c) => c.rows.flatMap((r) => r.names.map((n) => (typeof n === 'string' ? n : n[0])))))]
