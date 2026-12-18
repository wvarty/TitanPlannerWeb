/** Each shim beside the module of Node it stands for. */
import * as node from 'node:crypto'
import * as zip from 'node:zlib'
import { describe, expect, test } from 'vitest'
import * as shim from '../src/shims/crypto.ts'
import * as unzip from '../src/shims/zlib.ts'
import { isIP, Socket } from '../src/shims/unavailable.ts'

const text = 'Titan Planner, überall'
describe('crypto', () => {
  test.each(['sha256', 'md5'] as const)('%s', (name) => {
    expect(shim.createHash(name).update(text, 'utf8').update(Uint8Array.of(1, 2)).digest('hex')).toBe(node.createHash(name).update(text, 'utf8').update(Uint8Array.of(1, 2)).digest('hex'))
  })
  test('scrypt, with the cost Node takes by itself', () => {
    expect(shim.scryptSync('secret', 'salt', 32).equals(node.scryptSync('secret', 'salt', 32))).toBe(true)
  })
  test('what one closes, the other opens: AES-256-GCM', () => {
    const key = node.randomBytes(32), iv = node.randomBytes(12)
    const a = shim.createCipheriv('aes-256-gcm', key, iv), sealed = Buffer.concat([a.update(text), a.final()])
    const b = node.createDecipheriv('aes-256-gcm', key, iv).setAuthTag(a.getAuthTag())
    expect(Buffer.concat([b.update(sealed), b.final()]).toString()).toBe(text)
    const c = node.createCipheriv('aes-256-gcm', key, iv), other = Buffer.concat([c.update(text), c.final()])
    const d = shim.createDecipheriv('aes-256-gcm', key, iv)
    d.setAuthTag(c.getAuthTag())
    expect(Buffer.concat([d.update(other), d.final()]).toString()).toBe(text)
    const bad = shim.createDecipheriv('aes-256-gcm', key, iv)
    bad.setAuthTag(Buffer.alloc(16))
    bad.update(other)
    expect(() => bad.final()).toThrow()
  })
  test.each([['aes-256-cbc', 32], ['aes-128-cbc', 16]] as const)('%s', (name, size) => {
    const key = node.randomBytes(size), iv = node.randomBytes(16)
    const a = shim.createCipheriv(name, key, iv), b = node.createDecipheriv(name, key, iv)
    expect(Buffer.concat([b.update(Buffer.concat([a.update(text), a.final()])), b.final()]).toString()).toBe(text)
  })
})
describe('zlib', () => {
  const data = Buffer.from(text.repeat(500))
  test('unpacks what Node packed, and packs for it', async () => {
    expect(unzip.gunzipSync(zip.gzipSync(data)).equals(data)).toBe(true)
    expect(unzip.inflateRawSync(zip.deflateRawSync(data)).equals(data)).toBe(true)
    expect(zip.inflateRawSync(unzip.deflateRawSync(data)).equals(data)).toBe(true)
    expect(unzip.crc32(data)).toBe(zip.crc32(data))
    expect(await new Promise((done) => unzip.gunzip(zip.gzipSync(data), (e, b) => done(e ?? b!.equals(data))))).toBe(true)
  })
  test('refuses more than was allowed, and what is not packed', async () => {
    expect(() => unzip.gunzipSync(zip.gzipSync(data), { maxOutputLength: 100 })).toThrow(RangeError)
    expect(await new Promise((done) => unzip.inflateRaw(Uint8Array.of(255, 255, 255), (e) => done(e)))).toBeInstanceOf(Error)
  })
})
test('a socket fails with the reason, and closes', async () => {
  const s = new Socket(), seen: string[] = []
  await new Promise<void>((done) => s.on('error', (e: Error) => seen.push(e.message)).on('close', () => done()))
  expect(seen).toEqual(['Network connections are not available in a browser. Use the desktop app.'])
  expect([isIP('10.0.0.1'), isIP('300.0.0.1'), isIP('fe80::1'), isIP('host')]).toEqual([4, 0, 6, 0])
})
