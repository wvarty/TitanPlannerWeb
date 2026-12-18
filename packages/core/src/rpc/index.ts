/**
 * Typed calls between processes over a message port. The caller's parameters are checked against the method's zod
 * schema on arrival, so neither side trusts the other's shapes.
 */
import type { z } from 'zod'

export interface Port {
  postMessage(message: unknown, transfer?: readonly unknown[]): void
  /** returns a function that stops listening */
  onMessage(cb: (message: unknown) => void): () => void
}

/** One method: its parameter schema, and its result and progress types. */
export interface Method<P, R, G = never> {
  readonly params: z.ZodType<P>
  readonly _result?: R
  readonly _progress?: G
}
export type Methods = Record<string, Method<never, unknown, unknown>>
export function method<P>(params: z.ZodType<P>): {
  returns<R, G = never>(): Method<P, R, G>
} {
  return { returns: () => ({ params }) }
}
// `any` in these three: the variance of P in a constraint position cannot be expressed otherwise
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyMethods = Record<string, Method<any, any, any>>
export type ParamsOf<M> = M extends Method<infer P, unknown, unknown> ? P : never
export type ResultOf<M> = M extends { readonly _result?: infer R } ? Exclude<R, undefined> | (undefined extends R ? undefined : never) : never
export type ProgressOf<M> = M extends { readonly _progress?: infer G } ? Exclude<G, undefined> : never

export interface CallContext<G> {
  readonly signal: AbortSignal
  /** aborted when the caller is gone, also after the call has been answered */
  readonly closed?: AbortSignal
  progress(value: G): void
}
export type Handlers<M extends AnyMethods> = {
  [K in keyof M]: (params: ParamsOf<M[K]>, ctx: CallContext<ProgressOf<M[K]>>) => Promise<ResultOf<M[K]>> | ResultOf<M[K]>
}

type Wire =
  | { t: 'req'; id: number; m: string; p: unknown }
  | { t: 'cancel'; id: number }
  | { t: 'res'; id: number; r: unknown }
  | { t: 'err'; id: number; e: { name: string; message: string } }
  | { t: 'prog'; id: number; g: unknown }
  | { t: 'evt'; e: string; d: unknown }

/** An error that came back from another process, with the original's name. */
export class RemoteError extends Error {
  constructor(name: string, message: string) {
    super(message)
    this.name = name
  }
}

export interface Server<E> {
  emit<K extends keyof E & string>(event: K, data: E[K]): void
  close(): void
}

export function serve<M extends AnyMethods, E>(port: Port, methods: M, handlers: Handlers<M>): Server<E> {
  const running = new Map<number, AbortController>(), closed = new AbortController()
  const stop = port.onMessage((raw) => {
    const msg = raw as Wire
    if (msg.t === 'cancel') return running.get(msg.id)?.abort()
    if (msg.t !== 'req') return
    const { id, m } = msg
    const fail = (e: unknown) => {
      const err = e instanceof Error ? e : new Error(String(e))
      port.postMessage({ t: 'err', id, e: { name: err.name, message: err.message } } satisfies Wire)
    }
    const def = Object.hasOwn(methods, m) ? methods[m] : undefined
    if (!def) return fail(new Error(`No method ${m}`))
    const parsed = def.params.safeParse(msg.p)
    if (!parsed.success) return fail(new TypeError(`${m}: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`))
    const abort = new AbortController()
    running.set(id, abort)
    const ctx = { signal: abort.signal, closed: closed.signal, progress: (g: unknown) => port.postMessage({ t: 'prog', id, g } satisfies Wire) }
    Promise.resolve()
      .then(() => handlers[m as keyof M](parsed.data, ctx as never))
      .then((r) => port.postMessage({ t: 'res', id, r } satisfies Wire), fail)
      .finally(() => running.delete(id))
  })
  return {
    emit: (e, d) => port.postMessage({ t: 'evt', e, d } satisfies Wire),
    close() {
      stop()
      for (const a of running.values()) a.abort()
      closed.abort()
    },
  }
}

export interface CallOptions<G> {
  signal?: AbortSignal | undefined
  onProgress?: ((value: G) => void) | undefined
}
export interface Client<M extends AnyMethods, E> {
  call<K extends keyof M & string>(method: K, params: ParamsOf<M[K]>, options?: CallOptions<ProgressOf<M[K]>>): Promise<ResultOf<M[K]>>
  on<K extends keyof E & string>(event: K, cb: (data: E[K]) => void): () => void
  close(): void
}

export function createClient<M extends AnyMethods, E>(port: Port): Client<M, E> {
  let next = 1
  const calls = new Map<number, { ok(r: unknown): void; no(e: Error): void; progress?: ((g: never) => void) | undefined }>()
  const listeners = new Map<string, Set<(d: never) => void>>()
  const stop = port.onMessage((raw) => {
    const msg = raw as Wire
    switch (msg.t) {
      case 'res':
        calls.get(msg.id)?.ok(msg.r)
        calls.delete(msg.id)
        break
      case 'err':
        calls.get(msg.id)?.no(new RemoteError(msg.e.name, msg.e.message))
        calls.delete(msg.id)
        break
      case 'prog':
        calls.get(msg.id)?.progress?.(msg.g as never)
        break
      case 'evt':
        for (const cb of listeners.get(msg.e) ?? []) cb(msg.d as never)
        break
    }
  })
  return {
    call(m, p, o) {
      return new Promise((resolve, reject) => {
        const id = next++
        calls.set(id, { ok: resolve as (r: unknown) => void, no: reject, progress: o?.onProgress as never })
        if (o?.signal) {
          const cancel = () => port.postMessage({ t: 'cancel', id } satisfies Wire)
          if (o.signal.aborted) queueMicrotask(cancel)
          else o.signal.addEventListener('abort', cancel, { once: true })
        }
        port.postMessage({ t: 'req', id, m, p } satisfies Wire)
      })
    },
    on(e, cb) {
      const set = listeners.get(e) ?? new Set()
      listeners.set(e, set)
      set.add(cb as never)
      return () => set.delete(cb as never)
    },
    close() {
      stop()
      for (const c of calls.values()) c.no(new RemoteError('AbortError', 'The connection to the process closed'))
      calls.clear()
    },
  }
}
