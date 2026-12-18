import { describe, expect, it } from 'vitest'
import { parseApj, readDefaults, writeDefaults } from '../../src/firmware/apj.ts'
import { crc32 } from '../../src/firmware/crc.ts'
import { ascii, concat, fromBase64, hex, toBase64 } from '../../src/firmware/bytes.ts'
import { findDescriptor, isIntact } from '../../src/firmware/descriptor.ts'
import { parseIntelHex } from '../../src/firmware/hex.ts'
import { ARDUPILOT_KEYS, isSignedBy, keyPair, pemFile, privateKeyFile, publicKeyFile, readKey, sign, signApj, signBootloader } from '../../src/firmware/signing.ts'
import { apj, arduImage, noise } from './image.ts'

/** MissionPlannerTests FirmwareJsonTypeMetadataTests */
describe('FirmwareJsonTypeMetadataTests', () => {
  it('TypesTableIsIgnored, TypeNameIsIgnored', () => {
    expect(parseApj('{"$types":{"System.IO.FileInfo":"1"},"$type":"1","board_id":9}').boardId).toBe(9)
    expect(parseApj('{"$type":"System.IO.FileInfo","board_id":140}').boardId).toBe(140)
  })
  it('PlainHeaderStillParses', () => {
    const f = parseApj('{"board_id":9,"magic":"APJFWv1","description":"Firmware for a STM32F427 board","image_size":0,"build_time":1700000000,"summary":"PX4FMUv3","version":"0.1","git_identity":"abcdef","board_revision":0,"USBID":"0x1209/0x5741"}')
    expect(f).toMatchObject({ boardId: 9, summary: 'PX4FMUv3', usbId: '0x1209/0x5741', gitIdentity: 'abcdef' })
  })
})
describe('.apj', () => {
  it('fills the image up with 0xFF to whole words', () => {
    const f = parseApj(apj(noise(5)))
    expect(f.image).toEqual(concat(noise(5), Uint8Array.of(255, 255, 255)))
  })
  it('refuses a damaged one', () => {
    expect(() => parseApj('<html>')).toThrow("This isn't a firmware file.")
    expect(() => parseApj(apj(noise(50), { image_size: 60 }))).toThrow('50 of 60 bytes')
    expect(() => parseApj(apj(noise(50), { image_size: 40 }))).toThrow('more than 40 bytes')
    const cut = JSON.parse(apj(noise(5000))) as { image: string }
    expect(() => parseApj(JSON.stringify({ ...cut, image: cut.image.slice(0, 400) }))).toThrow('damaged')
  })
  it('takes default parameters, and keeps its checksums right', () => {
    const file = apj(arduImage(false))
    expect(readDefaults(file)).toBe('')
    const out = writeDefaults(file, 'RTL_ALT 3000\r\nFRAME_CLASS 1\r\n')
    expect(readDefaults(out)).toBe('RTL_ALT 3000\nFRAME_CLASS 1\n')
    const { image } = parseApj(out)
    const raw = image.subarray(0, (JSON.parse(out) as { image_size: number }).image_size)
    expect(isIntact(raw, findDescriptor(raw)!)).toBe(true)
    expect(JSON.parse(out)).toMatchObject({ board_id: 1063, flash_free: 1966080 - raw.length })
    const external = JSON.stringify({ ...(JSON.parse(apj(new Uint8Array())) as object), extf_image: (JSON.parse(file) as { image: string }).image, extf_image_size: arduImage(false).length })
    expect(readDefaults(writeDefaults(external, 'RTL_ALT 3000\n'))).toBe('RTL_ALT 3000\n')
    expect(() => writeDefaults(file, 'x'.repeat(65))).toThrow('The parameters take 65 bytes, and this firmware has room for 64.')
    expect(() => writeDefaults(apj(noise(100)), 'A 1')).toThrow('no room for default parameters')
  })
})
describe('signing', () => {
  // from ArduPilot's own libraries/AP_CheckFirmware/monocypher.cpp with this key and message
  const key = keyPair(Uint8Array.from({ length: 32 }, (_, i) => i))
  it('signs as the bootloader checks', () => {
    expect(hex(key.public)).toBe('f65333fa6303b6a23defd7de2af8aa461cb047ccbf12d4edd29ef3b1eba6706b')
    expect(hex(sign(ascii('ArduPilot'), key.secret))).toBe('21f01118cc3896efbb174eac45cf9beb042cc93c926cd420b2e1a5be2e4bf30bf2dd0e488833fffa31de7a76a6a2d1d046258b7adb7a83c15514e5acffe66106')
  })
  it('reads the keys it writes, and the ones TP writes', () => {
    expect(readKey(privateKeyFile(key))).toEqual(key)
    expect(readKey(pemFile(key))).toEqual(key)
    // BouncyCastle's: version 1, and the public key at the end
    const tp = concat(Uint8Array.of(0x30, 0x51, 2, 1, 1, 0x30, 5, 6, 3, 0x2b, 0x65, 0x70, 4, 0x22, 4, 0x20), key.secret, Uint8Array.of(0x81, 0x21, 0), new Uint8Array(32))
    expect(readKey(`-----BEGIN PRIVATE KEY-----\r\n${toBase64(tp)}\r\n-----END PRIVATE KEY-----\r\n`)).toEqual(key)
    expect(() => readKey(publicKeyFile(key))).toThrow('This is a public key')
    expect(() => readKey('hello')).toThrow("isn't a private key")
  })
  it('signs a firmware', () => {
    const file = apj(arduImage(true))
    expect(isSignedBy(parseApj(file).image, key.public)).toBe(false)
    const out = signApj(file, key)
    const f = parseApj(out)
    const raw = f.image.subarray(0, (JSON.parse(out) as { image_size: number }).image_size)
    expect(f.signed).toBe(true)
    expect(isIntact(raw, findDescriptor(raw)!)).toBe(true)
    expect(isSignedBy(raw, key.public)).toBe(true)
    expect(isSignedBy(raw, keyPair(noise(32)).public)).toBe(false)
    expect(() => signApj(apj(arduImage(false)), key)).toThrow('secure boot options')
  })
  it('puts the keys into a bootloader', () => {
    const bl = concat(noise(40), Uint8Array.of(0x4e, 0xcf, 0x4e, 0xa5, 0xa6, 0xb6, 0xf7, 0x29), noise(320), noise(20))
    const out = signBootloader(bl, key)
    expect(out.length).toBe(bl.length)
    expect(out.subarray(48, 48 + 128)).toEqual(concat(...ARDUPILOT_KEYS.map(fromBase64), key.public))
    expect(out.subarray(176, 368).every((b) => b === 0)).toBe(true)
    expect(out.subarray(368)).toEqual(bl.subarray(368))
    expect(() => signBootloader(noise(500), key)).toThrow('secure boot options')
  })
})
it('reads Intel HEX', () => {
  const text = ':020000040800F2\r\n:0400000001020304F2\r\n:04000400050607 08DE'.replace(' ', '') + '\r\n:020000040802F0\r\n:01000000AA55\r\n:00000001FF\r\n'
  expect(parseIntelHex(text)).toEqual([{ address: 0x08000000, data: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8) }, { address: 0x08020000, data: Uint8Array.of(0xaa) }])
  expect(() => parseIntelHex(':0400000001020304F3\n:00000001FF')).toThrow('Line 1 of the HEX file is damaged.')
  expect(() => parseIntelHex(':0400000001020304F2\n')).toThrow('cut short')
})
it('has the usual CRC-32', () => expect(crc32(ascii('123456789'))).toBe(0xcbf43926))
