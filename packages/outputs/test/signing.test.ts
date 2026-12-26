import { createCipheriv, createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Signer } from '@tgcs/core/mavlink/frame.ts'
import { Emitter } from '@tgcs/core/util/event.ts'
import { keyOf, KeyStore, readTpKeys, signing } from '../src/signing.ts'
import { host, rest } from './host.ts'

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'keys-')) })
const keys = new Map([['Field', keyOf('correct horse')]])
const open = async () => {
  const s = new KeyStore(dir)
  await s.load()
  return s
}
const xml = `<ArrayOfAuthKeys xmlns:i="http://www.w3.org/2001/XMLSchema-instance"><AuthKeys><Key>Field</Key><Value><Key>${Buffer.from(keyOf('correct horse')).toString('base64')}</Key><Name>Field</Name></Value></AuthKeys></ArrayOfAuthKeys>`
/** As TP writes it: its fixed key and IV, with the adapter's address over their beginnings */
function legacy(mac: number[]): Buffer {
  const over = (hex: string) => Buffer.concat([Buffer.from(mac), Buffer.from(hex, 'hex').subarray(mac.length)])
  const c = createCipheriv('aes-256-cbc', over('d13c356fb50d87f092076dab7682360a135a77fe77f37fa8a4041146682d48a1'), over('6d2df534c760c533e2a3d7c3f339f216'))
  return Buffer.concat([c.update(xml), c.final()])
}
function machine(id: string): Buffer {
  const iv = Buffer.alloc(16, 7), c = createCipheriv('aes-256-cbc', createHash('sha256').update(`MissionPlanner.AuthKeys.Key:${id}`).digest(), iv)
  return Buffer.concat([Buffer.from('MPAuthKeysV1\r\n'), iv, c.update(xml), c.final()])
}

describe('signing keys', () => {
  it('are kept, in a file that doesn’t show them and that others can’t read', async () => {
    await (await open()).save(keys)
    expect((await open()).keys).toEqual(keys)
    const text = await readFile(join(dir, 'signing-keys.json'), 'utf8')
    expect(text).not.toContain('Field')
    expect(text).not.toContain(Buffer.from(keyOf('correct horse')).toString('base64'))
    if (process.platform !== 'win32') for (const f of await readdir(dir)) expect((await stat(join(dir, f))).mode & 0o77).toBe(0)
  })
  it('EmptyFileIsTreatedAsNoKeys', async () => {
    await writeFile(join(dir, 'signing-keys.json'), '')
    expect(await open()).toMatchObject({ problem: undefined, keys: new Map() })
  })
  it('FailedLoadDoesNotOverwriteExistingFile, and UnreadableFileCanBeSetAside', async () => {
    await (await open()).save(keys)
    const before = await readFile(join(dir, 'signing-keys.json'), 'utf8')
    await rm(join(dir, 'signing-keys.secret'))
    const s = await open()
    expect(s.problem).toContain('could not be decrypted')
    await expect(s.save(keys)).rejects.toThrow('will not be overwritten')
    expect(await readFile(join(dir, 'signing-keys.json'), 'utf8')).toBe(before)
    const to = await s.setAside()
    expect(await readFile(to, 'utf8')).toBe(before)
    await s.save(keys)
    expect((await open()).keys).toEqual(keys)
  })
  it('come from Titan Planner’s files, on the computer that made them', () => {
    const macs = [[1, 2, 3, 4, 5, 6], [9, 8, 7, 6, 5, 4]]
    expect(readTpKeys(legacy(macs[1]!), { macs: macs.map((m) => Uint8Array.from(m)) })).toEqual(keys)
    expect(readTpKeys(legacy([]), { macs: [] })).toEqual(keys) // MacEnumerationFailureUsesDefaultKey
    expect(() => readTpKeys(legacy(macs[1]!), { macs: [Uint8Array.from(macs[0]!)] })).toThrow('could not be decrypted')
    expect(readTpKeys(machine('id'), { macs: [], machineId: 'id' })).toEqual(keys)
    expect(() => readTpKeys(machine('id'), { macs: [], machineId: 'other' })).toThrow('could not be decrypted')
  })
})

it('goes on from the vehicle’s time when its clock is ahead, and never back', () => {
  const s = new Signer(new Uint8Array(32)), now = Date.UTC(2026, 0, 1), own = s.nextTimestamp(now)
  s.heard(own + 60_000_000n)
  expect(s.nextTimestamp(now)).toBe(own + 60_000_001n)
  s.heard(own)
  expect(s.nextTimestamp(now)).toBe(own + 60_000_002n)
})
it('leaves an armed vehicle’s key, and takes its own back when the vehicle refuses another', async () => {
  const h = host(), frames = new Emitter<unknown>()
  const v = h.v as unknown as { state: { armed: boolean }; signingKey: Uint8Array | undefined; mavlinkv2: boolean; setSigningKey(k: Uint8Array | undefined): void }
  v.setSigningKey = (k) => { v.signingKey = k }
  ;(h.link as { onFrame: unknown }).onFrame = frames.event
  const f = signing(h.ctx), old = v.signingKey = new Uint8Array(32).fill(7)
  await f.handlers['signing.load']({ dataDir: dir }, rest)
  await f.handlers['signing.add']({ name: 'a', passphrase: 'b' }, rest)
  v.state.armed = true
  await expect(f.handlers['signing.use']({ vehicle: '1/1', name: 'a' }, rest)).rejects.toThrow('Disarm the vehicle first')
  expect(h.events.filter(([n]) => n === 'SETUP_SIGNING')).toEqual([])
  v.state.armed = false
  const use = f.handlers['signing.use']({ vehicle: '1/1', name: 'a' }, rest)
  expect(h.events.filter(([n]) => n === 'SETUP_SIGNING')).toHaveLength(2)
  expect(v.signingKey).not.toBe(old)
  frames.emit({ vehicle: h.v, frame: { is: (n: string) => n === 'STATUSTEXT', data: { text: 'ERROR: Failed to save signing key' }, incompatFlags: 0, verify: () => false } })
  await expect(use).rejects.toThrow('Failed to save signing key')
  expect(v.signingKey).toBe(old)
})
it('has no key once the vehicle stopped signing, though some it had signed came after the key was taken off', async () => {
  const h = host(), frames = new Emitter<unknown>()
  const v = h.v as unknown as { state: { armed: boolean }; signingKey: Uint8Array | undefined; setSigningKey(k: Uint8Array | undefined): void }
  v.setSigningKey = (k) => { v.signingKey = k }
  v.state.armed = false
  ;(h.link as { onFrame: unknown }).onFrame = frames.event
  const f = signing(h.ctx), key = new Uint8Array(32).fill(7)
  v.setSigningKey(key)
  const frame = (flags: number) => ({ vehicle: h.v, frame: { is: () => false, data: {}, incompatFlags: flags, verify: () => flags !== 0 } })
  const use = f.handlers['signing.use']({ vehicle: '1/1', name: null }, rest)
  expect(v.signingKey).toBeUndefined()
  // the link knows the key again by one that was on its way (Link.#checkSignature)
  v.setSigningKey(key)
  frames.emit(frame(1))
  frames.emit(frame(0))
  await use
  expect(v.signingKey).toBeUndefined()
})
