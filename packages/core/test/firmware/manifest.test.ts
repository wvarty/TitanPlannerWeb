import { describe, expect, it } from 'vitest'
import { canNodeFirmware, boardIds, matches, newest, optionsOf, parseManifest, platformOf, type FirmwareInfo } from '../../src/firmware/manifest.ts'

const FW = (platform: string, mavType: string, release: string, version: string, boardId: number, format = 'apj', usbIds: string[] = [], bootloaders: string[] = []): FirmwareInfo =>
  ({ platform, mavType, release, version, boardId, format, usbIds, bootloaders, url: `https://firmware.ardupilot.org/${platform}/${mavType}/${release}/${version}.${format}` })
const sample = () => [
  FW('CubeOrange', 'QUADROTOR', 'OFFICIAL', '4.5.7', 140, 'apj', ['0x2DAE/0x1016']), FW('CubeOrange-bdshot', 'QUADROTOR', 'OFFICIAL', '4.5.7', 140, 'apj', ['0x2DAE/0x1016']),
  FW('CubeOrange', 'FIXED_WING', 'OFFICIAL', '4.5.7', 140), FW('CubeOrange', 'QUADROTOR', 'BETA', '4.6.0', 140), FW('CubeOrange', 'QUADROTOR', 'OFFICIAL', '4.5.7', 140, 'hex'),
  FW('Pixhawk1', 'QUADROTOR', 'OFFICIAL', '4.5.7', 9),
]
/** MissionPlannerTests/ArduPilot/FirmwareFilterTests.cs */
describe('FirmwareFilterTests', () => {
  it('NoSelectionMatchesAll', () => expect(matches(sample(), {})).toHaveLength(6))
  it('SelectionsNarrowToSingleMatch', () => {
    const m = matches(sample(), { platform: 'CubeOrange', mavType: 'QUADROTOR', release: 'OFFICIAL', format: 'apj' })
    expect(m.map((f) => f.platform)).toEqual(['CubeOrange'])
  })
  it('NoMatches', () => expect(matches(sample(), { platform: 'Pixhawk1', release: 'BETA' })).toEqual([]))
  it('OptionsIgnoreOwnSelection', () => {
    const s = { platform: 'Pixhawk1' }
    expect(optionsOf(sample(), s, 'platform')).toEqual(['CubeOrange', 'CubeOrange-bdshot', 'Pixhawk1'])
    expect(optionsOf(sample(), s, 'mavType')).toEqual(['QUADROTOR'])
    expect(optionsOf(sample(), s, 'boardId')).toEqual(['9'])
  })
  it('ClearingSelectionWidens', () => {
    expect(matches(sample(), { mavType: 'FIXED_WING' })).toHaveLength(1)
    expect(matches(sample(), { mavType: '' })).toHaveLength(6)
  })
  it('MultiValueFields', () => {
    expect(optionsOf(sample(), {}, 'usbId')).toEqual(['0x2DAE/0x1016'])
    expect(matches(sample(), { usbId: '0x2DAE/0x1016' })).toHaveLength(2)
  })
  it('BootloaderStrField', () => {
    const l = sample()
    l[0]!.bootloaders = ['CubeOrange-BL', 'CubeOrange']
    l[1]!.bootloaders = ['CubeOrange-BL']
    expect(optionsOf(l, {}, 'bootloader')).toEqual(['CubeOrange', 'CubeOrange-BL'])
    expect(matches(l, { bootloader: 'CubeOrange-BL' })).toHaveLength(2)
    expect(matches(l, { bootloader: 'CubeOrange' }).map((f) => f.platform)).toEqual(['CubeOrange'])
  })
  it('NumericOrdering', () => {
    const l = [FW('a', 'QUADROTOR', 'OFFICIAL', '4.10.0', 140), FW('b', 'QUADROTOR', 'OFFICIAL', '4.9.1', 9), FW('c', 'QUADROTOR', 'OFFICIAL', '4.2.0', 1013)]
    expect(optionsOf(l, {}, 'boardId')).toEqual(['9', '140', '1013'])
    expect(optionsOf(l, {}, 'version')).toEqual(['4.2.0', '4.9.1', '4.10.0'])
  })
  it('NullInputIsEmpty', () => {
    expect(matches([], {})).toEqual([])
    expect(optionsOf([], {}, 'platform')).toEqual([])
  })
})
it('reads the manifest, without what it cannot install', () => {
  const e = { 'mav-type': 'Copter', 'mav-firmware-version-type': 'OFFICIAL', 'mav-firmware-version': '4.7.3', platform: 'CubeOrangePlus', url: 'https://x.org/a.apj', format: 'apj', board_id: 1063, USBID: ['0x2dae/0x1058'], bootloader_str: ['CubeOrangePlus-BL'] }
  const list = parseManifest(JSON.stringify({ 'format-version': '1.0.0', firmware: [e, { ...e, format: 'ELF' }, { ...e, url: 'file:///etc/passwd' }, null, { ...e, format: 'hex', board_id: undefined, USBID: undefined, bootloader_str: undefined }] }))
  expect(list).toEqual([
    { url: 'https://x.org/a.apj', platform: 'CubeOrangePlus', mavType: 'Copter', release: 'OFFICIAL', version: '4.7.3', format: 'apj', boardId: 1063, usbIds: ['0x2dae/0x1058'], bootloaders: ['CubeOrangePlus-BL'] },
    { url: 'https://x.org/a.apj', platform: 'CubeOrangePlus', mavType: 'Copter', release: 'OFFICIAL', version: '4.7.3', format: 'hex', boardId: 0, usbIds: [], bootloaders: [] },
  ])
  expect(() => parseManifest('{}')).toThrow("isn't a firmware list")
})
it('finds the newest of each type in a release', () => {
  const l = [FW('a', 'Copter', 'OFFICIAL', '4.9.0', 1), FW('b', 'Copter', 'OFFICIAL', '4.10.0', 1), FW('b', 'Copter', 'BETA', '4.11.0', 1), FW('b', 'SUBMARINE', 'OFFICIAL', '4.5.7', 1)]
  expect(newest(l, 'OFFICIAL')).toEqual({ Copter: '4.10.0', SUBMARINE: '4.5.7' })
})
it('knows a board by its name on USB, then by its ids', () => {
  const l = [
    FW('CubeOrange', 'Copter', 'OFFICIAL', '4.5.7', 140, 'apj', ['0x2DAE/0x1016'], ['CubeOrange-BL']), FW('fmuv3', 'Copter', 'OFFICIAL', '4.5.7', 9, 'apj', ['0x1209/0x5741'], ['fmuv2-BL']),
    FW('BeastH7', 'Copter', 'OFFICIAL', '4.5.7', 1025, 'apj', ['0x1209/0x5741']), FW('Pairprimary', 'Copter', 'OFFICIAL', '4.5.7', 77), FW('Nameless', 'Copter', 'OFFICIAL', '4.5.7', 0, 'hex'),
  ]
  expect(boardIds(l, { product: 'CubeOrange-BL', vendorId: '1209', productId: '5741' })).toEqual([140])
  expect(boardIds(l, { product: 'BeastH7' })).toEqual([1025])
  expect(boardIds(l, { product: 'Pair-BL' })).toEqual([77])
  expect(boardIds(l, { product: 'Unheard of', vendorId: '1209', productId: '5741' })).toEqual([9, 1025])
  expect(boardIds(l, { product: 'Nameless' })).toEqual([])
  expect([platformOf(l, 'BeastH7-BL'), platformOf(l, 'Unheard of')]).toEqual(['BeastH7', undefined])
})
it('finds the newest firmware for a CAN node, and only what it has not', () => {
  const can = (platform: string, release: string, version: string, git?: string) => ({ ...FW(platform, 'CAN_PERIPHERAL', release, version, 1, 'bin'), ...(git && { git }) })
  const l = [can('MatekL431-GPS', 'OFFICIAL', '1.8.0', 'ABCDEF0123'), can('MatekL431-GPS', 'OFFICIAL', '2.0.0', '99999999'), can('MatekL431-GPS', 'BETA', '2.1.0'), can('MatekL431-Airspeed', 'OFFICIAL', '3.0.0')]
  const node = (major: number, minor: number, commit?: string) => ({ name: 'org.ardupilot.MatekL431-GPS', major, minor, commit })
  // TP compares the two numbers one by one, and so misses 2.0 for a node with 1.9
  expect(canNodeFirmware(l, node(1, 9), 'OFFICIAL', true)?.version).toBe('2.0.0')
  expect(canNodeFirmware(l, node(2, 0, '99999999'), 'OFFICIAL', true)).toBeUndefined()
  expect(canNodeFirmware(l, node(2, 0, '99999999'), 'OFFICIAL', false)?.version).toBe('2.0.0')
  expect(canNodeFirmware(l, node(1, 9), 'BETA', false)?.version).toBe('2.1.0')
  expect(canNodeFirmware(l, { ...node(1, 0), name: 'com.other.Thing' }, 'OFFICIAL', false)).toBeUndefined()
})
