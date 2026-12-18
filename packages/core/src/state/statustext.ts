/**
 * Rebuilds STATUSTEXT messages that the sender had to split up. TP Mavlink/StatusTextAssembler.cs.
 *
 * A packet carries 50 bytes of text. A longer message is a run of packets that share a non-zero id, numbered by
 * chunk_seq, the last one being the chunk with a null in its text. An id of zero is a whole message on its own, which
 * is also what MAVLink 1 delivers, as it cannot carry the extension fields.
 */

/** size of the STATUSTEXT text field; only a message's last chunk is shorter */
export const CHUNK_SIZE = 50
/** ms to wait for the rest of a message after its most recent chunk */
export const CHUNK_TIMEOUT = 1000

export interface StatusTextPacket {
  severity: number
  /** the field's bytes: a character can straddle two chunks */
  text: Uint8Array
  id: number
  chunk_seq: number
}
export interface AssembledText {
  sysid: number
  compid: number
  severity: number
  text: string
}
interface Pending {
  sysid: number
  compid: number
  severity: number
  lastChunk: number
  /** chunks in the message, -1 until the last one has been seen */
  expected: number
  chunks: Map<number, Uint8Array>
}

const utf8 = new TextDecoder()
const GAP = new TextEncoder().encode(' ... ')

const trimAtNull = (b: Uint8Array): Uint8Array => {
  const end = b.indexOf(0)
  return end < 0 ? b : b.subarray(0, end)
}

function join(item: Pending): string {
  const parts: Uint8Array[] = []
  let next = 0
  for (const [seq, text] of [...item.chunks].sort((a, b) => a[0] - b[0])) {
    if (seq !== next) parts.push(GAP)
    parts.push(text)
    next = seq + 1
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return utf8.decode(all)
}

export class StatusTextAssembler {
  #pending = new Map<string, Pending>()

  /** A message is waiting on more chunks, so takeExpired needs polling. */
  get hasPending(): boolean {
    return this.#pending.size > 0
  }

  /** The whole message once all of it has arrived, otherwise null. */
  add(sysid: number, compid: number, msg: StatusTextPacket, now: number): string | null {
    const text = trimAtNull(msg.text)
    if (msg.id === 0) return utf8.decode(text)
    const key = `${sysid}/${compid}/${msg.id}`
    let item = this.#pending.get(key)
    if (!item) this.#pending.set(key, (item = { sysid, compid, severity: 0, lastChunk: now, expected: -1, chunks: new Map() }))
    item.severity = msg.severity
    item.lastChunk = now
    item.chunks.set(msg.chunk_seq, text.slice())
    if (text.length < CHUNK_SIZE) item.expected = msg.chunk_seq + 1
    if (item.chunks.size !== item.expected) return null
    this.#pending.delete(key)
    return join(item)
  }

  /**
   * Removes and returns the messages that have gone longer than the timeout without a new chunk, oldest first.
   * A " ... " marks where chunks ahead of one that did arrive are missing.
   */
  takeExpired(now: number): AssembledText[] {
    const out: Pending[] = []
    for (const [key, item] of this.#pending) {
      if (now - item.lastChunk <= CHUNK_TIMEOUT) continue
      this.#pending.delete(key)
      out.push(item)
    }
    return out
      .sort((a, b) => a.lastChunk - b.lastChunk)
      .map((item) => ({ sysid: item.sysid, compid: item.compid, severity: item.severity, text: join(item) }))
  }
}
