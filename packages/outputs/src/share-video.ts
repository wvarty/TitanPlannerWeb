/** The laptop's video for a joined device: what it plays, never where from, and as much of it as the network takes. */
import { randomUUID } from 'node:crypto'
import { sharedVideoMethods, type VideoPacket, type VideoServicesEvents, type VideoStatus } from '@tgcs/core/api/services-video.ts'
import { serve, type Client, type Port } from '@tgcs/core/rpc/index.ts'

export type VideoClient = Client<typeof sharedVideoMethods, VideoServicesEvents>
/** The services, which may be started again: `follow` is called with each. */
export interface VideoFrom { now(): VideoClient | undefined; follow(cb: (c: VideoClient) => void): () => void }

/** An address may have a password in it, and a capture device or a pipeline's pictures don't leave the laptop. */
export function forOthers(s: VideoStatus): VideoStatus {
  if (s.source?.kind === 'device' || s.source?.kind === 'pipeline') return { ...s, source: null, state: 'error', width: 0, height: 0, name: '', error: `${s.source.kind === 'device' ? 'A capture device’s' : 'A pipeline’s'} video is shown on the laptop only.` }
  const clean = (t: string) => t.replace(/\/\/[^/\s]*@/g, '//').replace(/\?\S*/g, '')
  return { ...s, name: clean(s.name), error: clean(s.error), source: s.source && { kind: 'hls', url: '' } }
}

/** `busy`: more waits to be sent than should. Pictures are left out then, up to the next key one: commands and telemetry go the same way. */
export function relayVideo(port: Port, from: VideoFrom, busy: () => boolean): () => void {
  const names = new Map<string, string>()
  const ack = (watcher: string, count: number) => void from.now()?.call('video.ack', { watcher, count }).catch(() => undefined)
  const server = serve<typeof sharedVideoMethods, VideoServicesEvents>(port, sharedVideoMethods, {
    'video.status': async () => ((await from.now()?.call('video.status', {})) ?? []).map(forOthers),
    'video.watch': ({ channel, watcher: theirs }, { signal, progress }) => new Promise<void>((resolve) => {
      const watcher = randomUUID()
      names.set(theirs, watcher)
      let waits = false
      const give = (p: VideoPacket) => {
        if (p.t === 'clear' || p.t === 'config') return progress(p)
        const full = busy()
        if (p.t === 'unit') waits = full || (waits && !p.key)
        if (full || waits || p.t === 'i420') ack(watcher, 1)
        else progress(p)
      }
      const off = from.follow((c) => {
        progress({ t: 'clear' })
        c.call('video.watch', { channel, watcher }, { signal, onProgress: give }).catch(() => undefined)
      })
      const end = () => {
        off()
        names.delete(theirs)
        resolve()
      }
      if (signal.aborted) end()
      else signal.addEventListener('abort', end, { once: true })
    }),
    'video.ack': ({ watcher, count }) => {
      const mine = names.get(watcher)
      if (mine) ack(mine, count)
    },
  })
  const off = from.follow((c) => {
    c.on('videoStatus', (s) => server.emit('videoStatus', forOthers(s)))
    c.call('video.status', {}).then((all) => { for (const s of all) server.emit('videoStatus', forOthers(s)) }, () => undefined)
  })
  return () => {
    off()
    server.close()
  }
}
