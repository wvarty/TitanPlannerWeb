/** Video in the services process: what receives it, and what is written of it. Its pictures go to the windows that watch, still encoded. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'

const port = z.number().int().min(1).max(65535)
/** core/src/camera/stream.ts VideoSource */
export const videoSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('device'), deviceId: z.string(), label: z.string(), width: z.number(), height: z.number(), fps: z.number() }),
  z.object({ kind: z.literal('rtsp'), url: z.string() }),
  z.object({ kind: z.literal('rtp'), port, codec: z.enum(['H264', 'H265']) }),
  z.object({ kind: z.literal('mpegts'), port }),
  z.object({ kind: z.literal('tcp'), host: z.string(), port }),
  z.object({ kind: z.literal('mjpeg'), url: z.string() }),
  z.object({ kind: z.literal('hls'), url: z.string() }),
  z.object({ kind: z.literal('pipeline'), text: z.string() }),
])
/** Two at most, each on its own: behind the HUD, and in the gimbal's window. */
const channel = z.enum(['hud', 'gimbal'])
export type VideoChannel = z.infer<typeof channel>
export interface VideoStatus {
  channel: VideoChannel
  /** counts the starts: what a window tells of an earlier one is ignored */
  run: number
  /** `error`: it ended or never began, and `error` says why */
  state: 'off' | 'connecting' | 'playing' | 'error'
  name: string
  source: z.infer<typeof videoSource> | null
  /** once a window has shown a picture */
  width: number
  height: number
  /** whole seconds since the last picture, from 3 on; else 0 */
  quiet: number
  error: string
}
export type VideoPacket =
  /** a WebCodecs codec string. What follows is Annex B, so that there is no description */
  | { t: 'config'; codec: string }
  /** one access unit; `at` is when its last byte came, ms since 1970 */
  | { t: 'unit'; key: boolean; at: number; data: Uint8Array }
  | { t: 'jpeg'; at: number; data: Uint8Array }
  /** planar 4:2:0 as GStreamer gives it */
  | { t: 'i420'; at: number; width: number; height: number; data: Uint8Array }
  /** the stream ended or another one began: clear the picture. It is not counted in `video.ack`. */
  | { t: 'clear' }

export const videoMethods = {
  /** Stops what the channel plays and starts this. Resolves once it has begun to connect; `videoStatus` tells the rest. */
  'video.start': method(z.object({ channel, source: videoSource, name: z.string().optional() })).returns<VideoStatus>(),
  'video.stop': method(z.object({ channel })).returns<void>(),
  'video.status': method(z.object({})).returns<VideoStatus[]>(),
  /** The packets as progress, until it is canceled. Begins at the last key frame. */
  'video.watch': method(z.object({ channel, watcher: z.string() })).returns<void, VideoPacket>(),
  /** The watcher has dealt with so many more packets. One that falls behind is skipped ahead. */
  'video.ack': method(z.object({ watcher: z.string(), count: z.number().int().min(1) })).returns<void>(),
  /** What only a window knows: the size of the picture, or why a capture device or decoder failed. */
  'video.report': method(z.object({ channel, run: z.number().int(), width: z.number().optional(), height: z.number().optional(), error: z.string().optional() })).returns<void>(),
  /** TP's GStreamer, looked for where TP does. `program` may be a path the person chose. */
  'video.gstreamer': method(z.object({ program: z.string().optional() })).returns<{ program: string; version: string } | null>(),
  /** Ports where a stream starts by itself behind the HUD, and streams to open at once. TP AutoConnect's video entries. */
  'video.auto': method(z.object({
    listen: z.array(z.object({ port, codec: z.enum(['H264', 'H265']), label: z.string() })), open: z.array(z.object({ source: videoSource, label: z.string() })),
  })).returns<void>(),
  /** A new file in the log folder, named as TP names its recordings, for `video.write`. */
  'video.create': method(z.object({ extension: z.enum(['mp4', 'webm', 'png']), name: z.string().optional() })).returns<{ id: number; path: string }>(),
  'video.write': method(z.object({ id: z.number().int(), data: z.instanceof(Uint8Array) })).returns<void>(),
  /** `keep` false deletes it */
  'video.close': method(z.object({ id: z.number().int(), keep: z.boolean() })).returns<void>(),
  /** A camera's definition file over HTTP: 4 MB at most, five redirects, none of them from https to http. TP CameraDefinitionLoader.cs */
  'video.definition': method(z.object({ url: z.string() })).returns<Uint8Array>(),
} as const
/** What a phone or tablet joined to this computer may ask: to look. outputs/src/share-video.ts answers. */
export const sharedVideoMethods = { 'video.status': videoMethods['video.status'], 'video.watch': videoMethods['video.watch'], 'video.ack': videoMethods['video.ack'] } as const
export interface VideoServicesEvents { videoStatus: VideoStatus }
