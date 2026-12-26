/** What Safari (16 and later), or a page that came by http, lacks. Imported before anything else, by the page and by its workers. */
const g = globalThis as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout?: number }) => unknown }
g.requestIdleCallback ??= (f) => setTimeout(f, 50)

if (!(crypto as { randomUUID?: unknown }).randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: () => {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  return Array.from(b, (x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('')
} })

const stream = ReadableStream.prototype as unknown as Record<symbol, unknown>
stream[Symbol.asyncIterator] ??= async function* (this: ReadableStream<unknown>) {
  const reader = this.getReader()
  let ended = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if ((ended = done)) return
      yield value
    }
  } finally {
    if (!ended) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

/** Only where there is none, and as the browser's own: not listed among a thing's own names. */
const add = (to: object, name: string, value: (...a: never[]) => unknown): void => {
  if (!(name in to)) Object.defineProperty(to, name, { value, writable: true, configurable: true })
}
// Safari 17.4
add(AbortSignal, 'any', (all: Iterable<AbortSignal>) => {
  const c = new AbortController()
  for (const s of all) {
    if (s.aborted) {
      c.abort(s.reason)
      break
    }
    s.addEventListener('abort', () => c.abort(s.reason), { once: true, signal: c.signal })
  }
  return c.signal
})
if (typeof Element !== 'undefined') add(Element.prototype, 'checkVisibility', function (this: Element) {
  if (!this.getClientRects().length) return false
  const clear = (e: Element | null): boolean => !e || (getComputedStyle(e).opacity !== '0' && clear(e.parentElement))
  return clear(this) && getComputedStyle(this).visibility === 'visible'
})
