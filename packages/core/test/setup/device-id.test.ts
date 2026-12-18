/** TP DeviceIdTextTests.cs. */
import { expect, it } from 'vitest'
import { addressOf, busOf, sensorOf, typeOf } from '../../src/setup/device-id.ts'

const name = (p: string) => sensorOf(p)?.name
it('SensorsAreNamedFromTheirParameters', () => {
  expect(Object.fromEntries(['INS_ACC_ID', 'INS_ACC2_ID', 'INS4_ACC_ID', 'INS_GYR3_ID', 'COMPASS_DEV_ID', 'COMPASS_DEV_ID8', 'COMPASS_PRIO2_ID', 'BARO1_DEVID', 'ARSPD_DEVID', 'ARSPD2_DEVID'].map((p) => [p, name(p)]))).toEqual({
    INS_ACC_ID: 'Accelerometer 1', INS_ACC2_ID: 'Accelerometer 2', INS4_ACC_ID: 'Accelerometer 4', INS_GYR3_ID: 'Gyro 3', COMPASS_DEV_ID: 'Compass 1', COMPASS_DEV_ID8: 'Compass 8',
    COMPASS_PRIO2_ID: 'Compass priority 2', BARO1_DEVID: 'Barometer 1', ARSPD_DEVID: 'Airspeed sensor', ARSPD2_DEVID: 'Airspeed sensor 2',
  })
})
it('OnesWithoutANameKeepTheirParameters', () => expect(['CAL_MAG0_ID', 'FLOW_DEVID'].map(name)).toEqual(['CAL_MAG0_ID', 'FLOW_DEVID']))
it.each(['TKOFF_THR_IDLE', 'ADSB_ICAO_ID', 'TEMP1_SRC_ID', 'RNGFND1_RECV_ID', 'GRIP_CAN_ID', 'SIM_MAG1_DEVID', 'SIM_MAG_SAVE_IDS'])('ParametersThatHoldNoDeviceAreLeftOut: %s', (p) => expect(name(p)).toBeUndefined())
it('SensorsAreListedByKindAndNumber', () => {
  const places = ['INS_ACC3_ID', 'INS_GYR_ID', 'COMPASS_DEV_ID', 'COMPASS_DEV_ID2', 'COMPASS_DEV_ID8', 'BARO1_DEVID', 'ARSPD2_DEVID', 'FLOW_DEVID'].map((p) => sensorOf(p)!.place)
  expect(places).toEqual([...places].sort((a, b) => a - b))
  expect(new Set(places).size).toBe(places.length)
})
it.each([
  ['INS_ACC_ID', (0x34 << 16) | (1 << 8) | (4 << 3) | 2, 'ICM42688', 'SPI 4', '1'],
  ['COMPASS_DEV_ID2', (0x0a << 16) | (0x0e << 8) | (1 << 3) | 1, 'IST8310', 'I2C 1', '0x0E'],
  ['COMPASS_DEV_ID', 97539, 'DroneCAN sensor 1', 'CAN 1', 'Node 125'],
  ['BARO1_DEVID', 65540, 'Simulated', 'Simulator 0', '0'],
  ['ARSPD_DEVID', 524288, 'Analog', '', ''],
  ['MAV2_DEVID', 65798, 'Serial port', 'Serial', '1'],
  ['BARO2_DEVID', (0xf0 << 16) | (0x76 << 8) | 1, 'Type 240', 'I2C 0', '0x76'],
])('AnIdSaysWhatTheSensorIsAndWhere: %s', (p, id, type, bus, address) => expect([typeOf(p, id), busOf(id), addressOf(id)]).toEqual([type, bus, address]))
