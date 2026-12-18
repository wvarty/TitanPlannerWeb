/** TP MainV2 doConnect's check for newer firmware, against a list of our own: no internet. */
import { describe, expect, it } from 'vitest'
import { parseManifest } from '../../src/firmware/manifest.ts'
import { compareVersion, newerFirmware, parseVersion } from '../../src/firmware/newer.ts'

const entry = (mavType: string, vehicletype: string, version: string, release = 'OFFICIAL') => ({
  'mav-type': mavType, vehicletype, 'mav-firmware-version-type': release, 'mav-firmware-version': version, platform: 'CubeOrange', format: 'apj', board_id: 140,
  url: `https://firmware.ardupilot.org/${vehicletype}/${version}/CubeOrange/x.apj`,
})
const list = parseManifest(JSON.stringify({ firmware: [
  entry('Copter', 'Copter', '4.5.7'), entry('Copter', 'Copter', '4.6.2'), entry('Copter', 'Copter', '4.7.0-beta1', 'BETA'),
  entry('HELICOPTER', 'Heli', '4.6.2'), entry('FIXED_WING', 'Plane', '4.6.1'), entry('GROUND_ROVER', 'Rover', '4.6.0'),
] }))

describe('VersionDetection', () => {
  it('reads versions as TP does', () => {
    expect(parseVersion('ArduCopter V4.5.7 (2a3dc4b7)')).toEqual([4, 5, 7])
    expect(parseVersion('ArduPlane V4.6.0-rc2 (abc)')).toEqual([4, 6, 0, 2])
    // TP's pattern has no "-dev": that is left off, and a word right after the digits is 255
    expect(parseVersion('ArduCopter V4.7.0-dev (abc)')).toEqual([4, 7, 0])
    expect(parseVersion('ArduCopter V4.7.0dev (abc)')).toEqual([4, 7, 0, 255])
    expect(parseVersion('APM:Copter V3.2a')).toEqual([3, 2, 1])
    expect(parseVersion('no version')).toBeNull()
  })
  it('compares as .NET Version: what is not there is below 0', () => {
    expect(compareVersion([4, 5, 7], [4, 5, 7])).toBe(0)
    expect(compareVersion([4, 5, 7], [4, 5, 7, 0])).toBeLessThan(0)
    expect(compareVersion([4, 6, 0, 2], [4, 6, 0])).toBeGreaterThan(0)
  })
})

describe('newer firmware', () => {
  it('names the newest official one of the vehicle type', () => {
    expect(newerFirmware(list, 'ArduCopter V4.5.7 (2a3dc4b7)')).toEqual({ vehicleType: 'Copter', version: '4.6.2' })
    expect(newerFirmware(list, 'ArduPlane V4.5.0 (x)')).toEqual({ vehicleType: 'Plane', version: '4.6.1' })
  })
  it('says nothing when it runs that one or a later one, or its type is not on the list', () => {
    expect(newerFirmware(list, 'ArduCopter V4.6.2 (x)')).toBeNull()
    expect(newerFirmware(list, 'ArduCopter V4.7.0-dev (x)')).toBeNull()
    expect(newerFirmware(list, 'ArduSub V4.1.0 (x)')).toBeNull()
    expect(newerFirmware(list, '')).toBeNull()
  })
  it('an rc counts as later than its release, as in TP (4.6.0-rc3 is 4.6.0.3), so nothing is said', () => {
    expect(newerFirmware(list, 'ArduRover V4.6.0-rc3 (x)')).toBeNull()
  })
})
