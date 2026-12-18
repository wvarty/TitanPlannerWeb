import './video.css'
import { useCallback, useEffect, useState, type KeyboardEvent } from 'react'
import { autoVideoDefaults } from '@tpn/core/camera/auto.ts'
import { addressSource, hereLinkUrl, nativeSource, pipelineSource, withScheme, type VideoSource } from '@tpn/core/camera/stream.ts'
import type { VideoStatus } from '@tpn/core/api/services-video.ts'
import { Button, Card, Checkbox, Dot, Field, MenuButton, Segmented, Select, showError, type MenuEntry } from '../../components/index.ts'
import { useNetwork } from '../../connection/auto-connect.ts'
import { inBrowser } from '../../stores/browser.ts'
import { desktop, readSetting, services, useSetting, writeSetting } from '../../stores/index.ts'
import { show, snapshot, startRecording, stopRecording, useRecording } from '../../video/recording.ts'
import { isShown, OVERLAY, startVideo, stopVideo, useVideo } from '../../video/store.ts'
import { netColors } from '../../windows/checklist/colors.ts'
import { useCaptureDevices } from './devices.ts'

// TP's names for them in video_source
const allKinds = [{ value: 'Camera', label: 'Capture device' }, { value: 'Rtsp', label: 'RTSP stream' }, { value: 'Mjpeg', label: 'MJPEG stream' }, { value: 'Pipeline', label: 'GStreamer pipeline' }] as const
type Kind = (typeof allKinds)[number]['value']
// streams come by RTSP, UDP and TCP, which a browser has not
const kinds = inBrowser ? allKinds.slice(0, 1) : allKinds
const spaced = (name: string): string => name.replace(/([a-z])([A-Z])/g, '$1 $2')

export function statusText(s: VideoStatus): { text: string; tone?: 'good' | 'caution' | 'bad' } {
  if (s.state === 'off') return { text: 'No video started' }
  if (s.state === 'error') return { text: s.error || 'The video stopped', tone: 'bad' }
  if (!isShown(s)) return { text: s.error ? `${s.name} · ${s.error} · trying again` : `${s.name} · connecting…`, tone: 'caution' }
  if (s.quiet) return { text: `${s.name} · no video for ${s.quiet} s`, tone: 'caution' }
  return { text: `${s.name} · Playing, ${s.width} by ${s.height}`, tone: 'good' }
}

export default function Video() {
  const [saved, setKind] = useSetting('video_source', 'Rtsp')
  const kind = (kinds.some((k) => k.value === saved) ? saved : inBrowser ? 'Camera' : 'Rtsp') as Kind
  const status = useVideo((s) => s.hud)
  const [rtsp, setRtsp] = useSetting('rtsp_url', '')
  const [mjpeg, setMjpeg] = useSetting('mjpeg_url', '')
  const [pipeline, setPipeline] = useSetting('gstreamer_url', '')
  const devices = useCaptureDevices(kind === 'Camera')
  const [busy, setBusy] = useState(false)
  const running = status.source !== null && status.state !== 'error'

  const source = (): VideoSource => {
    if (kind === 'Camera') {
      if (!devices.chosen || !devices.format) throw new Error('Choose a capture device and format')
      return { kind: 'device', deviceId: devices.chosen.id, label: devices.chosen.label, ...devices.format }
    }
    if (kind === 'Rtsp') {
      const url = withScheme(rtsp, 'rtsp'), s = addressSource(url)
      if (!url) throw new Error('Enter the stream’s RTSP URL')
      if (!s) throw new Error('The address must be like rtsp://host:8554/stream, udp://:5600 or tcp://host:port')
      setRtsp(url)
      return s
    }
    if (kind === 'Mjpeg') {
      const url = withScheme(mjpeg, 'http'), s = addressSource(url)
      if (!url) throw new Error('Enter the stream’s URL')
      if (!s) throw new Error('The address must be like http://host/stream')
      setMjpeg(url)
      return s
    }
    if (!pipeline.trim()) throw new Error('Enter a GStreamer pipeline')
    return pipelineSource(pipeline)
  }
  const start = async (s?: VideoSource, name?: string): Promise<void> => {
    setBusy(true)
    try {
      const what = s ?? source()
      writeSetting('video_source', kind)
      await startVideo('hud', what, name ?? (kind === 'Camera' ? devices.chosen?.label : undefined))
    } catch (e) { void showError('The video didn’t start', e) } finally { setBusy(false) }
  }
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Enter' && !running) void start() }
  const herelink = (): void => {
    const url = hereLinkUrl(readSetting('herelinkip', ''))
    setRtsp(url)
    void start({ kind: 'rtsp', url }, 'HereLink')
  }
  const { text, tone } = statusText(status)

  return (
    <div className="vtab">
      <Segmented label="Video source" options={kinds} value={kind} onChange={setKind} />
      <Card title={kinds.find((k) => k.value === kind)!.label}>
        {kind === 'Camera' && <Devices devices={devices} />}
        {inBrowser && <p className="t2 s12 m0">RTSP, UDP, MJPEG and GStreamer video needs the desktop app.</p>}
        {kind === 'Rtsp' && (
          <div className="fx g6 wrap">
            <Field onCard className="grow" aria-label="The stream’s URL" placeholder="rtsp://host:8554/stream" value={rtsp} onChange={setRtsp} onKeyDown={onKey} />
            <Button size="small" onClick={herelink}>HereLink</Button>
            <Others start={(url, s, name) => { setRtsp(url); void start(s, name) }} />
          </div>
        )}
        {kind === 'Mjpeg' && <Field onCard aria-label="The stream’s URL" placeholder="http://host/stream, or https://host/live.m3u8" value={mjpeg} onChange={setMjpeg} onKeyDown={onKey} />}
        {kind === 'Pipeline' && <Pipeline value={pipeline} onChange={setPipeline} onKey={onKey} />}
        <div className="fx g8 wrap" style={{ minHeight: 30 }}>
          {running
            ? <Button size="small" variant="danger" onClick={() => void stopVideo('hud').catch((e: unknown) => void showError('The video didn’t stop', e))}>Stop</Button>
            : <Button size="small" variant="primary" disabled={busy} onClick={() => void start()}>Start</Button>}
          <span className="fx g6 s12 grow" role="status"><Dot tone={tone} /><span className="b vstate">{text}</span></span>
          {isShown(status) && <Button size="small" onClick={() => void snapshot('hud')}>Save Picture</Button>}
        </div>
      </Card>
      <OnTheHud />
    </div>
  )
}

/** Other streams that are known: TP's AutoConnect entries, and the servers that announce themselves on this network. */
function Others({ start }: { start: (url: string, s: VideoSource, name: string) => void }) {
  const found = useNetwork((s) => s.services).filter((s) => s.kind === 'rtsp')
  const entries: MenuEntry[] = [
    ...autoVideoDefaults.flatMap((a): MenuEntry[] => {
      const s = nativeSource(a.pipeline)
      if (!s) return []
      const url = s.kind === 'rtp' ? `udp://:${s.port}` : s.kind === 'rtsp' ? s.url : ''
      return [{ label: s.kind === 'rtp' ? `UDP ${s.port}, ${s.codec === 'H265' ? 'H.265' : 'H.264'}` : a.label, onSelect: () => { start(url, s, a.label) } }]
    }),
    ...(found.length ? ['divider' as const] : []),
    ...found.map((f): MenuEntry => {
      const url = `rtsp://${f.host}:${f.port}${f.path ? `/${f.path.replace(/^\//, '')}` : '/'}`
      return { label: `${f.name} (${f.host})`, onSelect: () => { start(url, { kind: 'rtsp', url }, f.name) } }
    }),
  ]
  return <MenuButton className="btn sm" entries={entries} label="Other streams">Others</MenuButton>
}

function Pipeline({ value, onChange, onKey }: { value: string; onChange: (v: string) => void; onKey: (e: KeyboardEvent) => void }) {
  const [gst, setGst] = useState<{ program: string; version: string } | null>()
  const [program, setProgram] = useSetting('gstlaunchexe', '')
  const look = useCallback(() => {
    void services.call('video.gstreamer', {}).then(async (g) => { setGst(g ?? (program ? await services.call('video.gstreamer', { program }) : null)) }, () => { setGst(null) })
  }, [program])
  useEffect(look, [look])
  return (
    <>
      <Field onCard aria-label="GStreamer pipeline" placeholder="videotestsrc ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink" value={value} onChange={onChange} onKeyDown={onKey} />
      {gst && <p className="t3 s12 m0">GStreamer {gst.version}</p>}
      {gst === null && (
        <div className="fx g6 wrap s12">
          <span className="t2 grow">GStreamer isn’t installed. Pipelines that only receive a stream play without it; others need it from gstreamer.freedesktop.org.</span>
          <Button size="small" onClick={look}>Look Again</Button>
          <Field onCard className="grow" aria-label="Path of gst-launch-1.0" placeholder="Path of gst-launch-1.0, when it is somewhere else" value={program} onChange={setProgram} />
        </div>
      )}
    </>
  )
}

function Devices({ devices: d }: { devices: ReturnType<typeof useCaptureDevices> }) {
  return (
    <div className="fx g6 wrap">
      <Select onCard label="Capture device" options={d.list.map((x) => ({ value: x.id, label: x.label }))} value={d.chosen?.id ?? ''} onChange={d.choose} placeholder={d.text} disabled={!d.list.length} width="100%" />
      <Select onCard label="Format" options={d.formats.map((f, i) => ({ value: String(i), label: `${f.width} x ${f.height}  ${f.fps.toFixed(2)} fps` }))} value={d.formats.length ? String(d.index) : ''} onChange={(v) => { d.chooseFormat(Number(v)) }}
        placeholder={d.formatText} disabled={!d.formats.length} style={{ flex: 1 }} />
      <Button size="small" onClick={d.refresh}>Refresh</Button>
    </div>
  )
}

function OnTheHud() {
  const [marks, setMarks] = useSetting(OVERLAY, true)
  const [color, setColor] = useSetting('hudcolor', '')
  const recording = useRecording()
  // TP's is LightGray until one is chosen
  const now = color || 'LightGray'
  const folder = (): void => {
    if (recording.path) show(recording.path); else void desktop.call('app.info', {}).then(({ logDir }) => { show(logDir) }, console.error)
  }
  return (
    <Card title="On the HUD">
      <div className="kv"><span className="t2 grow">HUD overlay</span><span className="kbd">Alt H</span><Checkbox label="HUD overlay" checked={marks} onChange={setMarks} /></div>
      <div className="kv"><span className="t2 grow">OSD color</span><i className="vswatch" style={{ background: now.toLowerCase() }} />
        <Select onCard label="OSD color" options={netColors.map((c) => ({ value: c, label: spaced(c) }))} value={now} onChange={setColor} width={120} /></div>
      <div className="kv" title={recording.state === 'on' ? 'Recording to the log folder' : 'Saves the HUD and its video to the log folder'}><span className="t2 grow">Record the HUD</span>
        <Checkbox label="Record the HUD" checked={recording.state !== 'off'} disabled={recording.state === 'ending'} onChange={(on) => void (on ? startRecording() : stopRecording())} />
        <Button size="small" onClick={folder}>Open Folder</Button></div>
      {recording.state !== 'off' && <p className="t3 s12 m0" role="status">{recording.state === 'on' ? 'Recording to the log folder' : 'Finishing the recording…'}</p>}
    </Card>
  )
}
