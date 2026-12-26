import { useEffect, useRef, useState } from 'react'
import { Link, TlogFile, TlogPlayer } from '@tgcs/core/link/index.ts'
import { Button, Checkbox, NumberField, ProgressBar, showError, Slider, toast } from '../components/index.ts'
import { hudData } from '../fly/hud/data.ts'
import { css, token } from '../theme/tokens.ts'
import { defaultHudOptions, type HudOptions } from '../hud/index.ts'
import { services } from '../stores/clients.ts'
import { readSetting, useSetting, writeSetting } from '../stores/settings.ts'
import { useUnits } from '../stores/units.ts'
import { fileName, filmSize, HudPainter, recordType, show } from './recording.ts'

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const none = new Map()
/** TP OSDVideo.Designer.cs hud1: the Legacy one, white, with an orange target heading */
const osd = (): HudOptions => ({ ...defaultHudOptions, style: 'legacy', color: token('hud.videoText'), target: token('hud.videoTarget') })
/** Draws the HUD of a telemetry log over a film, as a new film. TP OSDVideo.cs */
export default function OsdVideo() {
  const units = useUnits()
  const preview = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null)
  const [film, setFilm] = useState<{ name: string; url: string }>(), [log, setLog] = useState<{ name: string; player: TlogPlayer }>()
  const [full, setFull] = useSetting('OSDVideo_FullRes', true)
  const [offset, setOffset] = useState(() => readSetting('OSDVideo_offset', 0))
  const [at, setAt] = useState(0), [length, setLength] = useState(0), [running, setRunning] = useState(false)
  const cancel = useRef<(() => void) | undefined>(undefined), painter = useRef<HudPainter>(undefined)
  useEffect(() => () => { if (film) URL.revokeObjectURL(film.url) }, [film])
  useEffect(() => () => { log?.player.stop() }, [log])
  useEffect(() => () => { cancel.current?.() }, [])

  const draw = (): void => {
    const v = video.current, host = preview.current
    if (!v?.videoWidth || !host) return
    const scale = full ? 1 : Math.min(1, 640 / v.videoWidth), size = filmSize(v.videoWidth * scale, v.videoHeight * scale)
    if (painter.current?.canvas.width !== size.width || painter.current.canvas.height !== size.height) {
      painter.current = new HudPainter(size.width, size.height)
      painter.current.canvas.style.cssText = 'width:100%;display:block'
      host.replaceChildren(painter.current.canvas)
    }
    if (log) {
      const time = log.player.log.start + (offset + v.currentTime) * 1000, ahead = time - log.player.link.logTime
      if (ahead >= 0 && ahead < 2000) log.player.advanceTo(time); else log.player.seek(time)
    }
    const vehicle = log?.player.link.visibleVehicles[0]
    const data = hudData((vehicle?.state ?? {}) as unknown as Record<string, unknown>, undefined, none, units, { warnVolts: 0, warnPercent: 0, cells: 0, items: [] }, vehicle !== undefined)
    painter.current.draw({ data, options: osd(), free: false, marks: vehicle !== undefined }, { image: v, width: v.videoWidth, height: v.videoHeight })
    setAt(v.currentTime)
  }
  useEffect(() => { if (!running) draw() })

  const openLog = async (f: File): Promise<void> => {
    try {
      const file = new TlogFile(new Uint8Array(await f.arrayBuffer())), link = new Link({ id: 'osd-video', label: f.name, kind: 'playback' })
      setLog({ name: f.name, player: new TlogPlayer(file, link) })
    } catch (e) { void showError('The log didn’t open', e) }
  }
  const start = async (): Promise<void> => {
    const v = video.current, type = recordType()
    if (!v || !film || !log) return
    setRunning(true)
    let file: { id: number; path: string } | undefined, kept = false
    try {
      if (!type) throw new Error('This system can’t write video')
      v.currentTime = 0
      draw()
      const stream = painter.current!.canvas.captureStream(), recorder = new MediaRecorder(stream, { mimeType: type[1], videoBitsPerSecond: 12_000_000 })
      file = await services.call('video.create', { extension: type[0], name: `${film.name.replace(/\.[^.]+$/, '')}-overlay` })
      const { id } = file
      let writing: Promise<unknown> = Promise.resolve(), canceled = false, over = (): void => {}
      const ended = new Promise<void>((r) => { over = r }), stopped = new Promise<void>((r) => { recorder.onstop = () => { r() } })
      recorder.ondataavailable = ({ data }) => { writing = writing.then(async () => services.call('video.write', { id, data: new Uint8Array(await data.arrayBuffer()) })) ; writing.catch(() => { over() }) }
      cancel.current = () => { canceled = true; over() }
      const next = (): void => { v.requestVideoFrameCallback(() => { draw(); if (!v.ended && !canceled) next() }) }
      v.onended = over
      recorder.start(1000)
      next()
      await v.play()
      await ended
      v.pause()
      recorder.stop()
      await stopped
      await writing
      kept = !canceled
      stream.getTracks().forEach((t) => { t.stop() })
    } catch (e) { kept = false; void showError('The film wasn’t made', e) } finally {
      cancel.current = undefined
      if (file) await services.call('video.close', { id: file.id, keep: kept }).catch(console.error)
      if (file && kept) { const { path } = file; toast({ key: 'osd', title: 'The HUD is on the film', text: fileName(path), action: { label: 'Open Folder', run: () => { show(path) } } }) }
      setRunning(false)
    }
  }
  const choose = (label: string, accept: string, name: string | undefined, take: (f: File) => void) => (
    <label className="fx g8"><span className="btn sm">{label}</span><input type="file" style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }} accept={accept} aria-label={label} disabled={running} onChange={(e) => { const f = e.target.files?.[0]; if (f) take(f) }} /><span className="t2 grow el">{name ?? 'None chosen'}</span></label>
  )
  return (
    <div className="col g8">
      {choose('Browse Video', '.mp4,.webm,.mov,.mkv,.avi,.mpg,.mpeg,.mpe,video/*', film?.name, (f) => { setFilm({ name: f.name, url: URL.createObjectURL(f) }) })}
      {choose('Browse Tlog', '.tlog', log?.name, (f) => void openLog(f))}
      <div className="kv"><span className="t2 grow">Time offset in seconds: where in the log the film begins</span><NumberField aria-label="Time offset in seconds" width={110} value={offset} decimals={1} step={1} disabled={running} onChange={(v) => { setOffset(v); writeSetting('OSDVideo_offset', v) }} /></div>
      <Checkbox checked={full} disabled={running} onChange={setFull}>Full Res</Checkbox>
      <video ref={video} src={film?.url} muted playsInline preload="auto" style={{ display: 'none' }} onLoadedMetadata={(e) => { setLength(e.currentTarget.duration); e.currentTarget.currentTime = 0.001 }} onSeeked={() => { if (!running) draw() }}
        onError={() => { if (film) void showError('The film can’t be played', new Error('MP4 (H.264, H.265) and WebM films can. Convert an AVI or MPEG film to MP4 first.')) }} />
      <div ref={preview} style={{ background: css('video.background'), minHeight: film ? 0 : 120 }} />
      {running ? <div className="fx g8"><ProgressBar value={length ? (at / length) * 100 : 0} label="Making the film" /><Button size="small" onClick={() => cancel.current?.()}>Cancel</Button></div>
        : <div className="fx g8"><Slider label="Playback timeline" min={0} max={Math.max(length, 0.1)} step={0.1} value={at} disabled={!film} onChange={(t) => { if (video.current) video.current.currentTime = t }} /><span className="n nw s12">{clock(at)} / {clock(length)}</span></div>}
      <div className="fx g8"><span className="t3 s12 grow">Saved to the log folder, without sound</span><Button variant="primary" disabled={!film || !log || running} onClick={() => void start()}>Start</Button></div>
    </div>
  )
}
