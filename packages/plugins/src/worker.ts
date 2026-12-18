/** A plugin's worker: one for each, so that one that hangs or fails takes nothing with it. */
import type { Plugin } from './api.ts'
import { bundled } from './bundled/index.ts'
import type { FromPlugin, ToPlugin } from './protocol.ts'
import { startRuntime } from './runtime.ts'

const take = startRuntime({
  post: (m: FromPlugin, transfer = []) => { postMessage(m, transfer) },
  load: async (main) => {
    const own = bundled.find((b) => `bundled:${b.id}` === main)
    return own ? { default: own.plugin } : await import(/* @vite-ignore */ main) as { default?: Plugin }
  },
  canvas: (w, h) => new OffscreenCanvas(w, h),
})
addEventListener('message', (e: MessageEvent<ToPlugin>) => { take(e.data) })
