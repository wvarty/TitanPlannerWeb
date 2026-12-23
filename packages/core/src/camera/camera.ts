/** One camera component as it has told about itself, and the commands it takes. TP CameraProtocol.cs; mavlink.io/en/services/camera.html */
import { bearingOf, distanceOf, newpos, type LatLngAlt } from '../mission/geodesy.ts'
import { CAMERA_CAP_FLAGS as CAP, CAMERA_MODE, MAV_CMD } from '../mavlink/generated/enums.ts'
import { MSG_ID, type MavMessages } from '../mavlink/generated/messages.ts'
import type { MavFrame } from '../mavlink/frame.ts'
import { fromAxisAngle, RAD, rotate, type Quat, type Vec3 } from './rotation.ts'
import { streamPipeline, streamSource, type VideoSource } from './stream.ts'

export interface CameraStream { id: number; name: string; uri: string; type: number; encoding: number; width: number; height: number; framerate: number; source: VideoSource | undefined; pipeline: string }
/** where a tracked object is, 0 to 1 from the top left of the picture */
export type Tracked = { shape: 'point'; x: number; y: number; radius: number | null } | { shape: 'rectangle'; x1: number; y1: number; x2: number; y2: number }
/** What the interface knows of a camera. */
export interface CameraInfo {
  /** the vehicle key of its component */
  key: string
  model: string
  vendor: string
  /** it has sent CAMERA_INFORMATION */
  known: boolean
  canCaptureImage: boolean
  canCaptureVideo: boolean
  /** undefined when it doesn't tell */
  recording: boolean | undefined
  hasZoom: boolean
  canTrackPoint: boolean
  canTrackRectangle: boolean
  hasSettings: boolean
  streams: CameraStream[]
  tracked: Tracked | null
}
/** degrees; what the customer set, and whether the camera's own comes first */
export interface FieldOfView { hfov: number; vfov: number; useReported: boolean }
export const defaultFov: FieldOfView = { hfov: 40, vfov: 30, useReported: true }
export interface Command { command: number; params: number[] }

const text = (bytes: readonly number[]) => {
  const end = bytes.indexOf(0)
  return new TextDecoder().decode(new Uint8Array(end < 0 ? bytes : bytes.slice(0, end))).trim()
}

/** INT32_MAX: it doesn't know; INT32_MIN: the picture is above the horizon. TP IsPosition. */
const isUnknown = (degE7: number): boolean => degE7 === 0x7fffffff || degE7 === -0x80000000

export class Camera {
  information: MavMessages['CAMERA_INFORMATION'] | undefined
  settings: MavMessages['CAMERA_SETTINGS'] | undefined
  capture: MavMessages['CAMERA_CAPTURE_STATUS'] | undefined
  fov: MavMessages['CAMERA_FOV_STATUS'] | undefined
  tracking: MavMessages['CAMERA_TRACKING_IMAGE_STATUS'] | undefined
  readonly streams = new Map<number, MavMessages['VIDEO_STREAM_INFORMATION']>()
  #sequence = 1

  /** True when it changed something `info` shows. */
  handle(f: MavFrame): boolean {
    if (f.is('CAMERA_INFORMATION')) this.information = f.data
    else if (f.is('CAMERA_SETTINGS')) this.settings = f.data
    else if (f.is('VIDEO_STREAM_INFORMATION')) this.streams.set(f.data.stream_id, f.data)
    else if (f.is('CAMERA_TRACKING_IMAGE_STATUS')) this.tracking = f.data
    else {
      if (f.is('CAMERA_CAPTURE_STATUS')) this.capture = f.data
      else if (f.is('CAMERA_FOV_STATUS')) this.fov = f.data
      return false
    }
    return true
  }
  has(flag: number): boolean { return ((this.information?.flags ?? 0) & flag) !== 0 }
  /** one that has not told its mode is taken to be in image mode, which is how TP comes to see it */
  #inMode(...modes: number[]): boolean { return modes.includes(this.settings?.mode_id ?? CAMERA_MODE.IMAGE) }
  get canCaptureVideo(): boolean {
    if (!this.has(CAP.CAPTURE_VIDEO)) return false
    if (!this.has(CAP.HAS_MODES) || this.#inMode(CAMERA_MODE.VIDEO)) return true
    return this.#inMode(CAMERA_MODE.IMAGE, CAMERA_MODE.IMAGE_SURVEY) && this.has(CAP.CAN_CAPTURE_VIDEO_IN_IMAGE_MODE)
  }
  get canCaptureImage(): boolean {
    if (!this.has(CAP.CAPTURE_IMAGE)) return false
    if (!this.has(CAP.HAS_MODES) || this.#inMode(CAMERA_MODE.IMAGE, CAMERA_MODE.IMAGE_SURVEY)) return true
    return this.#inMode(CAMERA_MODE.VIDEO) && this.has(CAP.CAN_CAPTURE_IMAGE_IN_VIDEO_MODE)
  }

  info(key: string): CameraInfo {
    const i = this.information
    return {
      key, model: i ? text(i.model_name) : '', vendor: i ? text(i.vendor_name) : '', known: i !== undefined,
      canCaptureImage: this.canCaptureImage, recording: this.capture && this.capture.video_status > 0, canCaptureVideo: this.canCaptureVideo, hasZoom: this.has(CAP.HAS_BASIC_ZOOM),
      canTrackPoint: this.has(CAP.HAS_TRACKING_POINT), canTrackRectangle: this.has(CAP.HAS_TRACKING_RECTANGLE), hasSettings: !!i?.cam_definition_uri.trim(),
      streams: [...this.streams.values()].sort((a, b) => a.stream_id - b.stream_id).map((s) => ({
        id: s.stream_id, name: s.name, uri: s.uri, type: s.type, encoding: s.encoding, width: s.resolution_h, height: s.resolution_v, framerate: s.framerate,
        source: streamSource(s), pipeline: streamPipeline(s),
      })),
      tracked: this.#tracked(),
    }
  }
  /** only when the camera follows something, says where it is, and has not drawn it into the picture itself */
  #tracked(): Tracked | null {
    const t = this.tracking
    if (!t || t.tracking_status !== 1 || (t.target_data & 2) !== 0 || (t.target_data & 4) === 0) return null
    if (t.tracking_mode === 1 && !Number.isNaN(t.point_x) && !Number.isNaN(t.point_y)) return { shape: 'point', x: t.point_x, y: t.point_y, radius: Number.isNaN(t.radius) ? null : t.radius }
    const r = [t.rec_top_x, t.rec_top_y, t.rec_bottom_x, t.rec_bottom_y]
    if (t.tracking_mode !== 2 || r.some(Number.isNaN)) return null
    return { shape: 'rectangle', x1: Math.min(r[0]!, r[2]!), y1: Math.min(r[1]!, r[3]!), x2: Math.max(r[0]!, r[2]!), y2: Math.max(r[1]!, r[3]!) }
  }

  // ---- what is sent

  /** asks for its information and streams; nothing waits for the answers but the messages themselves */
  static readonly requests: readonly Command[] = [
    { command: MAV_CMD.REQUEST_MESSAGE, params: [MSG_ID.CAMERA_INFORMATION] },
    { command: MAV_CMD.REQUEST_CAMERA_INFORMATION, params: [1] }, // the way before REQUEST_MESSAGE
    { command: MAV_CMD.REQUEST_MESSAGE, params: [MSG_ID.VIDEO_STREAM_INFORMATION] },
  ]
  /** the messages it should keep sending; -1 Hz leaves them alone and 0 stops them */
  intervals(hz: number): Command[] {
    if (hz < 0) return []
    const every = (id: number): Command => ({ command: MAV_CMD.SET_MESSAGE_INTERVAL, params: [id, hz > 0 ? 1e6 / hz : -1] })
    return [
      every(MSG_ID.CAMERA_FOV_STATUS),
      ...(this.has(CAP.HAS_MODES | CAP.HAS_BASIC_ZOOM | CAP.HAS_BASIC_FOCUS) ? [every(MSG_ID.CAMERA_SETTINGS)] : []),
      ...(this.has(CAP.CAPTURE_VIDEO | CAP.CAPTURE_IMAGE) ? [every(MSG_ID.CAMERA_CAPTURE_STATUS)] : []),
    ]
  }
  static readonly trackingInterval: Command = { command: MAV_CMD.SET_MESSAGE_INTERVAL, params: [MSG_ID.CAMERA_TRACKING_IMAGE_STATUS, 1e6 / 5] }
  /** The sequence number keeps a repeated command from taking a second picture. */
  takePicture(): Command { return { command: MAV_CMD.IMAGE_START_CAPTURE, params: [0, 0, 1, this.#sequence++] } }
  static record(on: boolean): Command {
    return { command: on ? MAV_CMD.VIDEO_START_CAPTURE : MAV_CMD.VIDEO_STOP_CAPTURE, params: [0, NaN, NaN, NaN, 0, 0, NaN] }
  }
  /** CAMERA_ZOOM_TYPE CONTINUOUS: -1 to 1, 0 stops */
  static zoom(rate: number): Command { return { command: MAV_CMD.SET_CAMERA_ZOOM, params: [1, rate] } }
  /** x and y from -1 to 1, right and down; undefined when the camera can't */
  track(x1: number, y1: number, x2?: number, y2?: number): Command | undefined {
    const at = (v: number) => (v + 1) / 2
    if (x2 === undefined || y2 === undefined) return this.has(CAP.HAS_TRACKING_POINT) ? { command: MAV_CMD.CAMERA_TRACK_POINT, params: [at(x1), at(y1)] } : undefined
    if (!this.has(CAP.HAS_TRACKING_RECTANGLE)) return undefined
    return { command: MAV_CMD.CAMERA_TRACK_RECTANGLE, params: [at(Math.min(x1, x2)), at(Math.min(y1, y2)), at(Math.max(x1, x2)), at(Math.max(y1, y2))] }
  }

  // ---- the ground in the picture

  /** The camera's own when it has told one. TP compares with NaN, which is never equal, so its NaN is used there. */
  angles(o: FieldOfView): { hfov: number; vfov: number } {
    const own = (v: number | undefined, set: number) => (o.useReported && v !== undefined && !Number.isNaN(v) && v > 0 ? v : set)
    return { hfov: own(this.fov?.hfov, o.hfov), vfov: own(this.fov?.vfov, o.vfov) }
  }
  /** Where on the ground a point of the picture is; altitude above sea level. Undefined when the camera has not told or looks up. */
  imagePoint(x: number, y: number, o: FieldOfView): LatLngAlt | undefined {
    const f = this.fov
    if (!f || (f.lat_image === 0 && f.lon_image === 0) || [f.lat_image, f.lon_image, f.lat_camera, f.lon_camera].some(isUnknown)) return undefined
    const image = { lat: f.lat_image * 1e-7, lng: f.lon_image * 1e-7, alt: f.alt_image * 1e-3 }
    if (x === 0 && y === 0) return image
    const camera = { lat: f.lat_camera * 1e-7, lng: f.lon_camera * 1e-7, alt: f.alt_camera * 1e-3 }
    const height = camera.alt - image.alt
    if (height < 0) return undefined
    const { hfov, vfov } = this.angles(o)
    // 0 is level, pi/2 straight down
    const down = Math.max(0.0001, Math.atan2(height, distanceOf(camera, image)) + (y / 2) * vfov * RAD)
    const out = Math.min((height * Math.cos(down)) / Math.sin(down), 1e5)
    const side = Math.hypot(out, height) * Math.tan((x / 2) * hfov * RAD)
    const bearing = bearingOf(camera, image)
    return { ...newpos(newpos(camera, bearing, out), bearing + 90, side), alt: image.alt }
  }
  /** Unit vector to a point of the picture in the camera's frame: ahead, right, down. TP leaves points on either axis at the center. */
  pointVector(x: number, y: number, o: FieldOfView): Vec3 {
    const { hfov, vfov } = this.angles(o)
    const [vy, vz] = [Math.tan((x * hfov * RAD) / 2), Math.tan((y * vfov * RAD) / 2)]
    const n = Math.hypot(1, vy, vz)
    return [1 / n, vy / n, vz / n]
  }
  /** the same in the earth's frame, when it has told how it is turned */
  pointVectorEarth(x: number, y: number, o: FieldOfView): Vec3 | undefined {
    const q = this.fov?.q
    return q && rotate(q as unknown as Quat, this.pointVector(x, y, o))
  }
  /** what turns the camera to look at that point */
  pointRotation(x: number, y: number, o: FieldOfView): Quat {
    const [vx, vy, vz] = this.pointVector(x, y, o)
    const n = Math.hypot(vy, vz)
    return n === 0 ? [1, 0, 0, 0] : fromAxisAngle([0, -vz / n, vy / n], Math.acos(Math.min(1, vx))) // (1,0,0) x v
  }
}
