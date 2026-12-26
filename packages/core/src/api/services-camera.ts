/** The camera in a simulated vehicle's nose, which the simulator's page has for each vehicle. Not in TP: as in the maintainer's ardupilot-sitl (sitl_video.py). */
import { z } from 'zod'
import { method } from '../rpc/index.ts'

export const cameraModes = ['Analog 480p', 'Digital 720p', 'Digital 1080p'] as const
export type CameraMode = (typeof cameraModes)[number]
/** sitl_video.py RATES: pictures a second */
export const cameraRates = [15, 20, 25, 30, 35, 40, 45, 50, 55, 60] as const
/** sitl_video.py MODES: the picture's size, and the bits a second at 30 pictures */
export const cameraPicture: Record<CameraMode, { width: number; height: number; bitrate: number }> = {
  'Analog 480p': { width: 640, height: 480, bitrate: 5_000_000 },
  'Digital 720p': { width: 1280, height: 720, bitrate: 6_000_000 },
  'Digital 1080p': { width: 1920, height: 1080, bitrate: 10_000_000 },
}
/** More pictures a second differ less from one to the next: the bit rate grows with the root of the rate. */
export const cameraBitrate = (mode: CameraMode, fps: number): number => Math.trunc(cameraPicture[mode].bitrate * Math.sqrt(fps / 30))
export const isAnalog = (mode: CameraMode): boolean => mode.startsWith('Analog')
export const cameraUrl = (port: number): string => `rtsp://127.0.0.1:${port}/video`

export interface CameraOptions {
  mode: CameraMode
  fps: number
  /** the analog signal: 0 clean, 100 lost */
  noise: number
  /** the RTSP port */
  port: number
}
export const cameraDefaults: CameraOptions = { mode: 'Digital 720p', fps: 30, noise: 0, port: 8554 }
/** What a camera is, and how its stream goes. */
export interface SitlCamera extends CameraOptions {
  on: boolean
  /** there is a picture to play */
  live: boolean
  /** players */
  watching: number
  /** why it isn't on */
  error: string
}
/** Where the vehicle was after so many steps of its simulator, which count its time: they come in bursts. */
export interface CameraPose {
  step: number
  /** when that came, ms since 1970 */
  at: number
  lat: number; lng: number
  /** m above home */
  height: number
  /** radians */
  roll: number; pitch: number; yaw: number
}
/** What the window that draws the picture is told. */
export type CameraFeed =
  /** first, and when any of it changes. `wind`: m/s, and where it blows from */
  | { t: 'set'; mode: CameraMode; fps: number; noise: number; watching: number; home: { lat: number; lng: number; heading: number }; wind: { speed: number; direction: number } }
  | { t: 'poses'; poses: CameraPose[] }
  /** a player waits for a key frame */
  | { t: 'key' }

const shape = {
  mode: z.enum(cameraModes), fps: z.number().int().min(cameraRates[0]).max(cameraRates.at(-1)!), noise: z.number().min(0).max(100), port: z.number().int().min(1024).max(65535),
}
/** With a start. `port` is the first to try; a swarm's vehicles have the ones after it, in their order. */
export const cameraAtStart = z.object({ on: z.boolean(), ...shape }).default({ on: false, ...cameraDefaults })
export type CameraAtStart = z.infer<typeof cameraAtStart>
const instance = z.number().int().min(0)

export const cameraMethods = {
  /** Switches a vehicle's camera on or off, or changes it: all but the port while it streams. Throws when it can't be switched on. */
  'sitl.camera': method(z.object({ instance, on: z.boolean(), ...shape }).partial().required({ instance: true })).returns<void>(),
  /** For the main window, which draws the picture: as progress, until it is canceled or the camera is off. */
  'sitl.cameraFeed': method(z.object({ instance })).returns<void, CameraFeed>(),
  /** A picture of the stream, H.264 in Annex B; null when there is none until the next. `at`: ms on a steady clock. */
  'sitl.cameraPicture': method(z.object({ instance, picture: z.object({ data: z.instanceof(Uint8Array), key: z.boolean(), at: z.number() }).nullable() })).returns<void>(),
  /** The window can't draw it: the camera is off. */
  'sitl.cameraFailed': method(z.object({ instance, error: z.string() })).returns<void>(),
} as const
