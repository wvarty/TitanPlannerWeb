import { startNative } from './native.ts'

// before the interface looks for it
;(globalThis as { tgcsNative?: unknown }).tgcsNative = await startNative()
await import('@tgcs/web/src/main.tsx')
