import { isShown, toggleOverlay, useVideo } from '../video/store.ts'
import './map3d.css'
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { trafficLines } from '@tpn/core/map3d/traffic.ts'
import { usePois } from '../map/poi/store.ts'
import { Disc, Pill, Segmented, Switch, toast } from '../components/index.ts'
import { HudPane } from '../fly/hud/HudPane.tsx'
import { pickProvider, useProviders } from '../map/MapView.tsx'
import { keysText } from '../shell/shortcut-list.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { readUnits, useItems, useSetting } from '../stores/index.ts'
import { Engine, type Hit, type PointHit } from './engine.ts'
import { NerdStats } from './NerdStats.tsx'
import { Map3DSettingsDialog, saveMap3D } from './SettingsDialog.tsx'
import { cameraMode, useMap3D, type CameraMode } from './settings.ts'
import { useSceneVehicles } from './vehicles.ts'

/** Hidden this long, the map gives back the graphics card's memory. TP Map3D.ReleaseHidden. */
const RELEASE_MS = 60_000
/** The wheel's notch, in pixels */
const NOTCH = 100

/** The 3D map with its controls. TP Map3D.cs; the buttons over it are the design's, the rest is in its settings as in TP. */
export default function Map3DView() {
  const box = useRef<HTMLDivElement>(null)
  const kept = useRef<{ engine: Engine; release?: ReturnType<typeof setTimeout> }>(undefined)
  const [engine, setEngine] = useState<Engine>()
  const [failed, setFailed] = useState('')
  const settings = useMap3D()
  const mode = cameraMode(settings)
  const [dialog, setDialog] = useState(false)
  const [tip, setTip] = useState<{ style: CSSProperties; text: string }>()
  const provider = pickProvider(useProviders(), useSetting('MapType', '')[0])
  const items = useItems(0), fence = useItems(1), rally = useItems(2), pois = usePois()
  const scenes = useSceneVehicles()

  // Shown and hidden with the tab, as React's Activity undoes the effects of a hidden one
  useEffect(() => {
    const at = box.current!
    const k = kept
    clearTimeout(k.current?.release)
    if (!k.current) {
      try {
        const made = new Engine()
        made.onProblem = (text) => toast({ key: 'map3d-model', title: 'The 3D model could not be loaded', text, tone: 'caution' })
        k.current = { engine: made }
      } catch (e) {
        console.error('No WebGL', e)
        setFailed('This computer’s graphics can’t draw it: WebGL 2 could not be started.')
        return
      }
    }
    const { engine: e } = k.current
    at.prepend(e.canvas)
    const size = new ResizeObserver(([entry]) => entry && e.resize(entry.contentRect.width, entry.contentRect.height))
    size.observe(at)
    e.start()
    setEngine(e)
    const save = () => e.saveCamera()
    addEventListener('pagehide', save)
    return () => {
      removeEventListener('pagehide', save)
      size.disconnect()
      e.stop()
      if (k.current) k.current.release = setTimeout(() => {
        e.dispose()
        k.current = undefined
      }, RELEASE_MS)
    }
  }, [])
  useEffect(() => {
    if (!engine || !provider) return
    engine.maxTileZoom = provider.maxZoom
    engine.layers = provider.layers?.length ? provider.layers : [provider.id]
  }, [engine, provider])
  useEffect(() => { if (engine) engine.items = items }, [engine, items])
  useEffect(() => { if (engine) engine.fence = fence.map((f) => f.item) }, [engine, fence])
  useEffect(() => { if (engine) engine.rally = rally.map((r) => r.item) }, [engine, rally])
  useEffect(() => { if (engine) engine.pois = pois }, [engine, pois])
  useEffect(() => { if (engine) engine.scenes = scenes }, [engine, scenes])
  // not passive, or the page would scroll with it
  useEffect(() => {
    const el = box.current
    if (!el || !engine) return
    const wheel = (e: WheelEvent) => {
      if (e.target !== engine.canvas) return
      e.preventDefault()
      engine.wheel(-e.deltaY / NOTCH)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [engine])

  const setMode = (m: CameraMode) => {
    engine?.saveCamera()
    saveMap3D({ fpv: m === 'fpv', orbit: m === 'orbit' })
  }
  useShortcut('Alt+F', 'Look from the vehicle, and back', () => setMode(mode === 'fpv' ? 'chase' : 'fpv'))
  useShortcut('Alt+H', 'Show the HUD over the 3D map, and hide it', () => {
    // TP's key is the video's, whichever was opened last
    if (isShown(useVideo.getState().hud)) toggleOverlay()
    else saveMap3D({ hud: !settings.hud })
  })

  const drag = useRef<{ x: number; y: number }>(undefined)
  const onCanvas = (e: { target: EventTarget }) => e.target === engine?.canvas
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || !onCanvas(e)) return
    engine!.canvas.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY }
    setTip(undefined)
  }
  const move = (e: PointerEvent) => {
    if (!engine) return
    if (drag.current) {
      engine.drag(e.clientX - drag.current.x, e.clientY - drag.current.y)
      drag.current = { x: e.clientX, y: e.clientY }
      return
    }
    const r = engine.canvas.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    const hit = onCanvas(e) ? engine.aircraftAt(x, y) : undefined
    // towards the middle, so that it is never cut off at an edge
    // traffic is drawn over them
    const point = onCanvas(e) && !hit ? engine.pointAt(x, y) : undefined
    const text = hit ? tipText(hit) : point && pointText(point)
    if (text !== undefined || tip) setTip(text === undefined ? undefined : { style: { ...(x < r.width / 2 ? { left: x + 15 } : { right: r.width - x + 15 }), ...(y < r.height / 2 ? { top: y + 15 } : { bottom: r.height - y + 15 }) }, text })
  }
  return (
    <div className="m3dbox">
      <div ref={box} className="m3d" role="group" aria-label="3D Map" onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = undefined }} onPointerCancel={() => { drag.current = undefined }}
        onPointerLeave={() => setTip(undefined)} onDoubleClick={(e) => { if (onCanvas(e)) engine?.behind() }}>
        {settings.hud && <div className="hudover"><HudPane overlay /></div>}
        {settings.nerds && engine && <NerdStats engine={engine} />}
        {tip && <div className="adsb-tip" role="tooltip" style={tip.style}>{tip.text}</div>}
        <div className="tools">
          <Disc icon="wrench" label="3D Map Settings" onClick={() => {
            engine?.saveCamera()
            setDialog(true)
          }} />
          <Pill style={{ height: 32, padding: '0 12px', gap: 8 }}><Switch checked={settings.hud} label="HUD Overlay" onChange={(hud) => saveMap3D({ hud })} /><span className="s12 b words">HUD Overlay</span><span className="kbd words">{keysText('Alt+H')}</span></Pill>
          <span className="grow" style={{ pointerEvents: 'none', flex: 1 }} />
          <Segmented<CameraMode> label="Camera" value={mode} onChange={setMode} options={[
            { value: 'chase', label: 'Chase', tip: 'Behind the vehicle. Drag to go round it, scroll to come closer, double-click to go behind it again' },
            { value: 'fpv', label: 'FPV', tip: `From the vehicle (${keysText('Alt+F')})` }, { value: 'orbit', label: 'Orbit', tip: 'From a side that stays as the vehicle turns' },
          ]} />
        </div>
        {failed && <Note>{failed}</Note>}
      </div>
      {dialog && <Map3DSettingsDialog onClose={() => setDialog(false)} />}
    </div>
  )
}
const Note = ({ children }: { children: ReactNode }) => <div className="wait" role="alert"><p className="s14 t2" style={{ maxWidth: 360, textAlign: 'center' }}>{children}</p></div>

function pointText({ name, alt }: PointHit): string {
  const u = readUnits().alt
  return alt === undefined ? name : `${name}\nAlt: ${Math.trunc(alt * u.multiplier)} ${u.name}`
}
function tipText({ aircraft, ownAlt }: Hit): string {
  const u = readUnits()
  return trafficLines(aircraft.plane, aircraft.distance, ownAlt, {
    alt: u.alt.multiplier, altUnit: u.alt.name, dist: u.dist.multiplier, distUnit: u.dist.name, speed: u.speed.multiplier, speedUnit: u.speed.name,
  }).join('\n')
}
