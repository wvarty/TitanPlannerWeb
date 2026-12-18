/** A device ID in words: which sensor it is of, what that is and where it is connected. TP Utilities/DeviceIdText.cs, ExtLibs/Utilities/Device.cs. */

/** In the order they are listed; a name without a number is the first. */
const SENSORS: readonly (readonly [RegExp, string])[] = [
  [/^INS(\d*)_ACC(\d*)_ID$/, 'Accelerometer'], [/^INS(\d*)_GYR(\d*)_ID$/, 'Gyro'], [/^COMPASS(\d*)_DEV_ID(\d*)$/, 'Compass'],
  [/^COMPASS_PRIO(\d)_ID$/, 'Compass priority'], [/^BARO(\d*)_DEVID$/, 'Barometer'], [/^ARSPD(\d*)_DEVID$/, 'Airspeed sensor'],
  [/^MNT(\d*)_DEVID$/, 'Gimbal'], [/^MAV(\d*)_DEVID$/, 'MAVLink channel'],
]
/** One there is no name for, such as PX4's. The simulator's are what it makes up, not found by the vehicle. */
const OTHER = /^(?!SIM_).*_DEV_?ID\d*$|^CAL_(ACC|GYRO|MAG|BARO)\d_ID$/

/** The sensor a parameter has the ID of, and a number to list them by; undefined for a parameter that has no device's ID. */
export function sensorOf(param: string): { name: string; place: number } | undefined {
  for (const [i, [pattern, sensor]] of SENSORS.entries()) {
    const m = pattern.exec(param)
    if (!m) continue
    const number = m.slice(1).find((g) => g)
    // most vehicles have one airspeed sensor
    return { name: sensor + (number === undefined && sensor === 'Airspeed sensor' ? '' : ` ${number ?? 1}`), place: i * 100 + Number(number ?? 1) }
  }
  return OTHER.test(param) ? { name: param, place: SENSORS.length * 100 } : undefined
}

/** https://github.com/ArduPilot/ardupilot/blob/master/Tools/scripts/decode_devid.py */
export function decodeDeviceId(id: number): { bus: number; type: number; address: number; device: number } {
  const d = id >>> 0
  return { type: d & 7, bus: (d >> 3) & 0x1f, address: (d >> 8) & 0xff, device: (d >> 16) & 0xff }
}
export const BUS = { unknown: 0, i2c: 1, spi: 2, dronecan: 3, sitl: 4, msp: 5, serial: 6 } as const

const COMPASSES: Record<number, string> = {
  0x01: 'HMC5883', 0x07: 'HMC5883', 0x02: 'LSM303D', 0x04: 'AK8963', 0x05: 'BMM150', 0x06: 'LSM9DS1', 0x08: 'LIS3MDL', 0x09: 'AK09916', 0x0a: 'IST8310', 0x0b: 'ICM20948',
  0x0c: 'MMC3416', 0x0d: 'QMC5883L', 0x0e: 'MAG3110', 0x0f: 'Simulated', 0x10: 'IST8308', 0x11: 'RM3100', 0x12: 'RM3100', 0x13: 'MMC5983', 0x14: 'AK09918', 0x15: 'AK09915',
  0x16: 'QMC5883P', 0x17: 'BMM350', 0x18: 'IIS2MDC', 0x19: 'LIS2MDL', 0x1a: 'AF9838', 0x1b: 'AK09940A',
}
const IMUS: Record<number, string> = {
  0x09: 'BMI160', 0x10: 'L3G4200D', 0x11: 'LSM303D', 0x12: 'BMA180', 0x13: 'MPU6000', 0x16: 'MPU9250', 0x17: 'IIS328DQ', 0x18: 'LSM9DS1', 0x21: 'MPU6000', 0x22: 'L3GD20',
  0x24: 'MPU9250', 0x25: 'I3G4250D', 0x26: 'LSM9DS1', 0x27: 'ICM20789', 0x28: 'ICM20689', 0x29: 'BMI055', 0x2a: 'Simulated', 0x2b: 'BMI088', 0x2c: 'ICM20948', 0x2d: 'ICM20648',
  0x2e: 'ICM20649', 0x2f: 'ICM20602', 0x30: 'ICM20601', 0x31: 'ADIS1647X', 0x32: 'External AHRS', 0x33: 'ICM40609', 0x34: 'ICM42688', 0x35: 'ICM42605', 0x36: 'ICM40605',
  0x37: 'IIM42652', 0x38: 'BMI270', 0x39: 'BMI085', 0x3a: 'ICM42670', 0x3b: 'ICM45686', 0x3c: 'SCHA63T', 0x3d: 'IIM42653', 0x3e: 'LSM6DSV16X', 0x3f: 'ASM330', 0x40: 'ADIS16607',
  0x41: 'ZEROONE_FPGA_SCH16T', 0x42: 'LSM6DSV32X', 0x43: 'LSM6DSK320X', 0x44: 'ICM56686',
}
const BAROS: Record<number, string> = {
  0x01: 'Simulated', 0x02: 'BMP085', 0x03: 'BMP280', 0x04: 'BMP388', 0x05: 'DPS280', 0x06: 'DPS310', 0x07: 'FBM320', 0x08: 'ICM20789', 0x09: 'KELLERLD', 0x0a: 'LPS2XH', 0x0b: 'MS5611',
  0x0c: 'SPL06', 0x0d: 'DRONECAN', 0x0e: 'MSP', 0x0f: 'ICP101XX', 0x10: 'ICP201XX', 0x11: 'MS5607', 0x12: 'MS5837_30BA', 0x13: 'MS5637', 0x14: 'BMP390', 0x15: 'BMP581', 0x16: 'SPA06',
  0x17: 'AUAV', 0x18: 'MS5837_02BA',
}
const AIRSPEEDS: Record<number, string> = {
  0x01: 'Simulated', 0x02: 'MS4525', 0x03: 'MS5525', 0x04: 'DLVR', 0x05: 'MSP', 0x06: 'SDP3X', 0x07: 'DRONECAN', 0x08: 'Analog', 0x09: 'NMEA', 0x0a: 'ASP5033', 0x0b: 'AUAV', 0x0c: 'Lua script',
}

/** What it is: the name of the part, or of what its readings come from. */
export function typeOf(param: string, id: number): string {
  const d = decodeDeviceId(id)
  if (d.type === BUS.dronecan) return `DroneCAN sensor${d.device > 0 ? ` ${d.device}` : ''}`
  if (d.type === BUS.msp) return 'MSP sensor'
  if (d.type === BUS.serial && param.startsWith('MAV')) return 'Serial port'
  const parts = param.includes('COMPASS') || param.includes('MAG') ? COMPASSES : param.includes('BARO') ? BAROS : param.includes('ARSPD') ? AIRSPEEDS
    : param.includes('ACC') || param.includes('GYR') ? IMUS : {}
  return parts[d.device] ?? (d.device === 0 ? 'Unknown' : `Type ${d.device}`)
}

/** The bus it is on and which of those; empty where its ID doesn't say, as an analog sensor's. */
export function busOf(id: number): string {
  const { type, bus } = decodeDeviceId(id)
  switch (type) {
    case BUS.i2c: return `I2C ${bus}`
    case BUS.spi: return `SPI ${bus}`
    // as the ports and parameters have them, from 1
    case BUS.dronecan: return `CAN ${bus + 1}`
    case BUS.sitl: return `Simulator ${bus}`
    case BUS.msp: return 'MSP'
    // a MAVLink channel's port is in its address, an external AHRS's here
    case BUS.serial: return bus === 0 ? 'Serial' : `Serial ${bus}`
    default: return ''
  }
}
/** Where it is on its bus: an I2C address, the number of a chip on SPI, or a DroneCAN node. */
export function addressOf(id: number): string {
  const { type, address } = decodeDeviceId(id)
  if (type === BUS.unknown) return ''
  if (type === BUS.i2c) return `0x${address.toString(16).toUpperCase().padStart(2, '0')}`
  return type === BUS.dronecan ? `Node ${address}` : `${address}`
}
