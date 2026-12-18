/** node:crypto, as far as it is used: the Web Crypto API can't answer at once, which that does. */
import { Buffer } from 'buffer'
import { cbc, gcm } from '@noble/ciphers/aes.js'
import { md5 } from '@noble/hashes/legacy.js'
import { scrypt } from '@noble/hashes/scrypt.js'
import { sha256 } from '@noble/hashes/sha2.js'

const hashes = { sha256, md5 }
const bytes = (data: string | Uint8Array, encoding?: string): Uint8Array => (typeof data === 'string' ? Buffer.from(data, encoding as BufferEncoding | undefined) : data)
const out = (b: Uint8Array, encoding?: string): Buffer | string => {
  const all = Buffer.from(b)
  return encoding ? all.toString(encoding as BufferEncoding) : all
}

export function createHash(name: keyof typeof hashes) {
  const h = hashes[name].create()
  const it = {
    update(data: string | Uint8Array, encoding?: string) {
      h.update(bytes(data, encoding))
      return it
    },
    digest: (encoding?: string) => out(h.digest(), encoding),
  }
  return it
}
export const randomUUID = (): string => crypto.randomUUID()
export const randomBytes = (n: number): Buffer => Buffer.from(crypto.getRandomValues(new Uint8Array(n)))
/** with Node's own cost */
export const scryptSync = (password: string | Uint8Array, salt: string | Uint8Array, length: number): Buffer =>
  Buffer.from(scrypt(bytes(password), bytes(salt), { N: 16384, r: 8, p: 1, dkLen: length }))

const TAG = 16
type Finish = (all: Uint8Array, tag: Uint8Array | undefined) => { data: Uint8Array; tag?: Uint8Array }
/** Gives all of it at `final`: what uses it puts the pieces together anyway. */
class Cipher {
  readonly #parts: Uint8Array[] = []
  readonly #finish: Finish
  #tag: Uint8Array | undefined
  constructor(finish: Finish) { this.#finish = finish }
  update(data: string | Uint8Array): Buffer {
    this.#parts.push(bytes(data))
    return Buffer.alloc(0)
  }
  final(): Buffer {
    const { data, tag } = this.#finish(Buffer.concat(this.#parts), this.#tag)
    this.#tag = tag
    return Buffer.from(data)
  }
  setAuthTag(tag: Uint8Array): void { this.#tag = tag }
  getAuthTag(): Buffer { return Buffer.from(this.#tag!) }
}
export function createCipheriv(name: string, key: Uint8Array, iv: Uint8Array): Cipher {
  if (!name.endsWith('-gcm')) return new Cipher((all) => ({ data: cbc(key, iv).encrypt(all) }))
  return new Cipher((all) => {
    const sealed = gcm(key, iv).encrypt(all)
    return { data: sealed.subarray(0, -TAG), tag: sealed.slice(-TAG) }
  })
}
export function createDecipheriv(name: string, key: Uint8Array, iv: Uint8Array): Cipher {
  if (!name.endsWith('-gcm')) return new Cipher((all) => ({ data: cbc(key, iv).decrypt(all) }))
  return new Cipher((all, tag) => ({ data: gcm(key, iv).decrypt(Buffer.concat([all, tag!])) }))
}
