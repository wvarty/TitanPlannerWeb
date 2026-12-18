/**
 * Secure boot: keys, and the files signed with them. TP ExtLibs/Utilities/SignedFW.cs, ConfigSecureAP.cs; ArduPilot
 * Tools/scripts/signing/{generate_keys,make_secure_bl,make_secure_fw}.py.
 *
 * The signature is EdDSA on Curve25519 with BLAKE2b, as monocypher 3 makes and the bootloader checks
 * (AP_CheckFirmware.cpp, crypto_check_init). TP signs with Ed25519, whose hash is SHA-512: a bootloader refuses that, and
 * the public key it gives for a private one is another.
 */
import { eddsa } from '@noble/curves/abstract/edwards.js'
import { ed25519 } from '@noble/curves/ed25519.js'
import { blake2b } from '@noble/hashes/blake2.js'
import { sha512 } from '@noble/hashes/sha2.js'
import { concat, find, fromBase64, hex, toBase64, u32 } from './bytes.ts'
import { findDescriptor, isIntact } from './descriptor.ts'
import { withImage } from './apj.ts'

const scheme = eddsa(ed25519.Point, (m: Uint8Array) => blake2b(m, { dkLen: 64 }), {
  // the same for every EdDSA on this curve, RFC 8032 5.1.5
  adjustScalarBytes: (bytes) => {
    const b = Uint8Array.from(bytes)
    b[0]! &= 248
    b[31]! &= 127
    b[31]! |= 64
    return b
  },
})

export interface KeyPair { secret: Uint8Array; public: Uint8Array }
export function keyPair(secret: Uint8Array): KeyPair {
  if (secret.length !== 32) throw new Error(`A private key has 32 bytes, and this has ${secret.length}.`)
  return { secret, public: scheme.getPublicKey(secret) }
}
export const sign = (message: Uint8Array, secret: Uint8Array): Uint8Array => scheme.sign(message, secret)
export const verify = (signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean => scheme.verify(signature, message, publicKey)

const PRIVATE = 'PRIVATE_KEYV1:'
const PUBLIC = 'PUBLIC_KEYV1:'
/** ArduPilot's _private_key.dat and _public_key.dat */
export const privateKeyFile = (k: KeyPair): string => PRIVATE + toBase64(k.secret) + '\n'
export const publicKeyFile = (k: KeyPair): string => PUBLIC + toBase64(k.public) + '\n'

/** PKCS #8 (RFC 8410): the same 32 bytes for programs that read it, TP among them. */
const PKCS8 = Uint8Array.of(0x30, 0x2e, 2, 1, 0, 0x30, 5, 6, 3, 0x2b, 0x65, 0x70, 4, 0x22, 4, 0x20)
export const pemFile = (k: KeyPair): string => `-----BEGIN PRIVATE KEY-----\n${toBase64(concat(PKCS8, k.secret))}\n-----END PRIVATE KEY-----\n`

/** Reads a key back, from either kind of file. */
export function readKey(text: string): KeyPair {
  const t = text.trim()
  if (t.startsWith(PUBLIC)) throw new Error('This is a public key. Open the private one.')
  let data: Uint8Array
  try {
    if (t.startsWith(PRIVATE)) return keyPair(fromBase64(t.slice(PRIVATE.length).trim()))
    const body = /-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/.exec(t)?.[1]
    data = body ? fromBase64(body.replace(/\s/g, '')) : new Uint8Array()
  } catch (e) {
    throw new Error(e instanceof Error && e.message.startsWith('A private') ? e.message : "The key can't be read.", { cause: e })
  }
  // Ed25519's identifier, then the key as an octet string within another. What TP writes has the public key after it.
  const at = find(data, PKCS8.subarray(5))
  if (at < 0 || data.length < at + 11 + 32) throw new Error("This isn't a private key file.")
  return keyPair(data.slice(at + 11, at + 11 + 32))
}

const KEYS_MARK = [0x4e, 0xcf, 0x4e, 0xa5, 0xa6, 0xb6, 0xf7, 0x29]
const KEYS_MAX = 10
/** Tools/scripts/signing/ArduPilotKeys: with them the board also starts ArduPilot's own signed releases */
export const ARDUPILOT_KEYS: readonly string[] = [
  'WJbbpbjOz/yMB3JxnvqyTUInCQdZcStkA0qhn2ldhPI=', 'X8jdVqxIIUmCuMSi8IhTZ40VkXW0gbRczzMtdSghqCI=', 'snNHkX96F9A+/ISppHZrc1jjPo3jMNN+g2PToKhWSgA=',
]
/** Puts ArduPilot's public keys and this one into a bootloader, which then starts only what is signed with one of them. */
export function signBootloader(image: Uint8Array, key: KeyPair): Uint8Array {
  const at = find(image, KEYS_MARK) + 8
  const keys = concat(...ARDUPILOT_KEYS.map(fromBase64), key.public)
  if (at < 8 || at + KEYS_MAX * 32 > image.length) throw new Error("It wasn't built with ArduPilot's secure boot options.")
  const out = image.slice()
  // no key is left that was in it before
  out.fill(0, at, at + KEYS_MAX * 32)
  out.set(keys, at)
  return out
}

const SIGNATURE_VERSION = 30437
/** Signs an .apj; the result is the whole file. */
export function signApj(json: string, key: KeyPair): string {
  return withImage(json, (image) => {
    const d = findDescriptor(image)
    if (d?.kind !== 'signed') throw new Error("It wasn't built with ArduPilot's secure boot options.")
    if (!isIntact(image, d)) throw new Error("Its checksums don't match: a bootloader wouldn't start it.")
    const message = concat(image.subarray(0, d.at), image.subarray(d.end))
    const out = image.slice()
    // the length of what follows, its version as 64 bits, and the signature
    out.set(concat(u32(72), u32(SIGNATURE_VERSION), u32(0), sign(message, key.secret)), d.at + 16)
    return { image: out, fields: { signed_firmware: true, sha: toBase64(sha512(message)) } }
  })
}
/** Whether an image is signed with this key. */
export function isSignedBy(image: Uint8Array, publicKey: Uint8Array): boolean {
  const d = findDescriptor(image)
  if (d?.kind !== 'signed') return false
  const at = d.at + 16
  if (hex(image.subarray(at, at + 12)) !== hex(concat(u32(72), u32(SIGNATURE_VERSION), u32(0)))) return false
  return verify(image.slice(at + 12, at + 76), concat(image.subarray(0, d.at), image.subarray(d.end)), publicKey)
}
