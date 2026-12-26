/** The frequencies of a flight's vibration. TP Controls/fftui.cs. */
import './analysis.css'
import { useEffect, useMemo, useState } from 'react'
import type { FftResult, FftSource } from '@tgcs/core/api/services-logs.ts'
import { Button, Checkbox, EmptyState, NumberField, ProgressBar, Select } from '../components/index.ts'
import { plotColor, PlotLegend, TimePlot } from '../plots/index.ts'
import { services } from '../stores/index.ts'
import { chooseLog, fileName } from './open.tsx'
import { KINDS, peakOf, SILENT, SIZES, sourcesOf, type Kind } from './spectrum.ts'
import { useAsked, useOpenLog } from './use-log.ts'

const noSources: FftSource[] = []
const WAV = [{ name: 'Sound', extensions: ['wav'] }]
interface Drawn { name: string; result?: FftResult; error?: string }
const why = (e: unknown) => (e instanceof Error ? e.message : String(e))
const hz = (x: number, exact: boolean) => `${exact ? x.toFixed(1) : Number(x.toPrecision(4))} Hz`

export default function Fft() {
  const [file, setFile] = useState<{ path: string; wav: boolean }>()
  const opening = useOpenLog(file && !file.wav ? file.path : undefined)
  const info = opening.state === 'open' ? opening.info : undefined
  const sources = useAsked<FftSource[] | undefined>(info?.id, true, (id) => services.call('logs.fftSources', { id }), undefined)
  const [kind, setKind] = useState<Kind>('best')
  const [size, setSize] = useState(1024)
  const [from, setFrom] = useState(5)
  const [magnitude, setMagnitude] = useState(false)
  const [split, setSplit] = useState(false)
  const [drawn, setDrawn] = useState<Drawn[]>([])
  const [busy, setBusy] = useState<number>()
  const used = useMemo(() => sourcesOf(sources ?? noSources, kind), [sources, kind])

  useEffect(() => {
    const id = info?.id
    const stop = new AbortController()
    const jobs: { name: string; run: () => Promise<FftResult> }[] = file?.wav
      ? [{ name: fileName(file.path), run: () => services.call('logs.fftWav', { path: file.path, size }, { signal: stop.signal }) }]
      : id === undefined ? [] : used.map((s, i) => ({ name: s.name, run: () => services.call('logs.fft', { id, source: s.id, size }, { signal: stop.signal, onProgress: (p) => setBusy(((i + p.percent / 100) * 100) / used.length) }) }))
    if (jobs.length === 0) return setDrawn([])
    setBusy(0)
    void (async () => {
      const out: Drawn[] = []
      for (const j of jobs) {
        const d = await j.run().then((result) => ({ name: j.name, result }), (e: unknown) => ({ name: j.name, error: why(e) }))
        if (stop.signal.aborted) return
        out.push(d)
        setDrawn([...out])
      }
      setBusy(undefined)
    })()
    return () => stop.abort()
  }, [file, info?.id, used, size])

  const open = async (wav: boolean) => {
    const path = await (wav ? chooseLog('Open WAV', WAV) : chooseLog('Open Log'))
    if (!path) return
    setDrawn([])
    setFile({ path, wav })
  }
  const graphs = drawn.flatMap((d) => (split && d.result ? d.result.axes.map((_, i) => ({ d, axes: [i] })) : [{ d, axes: d.result?.axes.map((_, i) => i) ?? [] }]))
  const nothing = (file?.wav === false && info && sources !== undefined && used.length === 0) || opening.state === 'failed'
  return (
    <div className="col g8 la">
      <div className="fx g10 wrap">
        <Button size="small" variant="primary" tip="A log that has batches of IMU samples, raw IMU data or at least IMU messages" onClick={() => void open(false)}>Open Log</Button>
        <Button size="small" tip="A recording of the sound, in 16 bits" onClick={() => void open(true)}>Open WAV</Button>
        <label className="fx g6 s12" data-tip="Batch samples and raw IMU data have what filters are set by. IMU messages are too few to show more than slow vibration.">Data<Select small label="Data" width={150} value={kind} onChange={setKind} options={KINDS.map(([value, label]) => ({ value, label }))} /></label>
        <label className="fx g6 s12" data-tip="How many are worked out at a time. More tell close frequencies apart, and fewer even out the noise.">Samples<Select small label="Samples" width={86} value={size} onChange={setSize} options={SIZES.map((v) => ({ value: v, label: String(v) }))} /></label>
        <label className="fx g6 s12" data-tip="Leaves out what is slower: the vehicle's own movement">From<NumberField small width={84} aria-label="From" unit="Hz" min={0} max={1000} value={from} onChange={setFrom} /></label>
        <Checkbox checked={magnitude} tip="How strong each frequency is, in place of decibels" onChange={setMagnitude}>Magnitude</Checkbox>
        <Checkbox checked={split} tip="A graph for each axis of a sensor" onChange={setSplit}>Split axes</Checkbox>
        <span className="t2 s12 el grow">{file && fileName(file.path)}</span>
      </div>
      {(opening.state === 'opening' || busy !== undefined) && <ProgressBar value={opening.state === 'opening' ? opening.percent : busy ?? -1} label="Working out the frequencies" />}
      {graphs.length === 0 ? (
        <div className="grow lb none"><EmptyState icon={nothing ? 'warn' : 'folder'} title={nothing ? 'Nothing to work with' : file ? 'Reading…' : 'No log is open'}>
          {opening.state === 'failed' ? `It couldn't be read: ${opening.error}` : nothing ? 'There is too little in it to work with. Try other data.' : 'Open the log of a flight to see the frequencies of its vibration. FFT Setup, under Optional Hardware, has what the vehicle records for it.'}
        </EmptyState></div>
      ) : (
        <div className="grow la-grid" style={{ gridTemplateColumns: `repeat(${split ? 3 : Math.min(2, graphs.length)},minmax(0,1fr))` }}>
          {graphs.map(({ d, axes }, k) => <Spectrum key={k} d={d} axes={axes} from={from} magnitude={magnitude} />)}
        </div>
      )}
    </div>
  )
}
function Spectrum({ d, axes, from, magnitude }: { d: Drawn; axes: number[]; from: number; magnitude: boolean }) {
  const r = d.result
  const data = useMemo(() => {
    if (!r) return undefined
    const first = Math.max(0, r.freq.findIndex((f) => f >= from))
    const cut = (a: Float64Array, least: number) => Array.from(a.subarray(first), (v) => (v >= least ? v : null))
    return [cut(r.freq, 0), ...axes.map((i) => (magnitude ? cut(r.axes[i]!.magnitude, 0) : cut(r.axes[i]!.db, SILENT)))]
  }, [r, axes, from, magnitude])
  const name = axes.length === 1 && r && r.axes.length > 1 ? `${d.name} ${r.axes[axes[0]!]!.name}` : d.name
  return (
    <section className="col g4 la-graph" aria-label={name}>
      <div className="fx g8"><span className="b s12">{name}</span>{r && <span className="t3 s11">{Math.round(r.rate)} Hz, {r.windows} × {r.size} samples</span>}</div>
      {!r || !data ? <div className="grow lb none rd s12">{d.error}</div> : <>
        <TimePlot label={`Frequencies of ${name}`} data={data} series={axes.map((i) => ({ label: r.axes[i]!.name, color: plotColor(i), width: 1.5 }))} xText={hz} yText={(y) => `${Number(y.toPrecision(4))}${magnitude ? '' : ' dB'}`} />
        <PlotLegend items={axes.map((i) => {
          const p = peakOf(r, r.axes[i]!.db, from)
          return { label: r.axes[i]!.name, color: plotColor(i), ...(p ? { text: `strongest at ${p.freq.toFixed(1)} Hz` } : { text: 'nothing' }) }
        })} />
      </>}
    </section>
  )
}
