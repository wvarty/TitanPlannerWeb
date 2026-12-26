import { useEffect, useRef, useState } from 'react'
import { Icon, Menu, type IconName, type MenuEntry, type MenuItem } from '../../components/index.ts'
import { collection, GeoLayer, lineFeature, MapMarker, useMap, type LngLat } from '../../map/index.ts'
import { useField, useSetting, useSelectedVehicle, useVehicleList } from '../../stores/index.ts'
import { useTouchState } from '../../shell/touch/state.ts'
import { slot } from '../../theme/tokens.ts'
import { mapMenu } from '../map/FlyMap.tsx'
import { usePhotos } from '../photos/photos.ts'

const R = 128, INNER = 46, GAP = 2
const point = (r: number, degrees: number) => [Math.sin((degrees * Math.PI) / 180) * r, -Math.cos((degrees * Math.PI) / 180) * r]
/** One sixth of the ring, from its middle at `turn` degrees. */
function sector(turn: number): string {
  // the gap is as wide inside as outside
  const o = (Math.asin(GAP / R) * 180) / Math.PI, i = (Math.asin(GAP / INNER) * 180) / Math.PI
  const [a, b, c, d] = [point(R, turn - 30 + o), point(R, turn + 30 - o), point(INNER, turn + 30 - i), point(INNER, turn - 30 + i)]
  return `M${a!.join(' ')}A${R} ${R} 0 0 1 ${b!.join(' ')}L${c!.join(' ')}A${INNER} ${INNER} 0 0 0 ${d!.join(' ')}Z`
}
const label = (e: MenuEntry) => (typeof e === 'object' && 'label' in e ? e.label : '')

/** The commands of the map's right-click menu around the point that is held; More has those that are not in the ring. */
export function Ring({ at }: { at: LngLat }) {
  const map = useMap(), box = useRef<SVGSVGElement>(null)
  // the finger that held the map is still down when the ring comes under it: its lifting is no press
  const begun = useRef(false)
  const overlap = usePhotos((s) => s.overlap), several = useVehicleList().length > 1, copter = useSelectedVehicle()?.firmware === 'ArduCopter2'
  const [dowding] = useSetting('Dowding_enabled', false)
  const [menu, setMenu] = useState<{ title: string; entries: MenuEntry[]; anchor: Element }>()
  const all = mapMenu(at, overlap, several, copter, dowding)
  const named = (name: string) => all.find((e): e is MenuItem => label(e) === name)
  const inRing = ['Go here', 'Set altitude', 'Camera/gimbal', 'POI', 'Home']
  const rest = all.filter((e) => !inRing.includes(label(e))).filter((e, i, l) => e !== 'divider' || (i > 0 && l[i - 1] !== 'divider'))
  // the point comes under the middle of the ring, once the room for it is there
  useEffect(() => {
    let second = 0
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
      const r = box.current?.getBoundingClientRect(), m = map.getContainer().getBoundingClientRect()
      if (r) map.easeTo({ center: [at.lng, at.lat], offset: [r.left + r.width / 2 - m.left - m.width / 2, r.top + r.height / 2 - m.top - m.height / 2], duration: 180 })
    }) })
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second) }
  }, [map, at])
  const close = () => useTouchState.setState({ ring: undefined })
  const press = (title: string, entry: MenuItem | undefined, anchor: Element) => {
    const entries = title === 'More' ? rest : entry?.items
    if (entries) return setMenu({ title, entries, anchor })
    close()
    entry?.onSelect?.()
  }
  const parts: [string, IconName, MenuItem | undefined][] = [
    ['Go here', 'tgt', named('Go here')], ['Set altitude', 'up', named('Set altitude')], ['Camera', 'cam', named('Camera/gimbal')], ['POI', 'pin', named('POI')], ['Home', 'home', named('Home')], ['More', 'more', undefined],
  ]
  return (
    <div className="over tring-over" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <svg ref={box} onPointerDown={() => { begun.current = true }} className="tring" viewBox="-140 -140 280 280" role="group" aria-label="Commands for this point">
        {parts.map(([title, icon, entry], i) => {
          const [x, y] = point(90, i * 60)
          return (
            <g key={title} role="button" tabIndex={0} aria-label={title} className={i === 0 ? 'first' : undefined} onClick={(e) => { if (begun.current) press(title, entry, e.currentTarget) }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') press(title, entry, e.currentTarget) }}>
              <path d={sector(i * 60)} />
              <g transform={`translate(${x! - 11} ${y! - 23})`}><Icon name={icon} size={22} /></g>
              <text x={x} y={y! + 16} textAnchor="middle">{title}</text>
            </g>
          )
        })}
        <g className="aim"><circle r="14" /><path d="M0 -26V-14M0 26V14M-26 0H-14M26 0H14" /></g>
      </svg>
      {menu && <Menu entries={menu.entries} anchor={menu.anchor} label={menu.title} onClose={() => setMenu(undefined)} onChosen={() => { setMenu(undefined); close() }} />}
    </div>
  )
}

const goingLayers = [{ id: 'going', type: 'line' as const, paint: { 'line-color': slot('map.guided'), 'line-width': 4, 'line-dasharray': [2, 1.5] } }]
/** Where Go here would send it, to be moved before the slide. */
export function GoingPin({ at }: { at: LngLat }) {
  const map = useMap()
  const lat = useField('lat', 0), lng = useField('lng', 0)
  const move = (to: LngLat) => useTouchState.setState((s) => (s.going ? { going: { ...s.going, at: { lat: to.lat, lng: to.lng } } } : s))
  // in sight above the sheet as it opens
  useEffect(() => { map.easeTo({ center: [at.lng, at.lat], duration: 200 }) }, [map])
  return (
    <>
      <GeoLayer id="going" data={collection(lat !== 0 || lng !== 0 ? [lineFeature([{ lat, lng }, at])] : [])} layers={goingLayers} />
      <MapMarker at={at} z={9} draggable onDrag={move} onDrop={move}><div className="tgo" role="img" aria-label="Where it would go">G</div></MapMarker>
    </>
  )
}
