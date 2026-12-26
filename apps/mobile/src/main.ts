import { startNative } from './native.ts'

// before the interface looks for it
;(globalThis as { tpnNative?: unknown }).tpnNative = await startNative()
await import('@tpn/web/src/main.tsx')
