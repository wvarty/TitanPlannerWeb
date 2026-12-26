/** H.264 by the browser's encoder, with no delay: a key frame each second, so that a player that joins or loses packets has a picture again soon. */
import { cameraBitrate, cameraPicture, type CameraMode } from '@tgcs/core/api/services-camera.ts'
import type { Picture } from './renderer.ts'

export interface Encoded { data: Uint8Array<ArrayBuffer>; key: boolean; at: number }
/** Main profile, or else Constrained Baseline, both level 5.1 */
const CODECS = ['avc1.4D0033', 'avc1.42E033']
const KEY_MS = 1000
/** One that asked for a key frame has most likely one on its way, if it was made so lately. */
const LATELY_MS = 200

const configure = async (mode: CameraMode, fps: number, software: boolean): Promise<VideoEncoderConfig> => {
  const { width, height } = cameraPicture[mode]
  for (const bitrateMode of ['constant', 'variable'] as const) for (const codec of CODECS) {
    const config: VideoEncoderConfig = {
      codec, width, height, framerate: fps, bitrate: cameraBitrate(mode, fps), bitrateMode, latencyMode: 'realtime', avc: { format: 'annexb' },
      hardwareAcceleration: software ? 'prefer-software' : 'no-preference',
    }
    if ((await VideoEncoder.isConfigSupported(config).catch(() => undefined))?.supported) return config
  }
  throw new Error('This computer can’t encode H.264 video')
}

export class Encoder {
  readonly mode: CameraMode
  readonly fps: number
  readonly #encoder: VideoEncoder
  #wanted = true
  #lastKey = -Infinity
  private constructor(mode: CameraMode, fps: number, encoder: VideoEncoder) {
    this.mode = mode
    this.fps = fps
    this.#encoder = encoder
  }
  static async open(mode: CameraMode, fps: number, software: boolean, take: (e: Encoded) => void, failed: (e: Error) => void): Promise<Encoder> {
    const config = await configure(mode, fps, software)
    const encoder = new VideoEncoder({
      output(chunk) {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        take({ data, key: chunk.type === 'key', at: chunk.timestamp / 1000 })
      },
      error: failed,
    })
    encoder.configure(config)
    return new Encoder(mode, fps, encoder)
  }
  /** It has more to do than it can. */
  get behind(): boolean { return this.#encoder.encodeQueueSize > 4 }
  /** A player waits for a key frame. */
  key(): void { if (performance.now() - this.#lastKey > LATELY_MS) this.#wanted = true }
  encode({ data, width, height, at }: Picture): void {
    if (this.#encoder.state !== 'configured') return
    const hd = height >= 720, key = this.#wanted || at - this.#lastKey >= KEY_MS
    const frame = new VideoFrame(data, {
      format: 'I420', codedWidth: width, codedHeight: height, timestamp: Math.round(at * 1000),
      colorSpace: { fullRange: false, matrix: hd ? 'bt709' : 'smpte170m', primaries: hd ? 'bt709' : 'smpte170m', transfer: hd ? 'bt709' : 'smpte170m' },
    })
    this.#encoder.encode(frame, { keyFrame: key })
    frame.close()
    if (!key) return
    this.#wanted = false
    this.#lastKey = at
  }
  close(): void { if (this.#encoder.state !== 'closed') this.#encoder.close() }
}
