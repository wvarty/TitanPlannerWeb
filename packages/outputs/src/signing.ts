/** The signing keys, on disk, and which a vehicle uses. TP Controls/AuthKeys.cs, ExtLibs/ArduPilot/Mavlink/MAVAuthKeys.cs. */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import { execFile } from 'node:child_process'
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import type { signingMethods, SigningState, VehicleSigning } from '@tgcs/core/api/signing.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { IFLAG_SIGNED, type MavFrame } from '@tgcs/core/mavlink/frame.ts'
import { LinkError, setupSigning, type Vehicle } from '@tgcs/core/link/index.ts'

const signed = (f: MavFrame): boolean => (f.incompatFlags & IFLAG_SIGNED) !== 0
export type Keys = Map<string, Uint8Array>
export const keyOf = (passphrase: string): Uint8Array => new Uint8Array(createHash('sha256').update(passphrase, 'utf8').digest())

/**
 * The keys in a file that only this user can read, encrypted with a secret of its own in the file beside it. That keeps a copy of the one file, in a
 * backup or sent along by mistake, from giving the keys away; it can't keep them from a program that runs as this user. TP ties its file to the
 * computer's network adapter, and loses it when that goes.
 */
export class KeyStore {
  readonly file: string
  readonly #secret: string
  keys: Keys = new Map()
  problem: string | undefined

  constructor(dataDir: string) {
    this.file = join(dataDir, 'signing-keys.json')
    this.#secret = join(dataDir, 'signing-keys.secret')
  }
  async load(): Promise<void> {
    this.keys = new Map()
    this.problem = undefined
    let text: string
    try {
      text = await readFile(this.file, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.problem = `The signing key file could not be read: ${(e as Error).message}`
      return
    }
    // a save that was interrupted leaves nothing
    if (text.trim() === '') return
    try {
      const { salt, iv, tag, data } = JSON.parse(text) as Record<string, string>
      const bytes = (s: string | undefined) => Buffer.from(s ?? '', 'base64')
      const d = createDecipheriv('aes-256-gcm', scryptSync(await readFile(this.#secret), bytes(salt), 32), bytes(iv), { authTagLength: 16 })
      d.setAuthTag(bytes(tag))
      const list = JSON.parse(Buffer.concat([d.update(bytes(data)), d.final()]).toString()) as [string, string][]
      this.keys = new Map(list.map(([name, key]) => [name, new Uint8Array(bytes(key))]))
    } catch (e) {
      console.error('Signing keys', (e as Error).message)
      this.problem = 'The signing key file could not be decrypted. It may have been copied from another computer, or be corrupt.'
    }
  }
  async save(keys: Keys): Promise<void> {
    if (this.problem) throw new LinkError('Signing keys could not be loaded; the original file will not be overwritten.')
    await mkdir(join(this.file, '..'), { recursive: true })
    let secret = await readFile(this.#secret).catch(() => undefined)
    if (!secret?.length) {
      secret = randomBytes(32)
      await writeFile(this.#secret, secret, { mode: 0o600 })
      await chmod(this.#secret, 0o600)
    }
    const salt = randomBytes(16), iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', scryptSync(secret, salt, 32), iv)
    const data = Buffer.concat([c.update(JSON.stringify([...keys].map(([n, k]) => [n, Buffer.from(k).toString('base64')]))), c.final()])
    const b = (x: Buffer) => x.toString('base64')
    const temp = `${this.file}.${randomBytes(4).toString('hex')}.tmp`
    try {
      await writeFile(temp, JSON.stringify({ version: 1, salt: b(salt), iv: b(iv), tag: b(c.getAuthTag()), data: b(data) }), { mode: 0o600 })
      await rename(temp, this.file)
    } finally {
      await rm(temp, { force: true })
    }
    this.keys = keys
  }
  /** Keeps it, under another name, to be put back if it can be read again. */
  async setAside(): Promise<string> {
    const to = `${this.file}.unreadable-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`
    await stat(this.file)
    await rename(this.file, to)
    await this.load()
    return to
  }
}

const TP_KEY = Buffer.from('d13c356fb50d87f092076dab7682360a135a77fe77f37fa8a4041146682d48a1', 'hex')
const TP_IV = Buffer.from('6d2df534c760c533e2a3d7c3f339f216', 'hex')
const V1 = Buffer.from('MPAuthKeysV1\r\n')
export interface TpSecrets { macs: readonly Uint8Array[]; machineId?: string | undefined }
/** The keys of a file of Titan Planner or Mission Planner, which opens only on the computer that made it. */
export function readTpKeys(bytes: Buffer, { macs, machineId }: TpSecrets): Keys {
  const open = (key: Buffer, iv: Buffer, data: Buffer): Keys | undefined => {
    try {
      const d = createDecipheriv('aes-256-cbc', key, iv)
      const xml = Buffer.concat([d.update(data), d.final()]).toString('utf8')
      if (!/^[\uFEFF\s]*</.test(xml)) return undefined
      const root = new XMLParser({ parseTagValue: false, removeNSPrefix: true }).parse(xml) as Record<string, { AuthKeys?: unknown }>
      const list = Object.values(root).flatMap((r) => r.AuthKeys ?? []) as { Key?: string; Value?: { Key?: string; Name?: string } }[]
      return new Map(list.flatMap((e) => {
        const key32 = Buffer.from(e.Value?.Key ?? '', 'base64')
        return e.Key && key32.length === 32 ? [[e.Key, new Uint8Array(key32)] as const] : []
      }))
    } catch { return undefined }
  }
  let keys: Keys | undefined
  if (bytes.subarray(0, V1.length).equals(V1)) {
    if (!machineId) throw new LinkError('The signing key file is tied to a Windows computer’s machine ID, which could not be read.')
    const iv = bytes.subarray(V1.length, V1.length + 16)
    keys = open(createHash('sha256').update(`MissionPlanner.AuthKeys.Key:${machineId}`).digest(), iv, bytes.subarray(V1.length + 16))
  } else {
    for (const mac of [...macs, new Uint8Array(0)]) {
      const over = (b: Buffer) => Buffer.concat([mac, b.subarray(mac.length)])
      keys = open(over(TP_KEY), over(TP_IV), bytes)
      if (keys) break
    }
  }
  if (!keys) throw new LinkError('The signing key file could not be decrypted with any current network adapter. It may be tied to a removed adapter, copied from another computer, or be corrupt.')
  return keys
}
async function secrets(): Promise<TpSecrets> {
  const macs = Object.values(networkInterfaces()).flatMap((l) => l ?? []).map((i) => Uint8Array.from(i.mac.split(':'), (h) => Number.parseInt(h, 16)))
  const machineId = process.platform !== 'win32' ? undefined : await new Promise<string | undefined>((resolve) => {
    execFile('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { windowsHide: true }, (e, out) => resolve(e ? undefined : /REG_SZ\s+(\S+)/.exec(out)?.[1]))
  })
  return { macs, machineId }
}

export const signing: FeatureFactory<typeof signingMethods> = (ctx) => {
  let store: KeyStore | undefined
  const received = new WeakMap<Vehicle, number>()
  ctx.onLink((link) => link.onFrame(({ frame, vehicle }) => { if (signed(frame)) received.set(vehicle, (received.get(vehicle) ?? 0) + 1) }))
  const loaded = (): KeyStore => {
    if (!store) throw new LinkError('The signing keys are not loaded yet')
    return store
  }
  const state = (s: KeyStore): SigningState => {
    // tried on every signed packet of a vehicle whose key isn't known
    ctx.config.authKeys = [...s.keys.values()]
    return { keys: [...s.keys].map(([name, key]) => ({ name, key: Buffer.from(key).toString('base64') })), problem: s.problem }
  }
  return {
    handlers: {
      'signing.load': async ({ dataDir }) => {
        const s = new KeyStore(dataDir)
        if (store?.file !== s.file || store.problem) {
          await s.load()
          store = s
        }
        return state(store)
      },
      'signing.add': async ({ name, passphrase }) => {
        const s = loaded()
        if (s.keys.has(name)) throw new LinkError('There is a key of this name already')
        await s.save(new Map([...s.keys, [name, keyOf(passphrase)]]))
        return state(s)
      },
      'signing.remove': async ({ name }) => {
        const s = loaded()
        await s.save(new Map([...s.keys].filter(([n]) => n !== name)))
        return state(s)
      },
      'signing.setAside': async () => {
        const s = loaded()
        if (!s.problem) throw new LinkError('The signing keys were read')
        const movedTo = await s.setAside()
        return { ...state(s), movedTo }
      },
      'signing.import': async ({ path }) => {
        const s = loaded()
        const found = [...readTpKeys(await readFile(path), await secrets())].filter(([n]) => !s.keys.has(n))
        await s.save(new Map([...s.keys, ...found]))
        return { ...state(s), added: found.length }
      },
      'signing.use': async ({ vehicle, name }, { signal }) => {
        const [link, v] = ctx.at(vehicle)
        if (link.playback || link.readOnly) throw new LinkError('This connection is read only')
        const key = name === null ? undefined : loaded().keys.get(name)
        if (name !== null && !key) throw new LinkError('That key isn’t here')
        // GCS_Signing.cpp handle_setup_signing: ArduPilot ignores it then
        if (v.state.armed) throw new LinkError('Disarm the vehicle first: it doesn’t change its signing while it is armed')
        const before = v.signingKey, v2 = v.mavlinkv2
        setupSigning(link, v, key)
        // the vehicle doesn't answer; what it sends from then on does
        await new Promise<void>((resolve, reject) => {
          const end = (e?: Error) => {
            off()
            clearTimeout(timer)
            signal.removeEventListener('abort', cancel)
            if (e) reject(e); else resolve()
          }
          const cancel = () => { end(new LinkError('Canceled')) }
          const off = link.onFrame(({ frame, vehicle: from }) => {
            if (from !== v) return
            if (frame.is('STATUSTEXT') && /sign/i.test(frame.data.text)) end(new LinkError(`The vehicle says: ${frame.data.text.replace(/\0.*$/s, '')}`))
            else if (signed(frame) === (key !== undefined) && (!key || frame.verify(key))) {
              // what it had signed before it took this came after it, and the link knew the old key by that again
              if (!key) v.setSigningKey(undefined)
              end()
            }
          })
          const timer = setTimeout(() => {
            end(new LinkError(key ? 'The vehicle doesn’t sign with this key yet. ArduPilot takes a new key over USB, or over a link that is signed with its present one.'
              : 'The vehicle still signs. ArduPilot stops only over USB, or over a link that is signed with its present key.'))
          }, 5000)
          signal.addEventListener('abort', cancel)
        }).catch((e: unknown) => {
          // it still has the key it had, and takes nothing that is signed with another
          v.setSigningKey(before)
          v.mavlinkv2 = v2
          throw e
        })
      },
      'signing.vehicle': ({ vehicle }): VehicleSigning => {
        const [, v] = ctx.at(vehicle)
        const same = (k: Uint8Array) => Buffer.from(k).equals(Buffer.from(v.signingKey!))
        return { signing: v.signing, key: v.signingKey ? ([...(store?.keys ?? [])].find(([, k]) => same(k))?.[0] ?? null) : null, received: received.get(v) ?? 0 }
      },
    },
  }
}
