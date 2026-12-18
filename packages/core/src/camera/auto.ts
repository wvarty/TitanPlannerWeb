/** TP's AutoConnect entries for video: UDP ports that are listened on, and streams that are opened at launch. AutoConnect.cs */
import { nativeSource, rtpPipeline, type VideoSource } from './stream.ts'

export interface AutoVideo { label: string; enabled: boolean; port: number; inbound: boolean; pipeline: string }
const rtp = (port: number, codec: 'H264' | 'H265'): AutoVideo => ({ label: `Video udp ${port} ${codec.toLowerCase()}`, enabled: true, port, inbound: true, pipeline: rtpPipeline(port, codec) })
const tail = 'application/x-rtp ! decodebin3 ! queue max-size-buffers=1 leaky=2 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink sync=false'
const rtsp = (label: string, port: number, location: string, options: string): AutoVideo => ({ label, enabled: false, port, inbound: false, pipeline: `rtspsrc location=${location} ${options} ! ${tail}` })
const herelink = 'latency=41 udp-reconnect=1 timeout=0 do-retransmission=false'
export const autoVideoDefaults: readonly AutoVideo[] = [
  rtp(5000, 'H264'), rtp(5100, 'H264'), rtp(5600, 'H264'), rtp(5601, 'H265'),
  rtsp('SkyViper', 554, 'rtsp://192.168.99.1/media/stream2', 'debug=false buffer-mode=1 latency=100 ntp-time-source=3'),
  rtsp('HereLink Wifi', 8554, 'rtsp://192.168.43.1:8554/fpv_stream', herelink),
  rtsp('HereLink GCS', 8554, 'rtsp://192.168.0.10:8554/H264Video', herelink),
]

/** The AutoConnect setting's video entries; its defaults when it was never kept or can't be read. Format 1 is video, Direction 0 inbound. */
export function autoVideo(json: string): readonly AutoVideo[] {
  if (!json.trim()) return autoVideoDefaults
  try {
    const list: unknown = JSON.parse(json)
    if (!Array.isArray(list)) return autoVideoDefaults
    return list.flatMap((e: Record<string, unknown> | null): AutoVideo[] => {
      if (!e || (e['Format'] !== 1 && e['Format'] !== 'Video') || typeof e['ConfigString'] !== 'string') return []
      return [{
        label: String(e['Label'] ?? 'Video'), enabled: e['Enabled'] === true, port: Number(e['Port']) || 0,
        inbound: e['Direction'] === 0 || e['Direction'] === 'Inbound', pipeline: e['ConfigString'],
      }]
    })
  } catch {
    return autoVideoDefaults
  }
}
/** What to listen for, and what to open at once. */
export function autoSources(list: readonly AutoVideo[]): { listen: { port: number; codec: 'H264' | 'H265'; label: string }[]; open: { source: VideoSource; label: string }[] } {
  const on = list.filter((e) => e.enabled)
  return {
    listen: on.filter((e) => e.inbound).flatMap((e) => {
      const s = nativeSource(e.pipeline)
      return s?.kind === 'rtp' ? [{ port: s.port, codec: s.codec, label: e.label }] : []
    }),
    open: on.filter((e) => !e.inbound).map((e) => ({ source: nativeSource(e.pipeline) ?? { kind: 'pipeline' as const, text: e.pipeline }, label: e.label })),
  }
}
