import './video.css'
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cameraDefaults, cameraUrl } from '@tgcs/core/api/services-camera.ts'
import { autoVideoDefaults } from '@tgcs/core/camera/auto.ts'
import { addressSource, hereLinkUrl, nativeSource, pipelineSource, withScheme, type VideoSource } from '@tgcs/core/camera/stream.ts'
import { Button, Card, Checkbox, cx, Field, MenuButton, Select, showError, type MenuEntry } from '../../components/index.ts'
import { useNetwork } from '../../connection/auto-connect.ts'
import { DesktopDownload } from '../../connection/DesktopDownload.tsx'
import { keysText } from '../../shell/shortcut-list.ts'
import { inBrowser } from '../../stores/browser.ts'
import { desktop, readSetting, services, useSetting, writeSetting } from '../../stores/index.ts'
import { useFromLaptop } from '../../video/feed.ts'
import { show, snapshot, startRecording, stopRecording, useRecording } from '../../video/recording.ts'
import { isShown, OVERLAY, startVideo, stopVideo, useVideo } from '../../video/store.ts'
import { token, useTokens } from '../../theme/tokens.ts'
import { netColors } from '../../windows/checklist/colors.ts'
import { useCaptureDevices } from './devices.ts'
import { statusText } from './status.ts'

// TP's names for them in video_source, and in its Source list
const allKinds = [{ value: 'Camera', label: 'Capture device' }, { value: 'Rtsp', label: 'RTSP stream' }, { value: 'Mjpeg', label: 'MJPEG stream' }, { value: 'Pipeline', label: 'GStreamer pipeline' }] as const
type Kind = (typeof allKinds)[number]['value']
// streams come by RTSP, UDP and TCP, which a browser has not
const kinds = inBrowser ? allKinds.slice(0, 1) : allKinds
const spaced = (name: string): string => name.replace(/([a-z])([A-Z])/g, '$1 $2')
/** A color, by its name or as it is written, as #rrggbb: a canvas says so. Nothing where there is none. */
let pen: CanvasRenderingContext2D | null | undefined
function hexOf(color: string): string {
  pen ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!pen) return ''
  // one it does not know leaves what was there: its own first color then, and not the last one asked for
  pen.reset()
  pen.fillStyle = color
  return String(pen.fillStyle).toLowerCase()
}
/** TP DefaultPipeline: what the Pipeline has until one is written */
const DEFAULT_PIPELINE = 'videotestsrc ! video/x-raw, width=1280, height=720, framerate=30/1 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink'

/** A row of a card: its name, what is set, and a button beside it where there is one. TP AddRow. */
const Line = ({ name, children, more }: { name: string; children: ReactNode; more?: ReactNode }) => (
  <><span className="t2 nw">{name}</span><div className={cx('fx g6', more === undefined && 'wide')} style={{ minWidth: 0 }}>{children}</div>{more}</>
)

/** TP Controls/FlightPlannerVideoOptions.cs: how the video is and its Start across the top, the source, and what the HUD does with it. */
export default function Video() {
  return useFromLaptop((s) => s.on) ? <FromLaptop /> : <OwnVideo />
}
/** Joined to a laptop: its video, which is started and stopped there. */
function FromLaptop() {
  const status = useVideo((s) => s.hud), { text, tone } = statusText(status)
  return (
    <div className="vtab">
      <div className="vtop"><div className="vstatus" role="status"><i className={cx('vdot', tone)} /><span className="vstate">{text}</span></div></div>
      <p className="t2 m0">The laptop’s video is shown behind the HUD. Start and stop it on the laptop.</p>
      <Display />
    </div>
  )
}
function OwnVideo() {
  const [saved, setKind] = useSetting('video_source', 'Rtsp')
  const kind = (kinds.some((k) => k.value === saved) ? saved : inBrowser ? 'Camera' : 'Rtsp') as Kind
  const status = useVideo((s) => s.hud)
  const [rtsp, setRtsp] = useSetting('rtsp_url', '')
  const [mjpeg, setMjpeg] = useSetting('mjpeg_url', '')
  const [pipeline, setPipeline] = useSetting('gstreamer_url', DEFAULT_PIPELINE)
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
  const herelink = (): void => { setRtsp(hereLinkUrl(readSetting('herelinkip', ''))) }
  const { text, tone } = statusText(status)

  return (
    <div className="vtab">
      <div className="vtop">
        <div className="vstatus" role="status"><i className={cx('vdot', tone)} /><span className="vstate">{text}</span></div>
        {running
          ? <Button className="vgo" variant="danger" onClick={() => void stopVideo('hud').catch((e: unknown) => void showError('The video didn’t stop', e))}>Stop</Button>
          : <Button className="vgo" variant="go" disabled={busy} onClick={() => void start()}>Start</Button>}
      </div>
      <Card title="Video Source">
        <div className="vrows">
          <Line name="Source"><Select onCard label="Source" options={kinds} value={kind} onChange={setKind} width="100%" /></Line>
          {kind === 'Camera' && <Devices devices={devices} />}
          {inBrowser && <p className="t2 s12 m0 wide">RTSP, UDP, MJPEG and GStreamer video needs the desktop app. <DesktopDownload from="video" /></p>}
          {kind === 'Rtsp' && (
            <Line name="URL" more={<span className="fx g6"><Button variant="accent" onClick={herelink}>HereLink</Button><Others start={(url, s, name) => { setRtsp(url); void start(s, name) }} /></span>}>
              <Field onCard className="grow" aria-label="The stream’s URL" placeholder="rtsp://host:8554/stream" value={rtsp} onChange={setRtsp} onKeyDown={onKey} />
            </Line>
          )}
          {kind === 'Mjpeg' && <Line name="URL"><Field onCard className="grow" aria-label="The stream’s URL" placeholder="http://host/stream, or https://host/live.m3u8" value={mjpeg} onChange={setMjpeg} onKeyDown={onKey} /></Line>}
          {kind === 'Pipeline' && <Pipeline value={pipeline} onChange={setPipeline} onKey={onKey} />}
        </div>
      </Card>
      <div className="vpair">
        <Display />
        <Recording shown={isShown(status)} />
      </div>
    </div>
  )
}

/**
 * Other streams that are known: TP's AutoConnect entries, and the servers that announce themselves on this network. In the
 * place of TP's SkyViper, by the maintainer, the camera of this computer's simulator (the SITL screen's, at its usual port).
 */
function Others({ start }: { start: (url: string, s: VideoSource, name: string) => void }) {
  const found = useNetwork((s) => s.services).filter((s) => s.kind === 'rtsp')
  const entries: MenuEntry[] = [
    ...autoVideoDefaults.flatMap((a): MenuEntry[] => {
      if (a.label === 'SkyViper') {
        const url = cameraUrl(cameraDefaults.port)
        return [{ label: 'SITL', onSelect: () => { start(url, { kind: 'rtsp', url }, 'SITL') } }]
      }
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
  return <MenuButton className="btn" entries={entries} label="Other streams">Others</MenuButton>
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
      <Line name="Pipeline"><Field onCard className="grow" aria-label="GStreamer pipeline" placeholder={DEFAULT_PIPELINE} value={value} onChange={onChange} onKeyDown={onKey} /></Line>
      {gst && <p className="t3 s12 m0 wide">GStreamer {gst.version}</p>}
      {gst === null && (
        <div className="fx g6 wrap s12 wide">
          <span className="t2 grow">GStreamer not installed (gstreamer.freedesktop.org)</span>
          <Button size="small" onClick={look}>Look Again</Button>
          <Field onCard className="grow" aria-label="Path of gst-launch-1.0" placeholder="Path of gst-launch-1.0, when it is somewhere else" value={program} onChange={setProgram} />
        </div>
      )}
    </>
  )
}

function Devices({ devices: d }: { devices: ReturnType<typeof useCaptureDevices> }) {
  return (
    <>
      <Line name="Device" more={<Button variant="accent" onClick={d.refresh}>Refresh</Button>}>
        <Select onCard label="Capture device" options={d.list.map((x) => ({ value: x.id, label: x.label }))} value={d.chosen?.id ?? ''} onChange={d.choose} placeholder={d.text} disabled={!d.list.length} width="100%" />
      </Line>
      <Line name="Format">
        <Select onCard label="Format" options={d.formats.map((f, i) => ({ value: String(i), label: `${f.width} x ${f.height}  ${f.fps.toFixed(2)} fps` }))} value={d.formats.length ? String(d.index) : ''} onChange={(v) => { d.chooseFormat(Number(v)) }}
          placeholder={d.formatText} disabled={!d.formats.length} width="100%" />
      </Line>
    </>
  )
}

/** What the HUD draws over the video. */
function Display() {
  const [marks, setMarks] = useSetting(OVERLAY, true)
  const [color, setColor] = useSetting('hudcolor', '')
  // Until one is chosen the HUD has the theme's own (hud.text), white: the list says which of its names that is, and
  // choosing that one is choosing none. TP's is LightGray until one is chosen, by the maintainer white.
  const theme = useTokens((s) => s.all)
  const own = useMemo(() => {
    const hex = hexOf(token('hud.text'))
    return netColors.find((c) => hexOf(c) === hex) ?? 'White'
  }, [theme])
  const now = color || own
  return (
    <Card title="Display">
      <Checkbox checked={marks} onChange={setMarks}>{`HUD Overlay (${keysText('Alt+H')})`}</Checkbox>
      <div className="vrows">
        <Line name="OSD Color"><i className="vswatch" style={{ background: now.toLowerCase() }} /><Select onCard label="OSD Color" options={netColors.map((c) => ({ value: c, label: c === own ? `${spaced(c)} (default)` : spaced(c) }))} value={now} onChange={(c) => setColor(c === own ? '' : c)} width="100%" /></Line>
      </div>
    </Card>
  )
}
/** The HUD with its video, to the log folder. `shown`: there is a picture, which Save Picture (not TP's) keeps. */
function Recording({ shown }: { shown: boolean }) {
  const recording = useRecording()
  const folder = (): void => {
    if (recording.path) show(recording.path); else void desktop.call('app.info', {}).then(({ logDir }) => { show(logDir) }, console.error)
  }
  return (
    <Card title="Recording">
      <div className="fx g8 wrap">
        {recording.state === 'off'
          ? <Button className="vrec" variant="go" onClick={() => void startRecording()}>Record HUD</Button>
          : <Button className="vrec" variant="danger" disabled={recording.state === 'ending'} onClick={() => void stopRecording()}>Stop Recording</Button>}
        <Button variant="accent" onClick={folder}>Open Folder</Button>
        {shown && <Button onClick={() => void snapshot('hud')}>Save Picture</Button>}
      </div>
      <p className="s12 m0" role="status">{recording.state === 'on' ? 'Recording to the log folder' : recording.state === 'ending' ? 'Finishing the recording…' : 'Saves the HUD and its video to the log folder'}</p>
    </Card>
  )
}
