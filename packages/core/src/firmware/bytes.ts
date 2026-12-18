/** Where `what` starts in `data`, from `from`; -1 when it isn't there. */
export function find(data: Uint8Array, what: Uint8Array | readonly number[], from = 0): number {
  next: for (let i = data.indexOf(what[0]!, from); i >= 0 && i + what.length <= data.length; i = data.indexOf(what[0]!, i + 1)) {
    for (let k = 1; k < what.length; k++) if (data[i + k] !== what[k]) continue next
    return i
  }
  return -1
}
export const view = (d: Uint8Array): DataView => new DataView(d.buffer, d.byteOffset, d.byteLength)
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
export const u32 = (n: number): Uint8Array => Uint8Array.of(n, n >>> 8, n >>> 16, n >>> 24)
export const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0))
export const hex = (d: Uint8Array): string => Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('')

export function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
}
export function toBase64(data: Uint8Array): string {
  let s = ''
  // not all at once: a call takes a limited number of arguments
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000))
  return btoa(s)
}
