import type { Port } from './index.ts'

/** Two ends in one process, for a client of the host it is in. */
export function portPair(): [Port, Port] {
  const [a, b] = [new Set<(m: unknown) => void>(), new Set<(m: unknown) => void>()]
  const end = (send: typeof a, receive: typeof a): Port => ({
    postMessage: (m) => {
      for (const cb of send) cb(m)
    },
    onMessage: (cb) => {
      receive.add(cb)
      return () => receive.delete(cb)
    },
  })
  return [end(a, b), end(b, a)]
}
