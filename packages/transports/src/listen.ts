import { FrameParser, type MavFrame } from '@tgcs/core/mavlink/frame.ts'
import type { Transport } from '@tgcs/core/link/transport.ts'

/** Opens it, listens for a frame that will do, and closes it again: true when there was one in the time. */
export async function hears(t: Transport, ms: number, wanted: (f: MavFrame) => boolean = () => true, signal?: AbortSignal): Promise<boolean> {
  const parser = new FrameParser()
  let found = false
  return new Promise<boolean>((resolve) => {
    let over = false
    const end = () => {
      if (over) return
      over = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', end)
      void t.close().finally(() => resolve(found))
    }
    // a port that can't be opened, or whose driver never answers, is one where nothing is heard
    const timer = setTimeout(end, ms + 3000)
    signal?.addEventListener('abort', end)
    if (signal?.aborted) return end()
    t.onData((d) => {
      if (over || !parser.push(d).some(wanted)) return
      found = true
      end()
    })
    t.open().then(() => void setTimeout(end, ms), end)
  })
}
