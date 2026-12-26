/** The vehicle's sensors as SYS_STATUS reports them. TP Controls/ControlSensorsStatus.cs. */
import { MAV_SYS_STATUS_SENSOR } from '@tgcs/core/mavlink/generated/enums.ts'

const names: Readonly<Record<string, string>> = {
  '3D_GYRO': 'Gyro', '3D_ACCEL': 'Accelerometer', '3D_MAG': 'Compass', '3D_GYRO2': 'Gyro 2', '3D_ACCEL2': 'Accelerometer 2', '3D_MAG2': 'Compass 2',
  ABSOLUTE_PRESSURE: 'Barometer', DIFFERENTIAL_PRESSURE: 'Airspeed', ANGULAR_RATE_CONTROL: 'Rate Control', ATTITUDE_STABILIZATION: 'Attitude Control',
  Z_ALTITUDE_CONTROL: 'Altitude Control', XY_POSITION_CONTROL: 'Position Control', RC_RECEIVER: 'RC Receiver', PREARM_CHECK: 'Pre-arm Checks', GPS: 'GPS', AHRS: 'AHRS',
}
const pretty = (name: string) => {
  const plain = name.replace('MAV_SYS_STATUS_', '').replace(/^_+|_+$/g, '')
  return names[plain] ?? plain.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}
const sensors = Object.entries(MAV_SYS_STATUS_SENSOR).filter(([name]) => name !== 'MAV_SYS_STATUS_EXTENSION_USED').map(([name, bit]) => ({ name: pretty(name), bit }))

export interface SensorRow { name: string; enabled: boolean; present: boolean; healthy: boolean; state: 'ok' | 'bad' | 'off' | 'absent' }
/** Those present first; the health of one that isn't says nothing. */
export function sensorRows(enabled: number, present: number, health: number): SensorRow[] {
  return sensors.map(({ name, bit }): SensorRow => {
    const has = (mask: number) => (mask & bit) !== 0
    const row = { name, enabled: has(enabled), present: has(present), healthy: has(health) }
    return { ...row, state: !row.present ? 'absent' : !row.enabled ? 'off' : row.healthy ? 'ok' : 'bad' }
  }).sort((a, b) => Number(b.present) - Number(a.present))
}
