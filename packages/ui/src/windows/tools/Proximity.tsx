import { useEffect, useId, useRef, useState } from 'react'
import { IconButton } from '../../components/index.ts'
import { fastRef, link, useSelectedVehicle } from '../../stores/index.ts'
import { NoVehicle } from '../NoVehicle.tsx'
import { arcPath, ProximityMap, type Arc } from './proximity-map.ts'

const SIZE = 400
const HALF = SIZE / 2
/** What the proximity sensors see, with the nose up. TP Controls/ProximityControl.cs. */
export default function Proximity() {
  const v = useSelectedVehicle()
  return v ? <Around key={v.key} vehicle={v.key} copter={v.firmware === 'ArduCopter2'} /> : <NoVehicle />
}
function Around({ vehicle, copter }: { vehicle: string; copter: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [])
  const watcher = `proximity:${useId()}`
  const [map] = useState(() => new ProximityMap())
  const [arcs, setArcs] = useState<readonly Arc[]>([])
  const [radius, setRadius] = useState(500) // cm
  const [size, setSize] = useState(80)
  useEffect(() => {
    const off = link.on('watched', (m) => {
      if (m.key !== vehicle) return
      if (m.name === 'DISTANCE_SENSOR') map.distanceSensor(m.data, Date.now())
      else if (m.name === 'OBSTACLE_DISTANCE') map.obstacleDistance(m.data, fastRef(vehicle).current?.yaw ?? 0, Date.now())
    })
    const watch = (names: string[]) => void link.call('inspector.watch', { vehicle, names, hz: 50, watcher }).catch(() => undefined)
    watch(['DISTANCE_SENSOR', 'OBSTACLE_DISTANCE'])
    const timer = setInterval(() => setArcs(map.arcs(Date.now())), 100)
    return () => {
      off()
      watch([])
      clearInterval(timer)
    }
  }, [vehicle, map, watcher])

  const zoom = (by: number) => setRadius((r) => (r + by < 50 ? 50 : r + by))
  const resize = (by: number) => setSize((s) => Math.max(1, s + by))
  const scale = (HALF - 18) / radius
  const rings = Array.from({ length: Math.floor(radius / 50) }, (_, i) => (i + 1) * 50)
  const every = Math.ceil(rings.length / 10)
  const nearest = arcs.length ? Math.min(...arcs.map((a) => a.distance)) : undefined
  return (
    // tabIndex: for its keys
    <div className="col g8" tabIndex={0} role="group" aria-label="Proximity" ref={box} onKeyDown={(e) => {
      const act: Partial<Record<string, () => void>> = { '+': () => zoom(-50), '=': () => zoom(-50), '-': () => zoom(50), ']': () => resize(1), '[': () => resize(-1) }
      act[e.key]?.()
    }}>
      <svg viewBox={`${-HALF} ${-HALF} ${SIZE} ${SIZE}`} style={{ width: '100%', maxHeight: 'calc(100vh - 220px)' }} role="img" aria-label={nearest === undefined ? 'Nothing is seen' : `The nearest is ${(nearest / 100).toFixed(1)} m away`}>
        {rings.map((r, i) => (
          <g key={r}>
            <circle r={r * scale} fill="none" stroke="var(--sep)" />
            {(i + 1) % every === 0 && <text x={4} y={-r * scale - 2} fontSize={10} fill="var(--t3)">{(r / 100).toFixed(1)} m</text>}
          </g>
        ))}
        {Array.from({ length: 8 }, (_, i) => i * 45).map((deg) => (
          <g key={deg} transform={`rotate(${deg})`}>
            <line y2={-radius * scale} stroke="var(--sep)" />
            <text y={-radius * scale - 5} fontSize={10} fill="var(--t2)" textAnchor="middle">{deg}</text>
          </g>
        ))}
        {copter ? (
          <g stroke="var(--t1)" fill="none" strokeWidth={1.5}>
            {[45, 135, 225, 315].map((deg) => <g key={deg} transform={`rotate(${deg})`}><line y2={-size * scale * 0.35} /><circle cy={-size * scale * 0.35} r={Math.max(2, size * scale * 0.14)} /></g>)}
          </g>
        ) : <path d={`M0 ${-size * scale / 2}L${size * scale * 0.35} ${size * scale / 2}L0 ${size * scale * 0.3}L${-size * scale * 0.35} ${size * scale / 2}Z`} fill="none" stroke="var(--t1)" strokeWidth={1.5} />}
        {arcs.map((a) => {
          const r = Math.min(a.distance, radius) * scale
          const at = (a.angle * Math.PI) / 180
          return (
            <g key={`${a.kind}${a.sensor}/${a.angle}`}>
              <path d={arcPath(r, a.angle, a.width)} fill="none" stroke={a.kind === 'sensor' ? 'var(--rd)' : 'var(--yl)'} strokeWidth={3} />
              {a.kind === 'sensor' && <text x={(r - 12) * Math.sin(at)} y={-(r - 12) * Math.cos(at) + 4} fontSize={12} fontWeight={700} fill="var(--t1)" textAnchor="middle">{(a.distance / 100).toFixed(1)} m</text>}
            </g>
          )
        })}
      </svg>
      <div className="fx g8 s12 nw wrap">
        <span className="t2">Radius</span><IconButton icon="minus" label="Smaller radius (+)" onClick={() => zoom(-50)} /><span className="n">{(radius / 100).toFixed(1)} m</span><IconButton icon="plus" label="Larger radius (-)" onClick={() => zoom(50)} />
        <span className="t2" style={{ marginLeft: 12 }}>Vehicle size</span><IconButton icon="minus" label="Smaller vehicle ([)" onClick={() => resize(-1)} /><span className="n">{(size / 100).toFixed(2)} m</span><IconButton icon="plus" label="Larger vehicle (])" onClick={() => resize(1)} />
        <span className="grow" />
        <span className="t2" role="status">{nearest === undefined ? 'Nothing is seen' : `Nearest ${(nearest / 100).toFixed(1)} m`}</span>
      </div>
    </div>
  )
}
