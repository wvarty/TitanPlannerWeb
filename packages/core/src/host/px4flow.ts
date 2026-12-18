/** TP ExtLibs/ArduPilot/OpticalFlow.cs: CalibrationMode and ReceviedPacket. */
import { px4flowMethods, type FlowPicture } from '../api/px4flow.ts'
import { writeParam } from '../link/index.ts'
import type { FeatureFactory } from './feature.ts'

/** Puts a picture's packets together. */
export class FlowPictures {
  #now: { width: number; height: number; packets: number; payload: number; pixels: Uint8Array; got: Set<number> } | undefined

  begin(m: { width: number; height: number; size: number; packets: number; payload: number }): void {
    const { width, height, size, packets, payload } = m
    // a size that is none of a picture's is not one to wait for
    this.#now = width > 0 && height > 0 && size <= width * height && packets > 0 ? { width, height, packets, payload, pixels: new Uint8Array(width * height), got: new Set() } : undefined
  }
  /** The picture, once its last packet is there. One with a packet missing is left out: TP showed it torn. */
  add(m: { seqnr: number; data: readonly number[] | Uint8Array }): FlowPicture | undefined {
    const n = this.#now, start = n ? n.payload * m.seqnr : 0
    if (!n || start >= n.pixels.length) return undefined
    n.pixels.set(Array.from(m.data).slice(0, Math.min(n.payload, n.pixels.length - start)), start)
    n.got.add(m.seqnr)
    if (n.got.size < n.packets) return undefined
    this.#now = undefined
    return { width: n.width, height: n.height, pixels: n.pixels }
  }
}

export const px4flow: FeatureFactory<typeof px4flowMethods> = (ctx) => {
  const running = new Map<string, () => void>()
  return {
    handlers: {
      'px4flow.focus': async ({ vehicle }, call) => {
        const [link, v] = ctx.at(vehicle)
        if (running.has(vehicle)) throw new Error('The sensor is in focus mode already')
        const pictures = new FlowPictures(), stopped = new AbortController()
        running.set(vehicle, () => stopped.abort())
        const end = new Promise<void>((done) => {
          for (const s of [call.signal, stopped.signal]) s.addEventListener('abort', () => done(), { once: true })
          if (call.signal.aborted) done()
        })
        const offs = [
          link.subscribe('DATA_TRANSMISSION_HANDSHAKE', v, (m) => pictures.begin(m)),
          link.subscribe('ENCAPSULATED_DATA', v, (m) => {
            const p = pictures.add(m)
            if (p) call.progress(p)
          }),
          link.onClosed(() => stopped.abort()),
        ]
        try {
          await writeParam(link, v, 'VIDEO_ONLY', 1, true)
          call.progress('on')
          await end
        } finally {
          offs.forEach((off) => off())
          running.delete(vehicle)
          // only a sensor that was put in focus mode is taken out of it: TP wrote to every vehicle on leaving the page
          if (link.isOpen) await writeParam(link, v, 'VIDEO_ONLY', 0, true)
        }
      },
    },
    stop() {
      for (const s of running.values()) s()
    },
  }
}
