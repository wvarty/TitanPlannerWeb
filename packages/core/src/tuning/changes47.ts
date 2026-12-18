/** What Copter and quadplane parameters became in 4.7. TP ExtLibs/Utilities/ParamChanges47.cs. */
/** what changed: the old name and the new, in turn */
const CHANGES: Readonly<Record<string, string>> = {
  'select which checks to disable':
    'ARMING_CHECK ARMING_SKIPCHK',
  'units changed from cd to deg':
    'ANGLE_MAX ATC_ANGLE_MAX, PHLD_BRAKE_ANGLE PHLD_BRK_ANGLE, Q_ANGLE_MAX Q_A_ANGLE_MAX',
  'units changed from cdeg/s/s to deg/s/s':
    'ATC_ACCEL_R_MAX ATC_ACC_R_MAX, ATC_ACCEL_P_MAX ATC_ACC_P_MAX, ATC_ACCEL_Y_MAX ATC_ACC_Y_MAX, Q_A_ACCEL_R_MAX Q_A_ACC_R_MAX, Q_A_ACCEL_P_MAX Q_A_ACC_P_MAX, Q_A_ACCEL_Y_MAX Q_A_ACC_Y_MAX',
  'units changed from cdeg/s to deg/s':
    'ATC_SLEW_YAW ATC_RATE_WPY_MAX, Q_A_SLEW_YAW Q_A_RATE_WPY_MAX',
  'units changed from cm to m':
    'CIRCLE_RADIUS CIRCLE_RADIUS_M, LAND_ALT_LOW LAND_ALT_LOW_M, PILOT_TKOFF_ALT PILOT_TKO_ALT_M, RTL_ALT RTL_ALT_M, RTL_ALT_FINAL RTL_ALT_FINAL_M, RTL_CLIMB_MIN RTL_CLIMB_MIN_M, WPNAV_RADIUS WP_RADIUS_M, Q_WP_RADIUS Q_WP_RADIUS_M',
  'units changed from cm/s to m/s':
    'LAND_SPEED LAND_SPD_MS, LAND_SPEED_HIGH LAND_SPD_HIGH_MS, LOIT_SPEED LOIT_SPEED_MS, PILOT_SPEED_UP PILOT_SPD_UP, PILOT_SPEED_DN PILOT_SPD_DN, RTL_SPEED RTL_SPEED_MS, WPNAV_SPEED WP_SPD, WPNAV_SPEED_DN WP_SPD_DN, WPNAV_SPEED_UP WP_SPD_UP, Q_LOIT_SPEED Q_LOIT_SPEED_MS, Q_WP_SPEED Q_WP_SPD, Q_WP_SPEED_DN Q_WP_SPD_DN, Q_WP_SPEED_UP Q_WP_SPD_UP',
  'units changed from cm/s/s to m/s/s':
    'LOIT_ACC_MAX LOIT_ACC_MAX_M, LOIT_BRK_ACCEL LOIT_BRK_ACC_M, PILOT_ACCEL_Z PILOT_ACC_Z, WPNAV_ACCEL WP_ACC, WPNAV_ACCEL_C WP_ACC_CNR, WPNAV_ACCEL_Z WP_ACC_Z, Q_LOIT_ACC_MAX Q_LOIT_ACC_MAX_M, Q_LOIT_BRK_ACCEL Q_LOIT_BRK_ACC_M, Q_WP_ACCEL Q_WP_ACC, Q_WP_ACCEL_C Q_WP_ACC_CNR, Q_WP_ACCEL_Z Q_WP_ACC_Z',
  'units changed from cm/s/s/s to m/s/s/s':
    'LOIT_BRK_JERK LOIT_BRK_JRK_M, Q_LOIT_BRK_JERK Q_LOIT_BRK_JRK_M',
  'no scaling change, name only':
    'PHLD_BRAKE_RATE PHLD_BRK_RATE, PSC_VELXY_P PSC_NE_VEL_P, PSC_VELXY_I PSC_NE_VEL_I, PSC_VELXY_D PSC_NE_VEL_D, PSC_VELXY_FILT PSC_NE_VEL_FILT, PSC_VELXY_FF PSC_NE_VEL_FF, PSC_VELXY_FLTE PSC_NE_VEL_FLTE, PSC_VELXY_FLTD PSC_NE_VEL_FLTD, PSC_VELZ_P PSC_D_VEL_P, PSC_VELZ_I PSC_D_VEL_I, PSC_VELZ_D PSC_D_VEL_D, PSC_VELZ_FILT PSC_D_VEL_FILT, PSC_VELZ_FF PSC_D_VEL_FF, PSC_VELZ_FLTE PSC_D_VEL_FLTE, PSC_VELZ_FLTD PSC_D_VEL_FLTD, PSC_ACCZ_FILT PSC_D_ACC_FILT, PSC_ACCZ_FF PSC_D_ACC_FF, PSC_ACCZ_FLTE PSC_D_ACC_FLTE, PSC_ACCZ_FLTD PSC_D_ACC_FLTD, Q_P_VELXY_P Q_P_NE_VEL_P, Q_P_VELXY_I Q_P_NE_VEL_I, Q_P_VELXY_D Q_P_NE_VEL_D, Q_P_VELXY_FILT Q_P_NE_VEL_FILT, Q_P_VELXY_FF Q_P_NE_VEL_FF, Q_P_VELXY_FLTE Q_P_NE_VEL_FLTE, Q_P_VELXY_FLTD Q_P_NE_VEL_FLTD, Q_P_VELZ_P Q_P_D_VEL_P, Q_P_VELZ_I Q_P_D_VEL_I, Q_P_VELZ_D Q_P_D_VEL_D, Q_P_VELZ_FILT Q_P_D_VEL_FILT, Q_P_VELZ_FF Q_P_D_VEL_FF, Q_P_VELZ_FLTE Q_P_D_VEL_FLTE, Q_P_VELZ_FLTD Q_P_D_VEL_FLTD, Q_P_ACCZ_FILT Q_P_D_ACC_FILT, Q_P_ACCZ_FF Q_P_D_ACC_FF, Q_P_ACCZ_FLTE Q_P_D_ACC_FLTE, Q_P_ACCZ_FLTD Q_P_D_ACC_FLTD',
  'value is now 100x smaller':
    'PSC_VELXY_IMAX PSC_NE_VEL_IMAX, PSC_VELZ_IMAX PSC_D_VEL_IMAX, Q_P_VELXY_IMAX Q_P_NE_VEL_IMAX, Q_P_VELZ_IMAX Q_P_D_VEL_IMAX',
  'value is now 10x smaller':
    'PSC_ACCZ_P PSC_D_ACC_P, PSC_ACCZ_I PSC_D_ACC_I, PSC_ACCZ_D PSC_D_ACC_D, Q_P_ACCZ_P Q_P_D_ACC_P, Q_P_ACCZ_I Q_P_D_ACC_I, Q_P_ACCZ_D Q_P_D_ACC_D',
  'value is now 1000x smaller':
    'PSC_ACCZ_IMAX PSC_D_ACC_IMAX, Q_P_ACCZ_IMAX Q_P_D_ACC_IMAX',
}
const byNew = new Map<string, { old: string; what: string }>()
const byOld = new Map<string, string>()
for (const [what, pairs] of Object.entries(CHANGES))
  for (const pair of pairs.split(', ')) {
    const [old, now] = pair.split(' ') as [string, string]
    byNew.set(now, { old, what })
    byOld.set(old, now)
  }

/** TP changedByOldParam */
export const changedByOldParam = (old: string): string | undefined => byOld.get(old)
/** "ATC_ACCEL_R_MAX \u2192 ATC_ACC_R_MAX: units changed from cdeg/s/s to deg/s/s". TP changedByNewParamWarning */
export function changedByNewParamWarning(now: string): string | undefined {
  const c = byNew.get(now)
  return c && `${c.old} \u2192 ${now}: ${c.what}`
}
/**
 * What to say as a field is come to: nothing where the vehicle is older than 4.7, or the parameter only has another name.
 * `version`: as the vehicle tells it, "ArduCopter V4.7.0 (1a2b3c4d)". TP ConfigArducopter.cs OnEnter_NumUpDown.
 */
export function newIn47(name: string, version: string): string | undefined {
  const v = /(\d+)\.(\d+)/.exec(version)
  if (!v || Number(v[1]) < 4 || (Number(v[1]) === 4 && Number(v[2]) < 7)) return undefined
  const what = byNew.get(name)?.what
  return what === undefined || what.endsWith('name only') ? undefined : `New in 4.7: ${what}`
}
