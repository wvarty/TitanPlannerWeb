/** The rpc's messages as text, for a socket: a message port copies what JSON has no form for. */
const TAG = '$tgcs'
const bytes = (b: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
  return btoa(s)
}
function pack(v: unknown): unknown {
  switch (typeof v) {
    case 'bigint': return { [TAG]: 'n', v: v.toString() }
    case 'number': return Number.isFinite(v) && !Object.is(v, -0) ? v : { [TAG]: 'f', v: Object.is(v, -0) ? '-0' : String(v) }
    case 'undefined': return { [TAG]: 'u' }
    case 'object': break
    case 'function': case 'symbol': throw new TypeError(`A ${typeof v} can't be sent`)
    default: return v
  }
  if (v === null) return v
  if (Array.isArray(v)) return v.map(pack)
  if (v instanceof Uint8Array) return { [TAG]: 'b', v: bytes(v) }
  if (v instanceof Date) return { [TAG]: 'd', v: v.getTime() }
  if (v instanceof Map) return { [TAG]: 'm', v: [...v].map(pack) }
  if (v instanceof Set) return { [TAG]: 's', v: [...v].map(pack) }
  const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)]))
  return Object.hasOwn(v, TAG) ? { [TAG]: 'o', v: Object.entries(o) } : o
}
function unpack(v: unknown): unknown {
  if (typeof v !== 'object' || v === null) return v
  if (Array.isArray(v)) return v.map(unpack)
  if (!Object.hasOwn(v, TAG)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]))
  const { [TAG]: kind, v: x } = v as { [TAG]: string; v: never }
  switch (kind) {
    case 'n': return BigInt(x)
    case 'f': return Number(x)
    case 'u': return undefined
    case 'b': return Uint8Array.from(atob(x), (c) => c.charCodeAt(0))
    case 'd': return new Date(x)
    case 'm': return new Map((x as unknown[]).map(unpack) as [unknown, unknown][])
    case 's': return new Set((x as unknown[]).map(unpack))
    case 'o': return Object.fromEntries((x as [string, unknown][]).map(([k, y]) => [k, unpack(y)]))
  }
  throw new TypeError('Not a message of this app')
}
export const toWire = (message: unknown): string => JSON.stringify(pack(message))
export const fromWire = (text: string): unknown => unpack(JSON.parse(text))
