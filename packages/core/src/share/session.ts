/**
 * A phone or tablet joined to a laptop, over the local network and without TLS: neither has a certificate the other would know. The code
 * on the laptop's screen has a secret that is never sent. Both make the device's key from it, prove that they have it, and sign each message
 * with a key of that one connection, so that nobody else on the network can join, send, change or repeat anything. What is sent can be read.
 */
import { sha256 } from '../mavlink/sha256.ts'

const text = new TextEncoder()
export const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
export const unhex = (s: string): Uint8Array => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16))

/** RFC 2104, with SHA-256. */
export function hmac(key: Uint8Array, ...parts: Uint8Array[]): Uint8Array {
  const k = new Uint8Array(64)
  k.set(key.length > 64 ? sha256(key) : key)
  return sha256(k.map((x) => x ^ 0x5c), sha256(k.map((x) => x ^ 0x36), ...parts))
}
/** Each part with its length before it, so that two lists of parts are never the same bytes. */
const mac = (key: Uint8Array, ...parts: string[]): Uint8Array => hmac(key, text.encode(parts.map((p) => `${p.length}:${p}`).join('')))
export function same(a: string, b: string): boolean {
  let differ = a.length ^ b.length
  for (let i = 0; i < a.length; i++) differ |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return differ === 0
}

/** Which code it is, without telling the secret in it. */
export const tokenId = (token: Uint8Array): string => hex(mac(token, 'id')).slice(0, 16)
export const deviceKey = (token: Uint8Array, device: string): Uint8Array => mac(token, 'device', device)

const first = ['amber', 'ashen', 'azure', 'black', 'brass', 'brave', 'brown', 'calm', 'coral', 'cyan', 'dusty', 'early', 'green', 'happy', 'ivory', 'jade', 'khaki', 'lemon', 'lilac', 'lucky', 'mild', 'olive', 'pearl', 'plain', 'quick', 'quiet', 'rapid', 'rusty', 'sandy', 'silver', 'sunny', 'white']
const second = ['ant', 'badger', 'bear', 'beaver', 'crane', 'crow', 'deer', 'duck', 'eagle', 'falcon', 'finch', 'fox', 'goat', 'goose', 'hare', 'heron', 'horse', 'kite', 'lark', 'lion', 'lynx', 'mole', 'moose', 'otter', 'owl', 'panda', 'raven', 'robin', 'seal', 'swan', 'tiger', 'wolf']
/** The same on both screens, for a person to compare. */
export function words(token: Uint8Array): string {
  const b = mac(token, 'words')
  return `${first[b[0]! % 32]} ${second[b[1]! % 32]} ${10 + (((b[2]! << 8) | b[3]!) % 90)}`
}

export type Role = 'view' | 'control'
export interface Hello { device: string; name: string; /** the code it was read from, the first time */ token?: string | undefined; nonce: string; want: Role; proof: string }
/** `theirs`: the nonce the laptop sent first */
export const helloProof = (key: Uint8Array, theirs: string, h: Omit<Hello, 'proof'>): string => hex(mac(key, 'hello', theirs, h.nonce, h.device, h.name, h.token ?? '', h.want))
export const welcomeProof = (key: Uint8Array, theirs: string, own: string, name: string): string => hex(mac(key, 'welcome', theirs, own, name))

/** One direction of one connection: each message has its number and is signed; one that is changed, left out or repeated ends it. */
export class Sealer {
  readonly #key: Uint8Array
  #n = 0
  constructor(key: Uint8Array, way: 'up' | 'down', laptopNonce: string, deviceNonce: string) {
    this.#key = mac(key, way, laptopNonce, deviceNonce)
  }
  #sign(body: string): string {
    return hex(hmac(this.#key, text.encode(`${this.#n}:${body}`)).subarray(0, 16))
  }
  seal(body: string): string {
    const sealed = this.#sign(body) + body
    this.#n++
    return sealed
  }
  open(sealed: string): string {
    const body = sealed.slice(32)
    if (!same(sealed.slice(0, 32), this.#sign(body))) throw new Error('A message that was not signed by the other side')
    this.#n++
    return body
  }
}
export const PING_MS = 1000
/** Not heard for this long: control goes back to the laptop, and the device says that it can't reach it. */
export const SILENT_MS = 5000
/** What goes in a sealed message: the rpc's own (`r`, `v`), or one of these. */
export type Note =
  | { r: unknown }
  /** the laptop's video, which is an rpc of its own */
  | { v: unknown }
  | { ping: number }
  | { role: Role; /** who has control when this device doesn't; undefined for the laptop */ controller: string | undefined; asked: boolean }
  /** the laptop's dashboard, as its setting has it (dashboard/tiles.ts): the only one of its settings a device gets */
  | { dashboard: string }
  | { ask: true }
  | { give: true }

/** What the code on the laptop's screen says. */
export interface JoinCode { hosts: readonly string[]; port: number; token: Uint8Array; name: string }
const said = (c: JoinCode): string => `join?h=${c.hosts.join(',')}&p=${c.port}&t=${hex(c.token)}&n=${encodeURIComponent(c.name)}`
/** `page`: the laptop has the app's page too, at the same port. The code is after the #, which a browser keeps to itself. */
export const joinLink = (c: JoinCode, page = false): string => (page && c.hosts.length ? `http://${c.hosts[0]}:${c.port}/#${said(c)}` : `titanplanner://${said(c)}`)
export function readJoinLink(link: string): JoinCode | undefined {
  const [, query] = /^(?:titanplanner:\/\/|https?:\/\/[^/#]+\/[^#]*#)join\/?\?(.+)$/.exec(link.trim()) ?? []
  if (query === undefined) return undefined
  const q = new Map(query.split('&').map((part) => {
    const at = part.indexOf('=')
    return [part.slice(0, at), part.slice(at + 1)] as const
  }))
  const hosts = (q.get('h') ?? '').split(',').filter((h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h)), port = Number(q.get('p')), token = q.get('t') ?? ''
  if (!hosts.length || !Number.isInteger(port) || port < 1 || port > 65535 || !/^[0-9a-f]{32}$/.test(token)) return undefined
  let name = 'Laptop'
  try {
    name = decodeURIComponent(q.get('n') ?? name)
  } catch { /* only what it is called */ }
  return { hosts, port, token: unhex(token), name }
}
