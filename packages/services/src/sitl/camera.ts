/**
 * The camera in the nose of one simulated vehicle: hears where the vehicle is, has the main window draw and encode what it
 * sees (packages/ui/src/sitl/camera), and serves that as an RTSP stream. The maintainer's ardupilot-sitl, sitl_video.py Feed.
 */
import { cameraBitrate, type CameraFeed, type CameraOptions, type CameraPose, type SitlCamera } from '@tgcs/core/api/services-camera.ts'
import { splitNals } from '../video/nal.ts'
import { RtspServer } from '../video/rtsp-server.ts'
import { hearFlightGear } from './flightgear.ts'

/** Where it starts, and the wind there, for the clouds. `alt`: m above sea level. */
export interface CameraPlace { home: { lat: number; lng: number; alt: number; heading: number }; wind: { speed: number; direction: number } }

/** how many ports it tries, from its own on */
const PORTS = 100

export class Camera {
  readonly #instance: number
  readonly #place: CameraPlace
  readonly #changed: () => void
  readonly #free: (port: number) => Promise<boolean>
  #options: CameraOptions
  #error = ''
  /** its port was typed for it: that one or none */
  #typed = false
  #server: RtspServer | undefined
  #deaf: (() => void) | undefined
  #drawer: { send(f: CameraFeed): void; end(): void } | undefined
  /** switched on or off one at a time */
  #queue: Promise<unknown> = Promise.resolve()

  constructor(instance: number, options: CameraOptions, place: CameraPlace, free: (port: number) => Promise<boolean>, changed: () => void) {
    this.#instance = instance
    this.#options = options
    this.#place = place
    this.#free = free
    this.#changed = changed
  }

  get status(): SitlCamera {
    return { ...this.#options, on: this.#server !== undefined, live: this.#server?.live ?? false, watching: this.#server?.watching ?? 0, error: this.#error }
  }

  /** Changes it, and switches it on or off where that is asked: on the first free port from its own, unless that was typed for it. */
  set({ on, ...changes }: Partial<CameraOptions> & { on?: boolean | undefined }): Promise<void> {
    const run = this.#queue.then(async () => {
      const given = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)) as Partial<CameraOptions>
      if (this.#server && on !== false && given.port !== undefined && given.port !== this.#options.port) throw new Error('The port can be changed while the camera is off')
      if (on === false) await this.#stop()
      this.#options = { ...this.#options, ...given }
      this.#typed ||= given.port !== undefined
      if (on && !this.#server) await this.#start()
      this.#tell()
      this.#changed()
    })
    this.#queue = run.catch(() => undefined)
    return run
  }
  async #start(): Promise<void> {
    this.#error = ''
    try {
      const { port } = this.#options, last = this.#typed ? port : Math.min(port + PORTS - 1, 65_535)
      let at = port
      while (at < last && !(await this.#free(at))) at++
      if (!(await this.#free(at))) throw new Error(`Port ${at} is in use`)
      const server = await RtspServer.open(at)
      try {
        this.#deaf = await hearFlightGear(this.#instance, this.#place.home.alt, (poses: CameraPose[]) => this.#drawer?.send({ t: 'poses', poses }))
      } catch (e) {
        await server.close()
        throw e
      }
      server.onChange = () => {
        this.#tell()
        this.#changed()
      }
      server.onKey = () => this.#drawer?.send({ t: 'key' })
      this.#options = { ...this.#options, port: at }
      this.#server = server
    } catch (e) {
      this.#error = e instanceof Error ? e.message : String(e)
      this.#changed()
      throw e
    }
  }
  async #stop(): Promise<void> {
    const server = this.#server
    this.#error = ''
    if (!server) return
    this.#server = undefined
    server.onChange = server.onKey = () => {}
    this.#deaf?.()
    this.#deaf = undefined
    this.#drawer?.end()
    this.#changed()
    await server.close()
  }
  #tell(): void {
    const { mode, fps, noise } = this.#options, { home: { lat, lng, heading }, wind } = this.#place
    this.#drawer?.send({ t: 'set', mode, fps, noise, watching: this.#server?.watching ?? 0, home: { lat, lng, heading }, wind })
  }

  /** For the window that draws it, the last one that asks. Ends once the camera is off, or the window has gone. */
  feed(signal: AbortSignal, send: (f: CameraFeed) => void): Promise<void> {
    if (!this.#server || signal.aborted) return Promise.resolve()
    this.#drawer?.end()
    return new Promise((resolve) => {
      const drawer = {
        send,
        end: () => {
          signal.removeEventListener('abort', gone)
          if (this.#drawer === drawer) this.#drawer = undefined
          resolve()
        },
      }
      const gone = () => {
        const last = this.#drawer === drawer
        drawer.end()
        // nobody draws it: there is no picture until another window does
        if (last) this.#server?.end()
      }
      signal.addEventListener('abort', gone)
      this.#drawer = drawer
      this.#tell()
    })
  }
  /** One of its pictures, H.264 in Annex B; null while there is nothing to see. */
  picture(p: { data: Uint8Array; key: boolean; at: number } | null): void {
    const server = this.#server
    if (!server) return
    if (!p) return server.end()
    // access unit delimiters and filler carry nothing
    const nals = splitNals(p.data).filter((n) => (n[0]! & 31) !== 9 && (n[0]! & 31) !== 12)
    const sps = nals.find((n) => (n[0]! & 31) === 7), pps = nals.find((n) => (n[0]! & 31) === 8)
    const { mode, fps } = this.#options
    if (sps && pps) server.setStream(sps, pps, cameraBitrate(mode, fps), fps)
    if (server.live && nals.length) server.send(nals, p.key, p.at)
  }
  /** The window can't draw it. */
  async failed(error: string): Promise<void> {
    await this.set({ on: false })
    this.#error = error
    this.#changed()
  }
  close(): Promise<void> { return this.set({ on: false }) }
}
