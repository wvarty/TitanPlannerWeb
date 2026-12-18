/**
 * Where a video comes from. `rtsp`, `rtp`, `mpegts`, `tcp` and `mjpeg` are received by the planner itself; `pipeline` needs
 * GStreamer; `device` is opened by the window that shows it.
 */
export type VideoSource =
  | { kind: 'device'; deviceId: string; label: string; width: number; height: number; fps: number }
  | { kind: 'rtsp'; url: string }
  | { kind: 'rtp'; port: number; codec: 'H264' | 'H265' }
  | { kind: 'mpegts'; port: number }
  | { kind: 'tcp'; host: string; port: number }
  | { kind: 'mjpeg'; url: string }
  | { kind: 'hls'; url: string }
  | { kind: 'pipeline'; text: string }

/** the fields of VIDEO_STREAM_INFORMATION that say where the stream is */
export interface StreamAddress { type: number; encoding: number; uri: string }
/** VIDEO_STREAM_TYPE */
const TYPE = { RTSP: 0, RTPUDP: 1, TCP_MPEG: 2, MPEG_TS: 3 }
const H265 = 2

const tail = 'queue max-size-buffers=1 leaky=2 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink sync=false'
/** The video tab's RTSP pipeline. TP FlightPlannerVideoOptions.cs RtspPipeline. */
export const rtspPipeline = (url: string): string =>
  `rtspsrc location=${url} udp-reconnect=1 timeout=0 do-retransmission=false ! application/x-rtp ! decodebin3 ! ${tail}`
/** TP DefaultPipeline */
export const defaultPipeline = 'videotestsrc ! video/x-raw, width=1280, height=720, framerate=30/1 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink'
/** What AutoConnect's UDP entries start. TP AutoConnect.cs */
export const rtpPipeline = (port: number, codec: 'H264' | 'H265'): string =>
  `udpsrc port=${port} buffer-size=90000 ! application/x-rtp,media=(string)video,clock-rate=(int)90000,encoding-name=(string)${codec} ! decodebin3 ! ${tail}`

/** the URI of a UDP stream should be the port alone; "udp://127.0.0.1:5600" is taken too */
function portOf(uri: string): number | undefined {
  const text = /^\s*\d+\s*$/.test(uri) ? uri : /:(\d+)/.exec(uri)?.[1]
  const port = Number(text)
  return text !== undefined && port >= 1 && port <= 65535 ? port : undefined
}
const tcpOf = (uri: string) => {
  const m = /^(?:.*:\/\/)?([^:/]+):(\d+)/.exec(uri)
  return m && { host: m[1]!, port: Number(m[2]) }
}
const rtspUrl = (uri: string) => `rtsp://${uri.replace(/^.*:\/\//, '')}`

/** The pipeline of a camera's stream; empty when its address can't be used. TP CameraProtocol.GStreamerPipeline. */
export function streamPipeline({ type, encoding, uri }: StreamAddress): string {
  if (uri.startsWith('gst://')) return uri.slice(6)
  const port = portOf(uri)
  switch (type) {
    case TYPE.RTSP:
      return `rtspsrc location=${rtspUrl(uri)} latency=41 udp-reconnect=1 timeout=0 do-retransmission=false ! application/x-rtp ! decodebin3 ! queue leaky=2 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink sync=false`
    case TYPE.RTPUDP: // an encoding it doesn't know is taken for H.264
      return port === undefined ? '' : rtpPipeline(port, encoding === H265 ? 'H265' : 'H264')
    case TYPE.TCP_MPEG: {
      const at = tcpOf(uri)
      return at ? `tcpclientsrc host=${at.host} port=${at.port} ! decodebin ! ${tail}` : ''
    }
    case TYPE.MPEG_TS:
      return port === undefined ? '' : `udpsrc port=${port} buffer-size=90000 ! tsparse ! tsdemux ! decodebin ! ${tail}`
    default:
      return ''
  }
}

/** The same without GStreamer, for what this planner receives by itself. */
export function streamSource({ type, encoding, uri }: StreamAddress): VideoSource | undefined {
  if (uri.startsWith('gst://')) return pipelineSource(uri.slice(6))
  const port = portOf(uri)
  switch (type) {
    case TYPE.RTSP: return { kind: 'rtsp', url: rtspUrl(uri) }
    case TYPE.RTPUDP: return port === undefined ? undefined : { kind: 'rtp', port, codec: encoding === H265 ? 'H265' : 'H264' }
    case TYPE.TCP_MPEG: {
      const at = tcpOf(uri)
      return at ? { kind: 'tcp', ...at } : undefined
    }
    case TYPE.MPEG_TS: return port === undefined ? undefined : { kind: 'mpegts', port }
    default: return undefined
  }
}

/** A pipeline as a source: one of TP's own becomes what it receives, so that it plays without GStreamer. */
export function pipelineSource(text: string): VideoSource {
  return nativeSource(text) ?? { kind: 'pipeline', text: text.trim() }
}
/** What a pipeline receives, when it only receives and shows; undefined when it does anything of its own. */
export function nativeSource(text: string): VideoSource | undefined {
  const parts = text.split(/\s!\s/).map((p) => p.trim())
  const head = parts[0] ?? ''
  const prop = (name: string) => new RegExp(`(?:^|\\s)${name}="?([^"\\s]+)`).exec(head)?.[1]
  const shows = /^(?:application\/x-rtp.*|decodebin3?|parsebin|rtpjitterbuffer.*|rtph26[45]depay|h26[45]parse|avdec_h26[45]|rtpjpegdepay|jpegdec|tsparse|tsdemux|queue.*|videoconvert|video\/x-raw,\s*format=BGRA|appsink.*)$/
  if (parts.length < 3 || !parts.slice(1).every((p) => shows.test(p))) return undefined
  const location = prop('location')
  if (/^rtspsrc\s/.test(head) && location?.startsWith('rtsp://')) return { kind: 'rtsp', url: location }
  const port = Number(prop('port'))
  if (!(port >= 1 && port <= 65535)) return undefined
  const host = prop('host')
  if (/^tcpclientsrc\s/.test(head) && host) return { kind: 'tcp', host, port }
  if (!/^udpsrc\s/.test(head) || prop('multicast-group')) return undefined
  if (parts.some((p) => p.startsWith('tsdemux'))) return { kind: 'mpegts', port }
  const codec = /encoding-name=(?:\(string\))?(H26[45])/.exec(text)?.[1] ?? /rtp(h26[45])depay/.exec(text)?.[1]?.toUpperCase()
  return codec ? { kind: 'rtp', port, codec: codec as 'H264' | 'H265' } : undefined
}

/** An address someone typed: by its scheme, RTSP when it has none. */
export function addressSource(text: string): VideoSource | undefined {
  const address = text.trim()
  const m = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(address)
  const scheme = m?.[1]?.toLowerCase() ?? 'rtsp'
  const rest = m?.[2] ?? address
  if (!rest) return undefined
  if (scheme === 'rtsp' || scheme === 'rtspt' || scheme === 'rtspu') return { kind: 'rtsp', url: `rtsp://${rest}` }
  if (scheme === 'http' || scheme === 'https') return httpSource(`${scheme}://${rest}`)
  const port = portOf(rest) // "udp://@:5600" is VLC's way to say it
  if (scheme === 'rtp' && port) return { kind: 'rtp', port, codec: 'H264' }
  // whatever comes: transport stream, RTP with either codec, or bare H.264
  if (scheme === 'udp' && port) return { kind: 'mpegts', port }
  const tcp = scheme === 'tcp' ? tcpOf(rest) : null
  return tcp ? { kind: 'tcp', ...tcp } : undefined
}
/** HLS by its playlist's name, else MJPEG */
export const httpSource = (url: string): VideoSource => ({ kind: /\.m3u8(?:[?#]|$)/i.test(url) ? 'hls' : 'mjpeg', url })
/** TP adds the scheme when there is none. */
export const withScheme = (url: string, scheme: string): string => (url.trim() === '' || url.includes('://') ? url.trim() : `${scheme}://${url.trim()}`)
/** TP's HereLink button. 192.168.43.1 is the ground unit on its own hotspot. */
export const hereLinkUrl = (ip: string): string => `rtsp://${ip.trim() || '192.168.43.1'}:8554/fpv_stream`
/** what the status calls a source */
export const sourceName = (s: VideoSource): string =>
  ({ device: 'Capture device', rtsp: 'RTSP stream', rtp: 'Video stream', mpegts: 'Video stream', tcp: 'Video stream', mjpeg: 'MJPEG stream', hls: 'HLS stream', pipeline: 'GStreamer pipeline' })[s.kind]
