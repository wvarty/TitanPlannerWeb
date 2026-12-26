/** How the vibration of a flight went over time. TP Controls/SpectrogramUI.cs. */
import './analysis.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FftSource, SpectrogramResult } from '@tgcs/core/api/services-logs.ts'
import { Button, EmptyState, NumberField, ProgressBar, Select } from '../components/index.ts'
import { services } from '../stores/index.ts'
import { sinceText } from './model.ts'
import { chooseLog, fileName } from './open.tsx'
import { colorScale, paintSpectrogram, SIZES } from './spectrum.ts'
import { useAsked, useOpenLog } from './use-log.ts'

const none: FftSource[] = []
const AXES = ['X', 'Y', 'Z'] as const
export default function Spectrogram() {
  const [path, setPath] = useState<string>()
  const opening = useOpenLog(path)
  const id = opening.state === 'open' ? opening.info.id : undefined
  const all = useAsked<FftSource[] | undefined>(id, true, (id) => services.call('logs.fftSources', { id }), undefined)
  const sources = useMemo(() => (all ?? none).filter((s) => s.kind !== 'imu'), [all])
  const [chosen, setChosen] = useState('')
  const source = sources.find((s) => s.id === chosen) ?? sources.find((s) => s.sensor === 'GYR') ?? sources[0]
  const [size, setSize] = useState(1024)
  const [min, setMin] = useState(-80)
  const [max, setMax] = useState(-20)
  const [made, setMade] = useState<(SpectrogramResult | string)[]>([])
  const [busy, setBusy] = useState<number>()
  useEffect(() => {
    setMade([])
    if (id === undefined || !source) return
    const stop = new AbortController()
    void (async () => {
      setBusy(0)
      for (const axis of [0, 1, 2]) {
        const r = await services.call('logs.spectrogram', { id, source: source.id, axis, size }, { signal: stop.signal, onProgress: (p) => setBusy((axis * 100 + p.percent) / 3) }).catch((e: unknown) => (e instanceof Error ? e.message : String(e)))
        if (stop.signal.aborted) return
        setMade((m) => [...m, r])
      }
      setBusy(undefined)
    })()
    return () => stop.abort()
  }, [id, source, size])
  return (
    <div className="col g8 la">
      <div className="fx g10 wrap">
        <Button size="small" variant="primary" tip="A log that has batches of IMU samples, or raw IMU data" onClick={() => void chooseLog('Open Log').then((p) => p && setPath(p))}>Open Log</Button>
        <Select small label="Sensor" width={190} disabled={!sources.length} placeholder="Sensor" value={source?.id} onChange={setChosen} options={sources.map((s) => ({ value: s.id, label: s.name, hint: `${Math.round(s.rate)} Hz` }))} />
        <label className="fx g6 s12">Samples<Select small label="Samples" width={86} value={size} onChange={setSize} options={SIZES.map((v) => ({ value: v, label: String(v) }))} /></label>
        <NumberField small width={130} start="Colors from" aria-label="Colors from" min={-1000} max={1000} value={min} onChange={setMin} />
        <i className="la-scale" style={{ background: colorScale }} aria-hidden="true" />
        <NumberField small width={100} start="to" unit="dB" aria-label="Colors to" min={-1000} max={1000} value={max} onChange={setMax} />
        <span className="t2 s12 el grow">{path && fileName(path)}</span>
      </div>
      {(opening.state === 'opening' || busy !== undefined) && <ProgressBar value={opening.state === 'opening' ? opening.percent : busy ?? -1} label="Working out the frequencies" />}
      {source ? <div className="grow col g8">{made.map((m, i) => (typeof m === 'string' ? <div key={i} className="grow lb none rd s12">{AXES[i]}: {m}</div> : <Picture key={i} name={`${source.name} ${AXES[i]}`} r={m} min={min} max={max} />))}</div> : (
        <div className="grow lb none"><EmptyState icon={all || opening.state === 'failed' ? 'warn' : 'folder'} title={all ? 'Nothing to work with' : opening.state === 'failed' ? 'The log could not be read' : path ? 'Reading…' : 'No log is open'}>
          {opening.state === 'failed' ? opening.error : all ? 'The log has no batches or raw data of a gyro or an accelerometer.' : 'Open a log that has batches of IMU samples, or raw IMU data. FFT Setup, under Optional Hardware, has the vehicle record them.'}
        </EmptyState></div>
      )}
    </div>
  )
}
function Picture({ name, r, min, max }: { name: string; r: SpectrogramResult; min: number; max: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [at, setAt] = useState<string>()
  const columns = r.times.length, rows = r.freq.length
  useEffect(() => {
    const c = canvas.current
    if (c && columns && rows) c.getContext('2d')?.putImageData(new ImageData(paintSpectrogram(r.db, columns, rows, min, max), columns, rows), 0, 0)
  }, [r, columns, rows, min, max])
  const top = r.freq.at(-1) ?? 0, start = (r.times[0] ?? 0) / 1000, end = (r.times.at(-1) ?? 0) / 1000
  return (
    <section className="grow col g2 la-graph" aria-label={name}>
      <div className="fx g8 s12"><span className="b">{name}</span><span className="grow" /><span className="n t2">{at}</span></div>
      <div className="grow fx g6 la-picture">
        <div className="col s11 t3 n freq"><span>{Math.round(top)} Hz</span><span>{Math.round(top / 2)}</span><span>0</span></div>
        <canvas ref={canvas} width={columns || 1} height={rows || 1} role="img" aria-label={`Frequencies of ${name} over time`} onPointerLeave={() => setAt(undefined)} onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          const x = Math.max(0, Math.min(columns - 1, Math.floor(((e.clientX - b.left) / b.width) * columns))), y = Math.max(0, Math.min(rows - 1, rows - 1 - Math.floor(((e.clientY - b.top) / b.height) * rows)))
          setAt(`${sinceText((r.times[x] ?? 0) / 1000, true)}  ·  ${(r.freq[y] ?? 0).toFixed(1)} Hz  ·  ${(r.db[x * rows + y] ?? NaN).toFixed(1)} dB`)
        }} />
      </div>
      <div className="fx s11 t3 n times"><span>{sinceText(Math.round(start), false)}</span><span className="grow" /><span>{sinceText(Math.round((start + end) / 2), false)}</span><span className="grow" /><span>{sinceText(Math.round(end), false)}</span></div>
    </section>
  )
}
