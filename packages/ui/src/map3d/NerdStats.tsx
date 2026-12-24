import { useEffect, useRef, useState } from 'react'
import type { Engine } from './engine.ts'
import { css, token } from '../theme/tokens.ts'

const MB = 1024 * 1024
const names = { good: 'stats.good', slow: 'stats.slow', bad: 'stats.bad', cpu: 'stats.fill' } as const
const colors = { good: css(names.good), slow: css(names.slow), bad: css(names.bad), cpu: css(names.cpu) }
/** The graph's height stands for so many ms */
const TALL = 50
const pad = (v: number, n = 1): string => v.toFixed(n)

/** TP Rendering/NerdStatsOverlay.cs */
export function NerdStats({ engine }: { engine: Engine }) {
  const [, setAt] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const look = () => {
      setAt((n) => n + 1)
      if (canvas.current) graph(canvas.current, engine)
    }
    look()
    const timer = setInterval(look, 250)
    return () => clearInterval(timer)
  }, [engine])
  const t = engine.terrain.stats
  const s = engine.scene
  const f = engine.stats
  const memory = (performance as { memory?: { usedJSHeapSize: number } }).memory
  const zooms = t.zooms.flatMap((n, z) => (n ? [`${z}:${n}`] : [])).join(' ')
  const used = t.gpuBytes / t.gpuBudget
  return (
    <section className="nerds" role="region" aria-label="Stats For Nerds">
      <div className="head"><span>Stats For Nerds</span><span style={{ color: f.currentFps() > 50 ? colors.good : f.currentFps() > 29 ? colors.slow : colors.bad }}>{f.count ? Math.round(f.currentFps()) : '-'} FPS</span></div>
      <canvas ref={canvas} width={320} height={80} style={{ height: 40 }} aria-label="Time of the latest frames" role="img" />
      <div className="legend">{([[colors.good, '<16.7 ms'], [colors.slow, '<33 ms'], [colors.bad, 'slower'], [colors.cpu, 'cpu']] as const).map(([c, text]) => <span key={text}><i style={{ background: c }} />{text}</span>)}<span>0-50 ms</span></div>
      <h3>FRAME</h3>
      <Facts of={[['FPS', `${pad(f.averageFps())} avg  ${pad(f.lowFps())} low`], ['Frame', `${pad(1000 / f.currentFps())} ms  cpu ${pad(f.meanCpu())}`], ['Terrain', `${pad(s.terrainMs)} ms  up ${pad(t.uploadMs)}`]]} />
      <h3>TERRAIN</h3>
      <Facts of={[['Tiles', `${t.drawn} drawn  ${t.resident} on GPU  ${t.nodes} known`], ['Zooms', zooms || '-'], ['GPU memory', `${Math.round(t.gpuBytes / MB)} / ${Math.round(t.gpuBudget / MB)} MB`]]} />
      <div className="bar" role="meter" aria-label="GPU memory" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used * 100)}><i style={{ width: `${Math.min(100, used * 100)}%` }} /></div>
      <Facts of={[
        ['Queue', t.queued + t.inFlight ? `${t.queued} queued  ${t.inFlight} in flight` : `idle  ${t.workers} workers`], ['Load rate', `${pad(t.loadedPerSecond, 0)} tiles/s`], ['Loaded', `${t.loadedTotal}  fetch ${pad(t.fetchMs, 0)} ms  mesh ${pad(t.buildMs, 0)} ms`],
        ['Health', `${t.failed} failed  ${t.noData} no data  ${t.offline} offline`], ['Elevation', s.elevationError || (t.waitingForElevation ? `${t.waitingForElevation} tiles waiting for SRTM` : 'SRTM ready')], ...(t.lastError ? [['Last error', t.lastError] as const] : []),
      ]} />
      <h3>VIEW</h3>
      <Facts of={[
        ['Camera', `${s.mode}, ${s.connected ? 'vehicle connected' : 'following 2D map'}`], ['Look', `${pad(s.heading, 0)}°  pitch ${pad(s.pitch, 0)}°  fov ${s.fov}°`], ['Draw distance', `${Math.round(s.radius / 1000)} km`],
        ['Fog', `${Math.round(s.fogStart / 1000)}-${Math.round(s.fogEnd / 1000)} km  max z${s.maxZoom}`], ['Grid', `UTM ${Math.abs(s.zone)}${s.zone < 0 ? 'S' : 'N'}  origin moved ${s.originMoves}x`],
      ]} />
      <h3>SYSTEM</h3>
      <Facts of={[['GPU', s.gpu], ['OpenGL', s.gl], ...(memory ? [['Memory', `${Math.round(memory.usedJSHeapSize / MB)} MB`] as const] : [])]} />
    </section>
  )
}
const Facts = ({ of }: { of: readonly (readonly [string, string])[] }) => <dl>{of.map(([name, value]) => [<dt key={name}>{name}</dt>, <dd key={`${name}=`}>{value}</dd>])}</dl>

function graph(el: HTMLCanvasElement, { stats }: Engine): void {
  const c = el.getContext('2d')!
  const { width, height } = el
  const y = (ms: number) => height - Math.min(1, ms / TALL) * height
  const step = width / stats.capacity
  c.clearRect(0, 0, width, height)
  for (let i = 0; i < stats.count; i++) {
    const ms = stats.interval(i)
    c.fillStyle = token(ms <= 17.5 ? names.good : ms <= 34 ? names.slow : names.bad)
    c.fillRect((stats.capacity - stats.count + i) * step, y(ms), step - 0.5, height)
  }
  c.strokeStyle = token('stats.line')
  for (const ms of [1000 / 60, 1000 / 30]) c.strokeRect(0, y(ms), width, 0)
  c.strokeStyle = token(names.cpu)
  c.beginPath()
  for (let i = 0; i < stats.count; i++) c.lineTo((stats.capacity - stats.count + i) * step, y(stats.cpu(i)))
  c.stroke()
}
