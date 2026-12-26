/** The device's end of a joined laptop: core/src/share/session.ts has what is said. No interface here, so that it can be tested against the server. */
import { fromWire, toWire } from '@tgcs/core/rpc/wire.ts'
import type { Port } from '@tgcs/core/rpc/index.ts'
import { deviceKey, helloProof, hex, PING_MS, same, Sealer, SILENT_MS, tokenId, welcomeProof, type JoinCode, type Note, type Role } from '@tgcs/core/share/session.ts'

export interface Laptop { hosts: readonly string[]; port: number; name: string; key: Uint8Array }
export interface Self { id: string; name: string }
/** `send`: false when it is over, and nothing went */
export interface Session { laptop: Laptop; send(note: Note): boolean; close(): void }
export interface Heard { note(n: Note): void; /** called once, when it ended by itself */ gone(): void }
/** The laptop answered, and will not have this device: trying again doesn't help. */
export class Refused extends Error {}

type Socket = Pick<WebSocket, 'send' | 'close' | 'onmessage' | 'onclose' | 'onerror'>
export type OpenSocket = (url: string) => Socket
const TRY_MS = 4000

/** By the code, the first time, or by the key it left. Its addresses are tried in turn: a laptop has several, and the phone reaches one. */
export async function dial(to: JoinCode | Laptop, self: Self, want: Role, heard: Heard, open: OpenSocket = (u) => new WebSocket(u), silent = SILENT_MS): Promise<Session> {
  let last: unknown
  for (const host of to.hosts) {
    try {
      return await one(host, to, self, want, heard, open, silent)
    } catch (e) {
      if (e instanceof Refused) throw e
      last = e
    }
  }
  throw last instanceof Error ? last : new Error('The laptop has no address')
}
function one(host: string, to: JoinCode | Laptop, self: Self, want: Role, heard: Heard, open: OpenSocket, silent: number): Promise<Session> {
  const token = 'token' in to ? to.token : undefined, key = 'token' in to ? deviceKey(to.token, self.id) : to.key
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)))
  return new Promise((resolve, reject) => {
    const s = open(`ws://${host}:${to.port}`)
    let theirs: string | undefined, up: Sealer | undefined, down: Sealer | undefined, at = 0, over = false
    let beat: ReturnType<typeof setInterval> | undefined
    const end = (e?: Error) => {
      if (over) return
      over = true
      clearTimeout(late)
      clearInterval(beat)
      s.close()
      if (e) reject(e)
      if (e && up) heard.gone()
    }
    const late = setTimeout(() => end(new Error(`${host} does not answer`)), TRY_MS)
    const send = (note: Note) => {
      if (over || !up) return false
      s.send(up.seal(toWire(note)))
      return true
    }
    s.onerror = () => end(new Error(`${host} can't be reached`))
    s.onclose = () => end(new Error(`${host} closed the connection`))
    s.onmessage = ({ data }) => {
      if (over) return
      try {
        if (down) {
          const note = fromWire(down.open(String(data))) as Note
          at = Date.now()
          if (!('ping' in note)) heard.note(note)
          return
        }
        const m = JSON.parse(String(data)) as { nonce?: string; refused?: string; welcome?: { name: string; proof: string } }
        if (m.refused !== undefined) return end(new Refused(m.refused))
        if (theirs === undefined && typeof m.nonce === 'string') {
          theirs = m.nonce
          const hello = { device: self.id, name: self.name, nonce, want, ...(token && { token: tokenId(token) }) }
          s.send(JSON.stringify({ ...hello, proof: helloProof(key, theirs, hello) }))
        } else if (theirs !== undefined && m.welcome) {
          // another computer at that address does not have the key
          if (!same(m.welcome.proof, welcomeProof(key, nonce, theirs, m.welcome.name))) return end(new Error(`${host} is another computer`))
          clearTimeout(late)
          up = new Sealer(key, 'up', theirs, nonce)
          down = new Sealer(key, 'down', theirs, nonce)
          at = Date.now()
          beat = setInterval(() => {
            if (Date.now() - at > silent) end(new Error('Not heard'))
            else send({ ping: Date.now() })
          }, Math.min(PING_MS, silent / 4))
          resolve({ laptop: { hosts: [host, ...to.hosts.filter((h) => h !== host)], port: to.port, name: m.welcome.name, key }, send, close: () => end() })
        }
      } catch (e) { end(e instanceof Error ? e : new Error(String(e))) }
    }
  })
}

/**
 * The interface's port to the laptop's link host, or to its video. It outlives the connection: what is asked while there is none, and what was asked and not
 * answered when it went, fails at once. Nothing waits, so no command goes to the aircraft later than it was pressed.
 */
export class LaptopPort implements Port {
  #session: Session | undefined
  readonly #open = new Set<number>()
  readonly #listeners = new Set<(m: unknown) => void>()
  readonly #why: () => string
  readonly #note: (m: unknown) => Note
  constructor(why: () => string, note: (m: unknown) => Note = (r) => ({ r })) {
    this.#why = why
    this.#note = note
  }
  set session(s: Session | undefined) {
    this.#session = s
    for (const id of [...this.#open]) this.#fail(id)
  }
  #fail(id: number): void {
    this.#open.delete(id)
    this.take({ t: 'err', id, e: { name: 'Error', message: this.#why() } })
  }
  take(m: unknown): void {
    const { t, id } = m as { t: string; id: number }
    if (t === 'res' || t === 'err') this.#open.delete(id)
    for (const cb of this.#listeners) cb(m)
  }
  postMessage(m: unknown): void {
    const { t, id } = m as { t: string; id: number }
    if (t === 'req') this.#open.add(id)
    if (!this.#session?.send(this.#note(m)) && t === 'req') queueMicrotask(() => this.#fail(id))
  }
  onMessage(cb: (m: unknown) => void): () => void {
    this.#listeners.add(cb)
    return () => this.#listeners.delete(cb)
  }
}
