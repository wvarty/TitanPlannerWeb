// The globals browsers, workers and Node all have. Core compiles without the DOM or Node types so it can't use more.
declare class TextEncoder { encode(s?: string): Uint8Array<ArrayBuffer> }
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean })
  decode(b?: ArrayBuffer | ArrayBufferView): string
}
interface AbortSignal {
  readonly aborted: boolean
  readonly reason: unknown
  addEventListener(type: 'abort', cb: () => void, options?: { once?: boolean }): void
  removeEventListener(type: 'abort', cb: () => void): void
  throwIfAborted(): void
}
declare class AbortController {
  readonly signal: AbortSignal
  abort(reason?: unknown): void
}
declare function queueMicrotask(cb: () => void): void
declare type TimerHandle = number | { readonly __timer: unique symbol }
declare function setTimeout(cb: () => void, ms?: number): TimerHandle
declare function clearTimeout(t: TimerHandle | undefined): void
declare function setInterval(cb: () => void, ms?: number): TimerHandle
declare function clearInterval(t: TimerHandle | undefined): void
declare const performance: { now(): number }
declare function atob(data: string): string
declare function btoa(data: string): string
