import './autoland.css'
import { useMemo, useState } from 'react'
import { dragAutoland, layOutAutoland, outsideCircuit, type AutolandHandle, type AutolandLayout } from '@tgcs/core/mission/autoland.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import { collection, GeoLayer, lineFeature, MapMarker, polygonFeature } from '../../map/index.ts'
import { Icon } from '../../theme/Icon.tsx'
import { useUnits } from '../../stores/index.ts'
import { usePlan, usePlanScreen } from '../context.ts'
import { change, select, selectedOf, sequencesOf, useAutoland, type Sequence } from './state.ts'
import { slot } from '../../theme/tokens.ts'

/** The landing boxes, the heights flown past on the way down, and the handles of the one being edited. */
export function AutolandLayer() {
  const p = usePlan()
  const units = useUnits()
  const { drag, selected: picked, widths } = useAutoland()
  const panel = usePlanScreen((s) => s.panel)
  const all = useMemo(() => sequencesOf(p), [p, widths])
  const selected = useMemo(() => selectedOf(p, all), [p, all, picked, panel])
  const shown = all.map((s) => ({ ...s, layout: drag?.key === s.key ? drag.layout : s.layout }))
  const height = (meters: number) => `${(meters * units.alt.multiplier).toFixed(0)} ${units.alt.name}`
  const boxes = collection(shown.map((s) => polygonFeature(s.layout.box, {
    color: s.layout.finalApproachSteep ? slot('map.autoland.steep') : s.key === selected?.key ? slot('map.autoland.chosen') : slot('map.autoland.path'), width: s.key === selected?.key ? 3 : 2,
  })))
  const leaders = collection(shown.flatMap(({ layout }) => [
    ...layout.approachPoints.map((a) => lineFeature([a, outsideCircuit(layout, a, false)])), lineFeature([layout.baseMiddle, outsideCircuit(layout, layout.baseMiddle, true)]),
  ]))
  return (
    <>
      <GeoLayer id="autoland-box" data={boxes} layers={[
        { id: 'autoland-box-f', type: 'fill', paint: { 'fill-color': slot('map.autoland.box'), 'fill-opacity': 0.31 } }, { id: 'autoland-box-l', type: 'line', paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ['case', ['==', ['get', 'width'], 3], 1, 230 / 255] } },
      ]} />
      <GeoLayer id="autoland-leaders" data={leaders} layers={[{ id: 'autoland-leaders-l', type: 'line', paint: { 'line-color': slot('map.autoland.leader'), 'line-width': 1, 'line-opacity': 0.8 } }]} />
      {shown.map((s) => [
        ...s.layout.approachPoints.map((a, i) => <MapMarker key={`${s.key}:${i}`} at={outsideCircuit(s.layout, a, false)} z={2}><span className={s.layout.preApproachSteep ? 'autoland-tag steep' : 'autoland-tag'}>{height(a.alt)}</span></MapMarker>),
        <MapMarker key={`${s.key}:o`} at={outsideCircuit(s.layout, s.layout.baseMiddle, true)} z={2}>
          <span className="autoland-tag obstacle">Obstacle {height(Math.max(0, s.layout.obstacleHeight))}</span>
        </MapMarker>,
      ])}
      {selected && <Handles sequence={selected} layout={drag?.key === selected.key ? drag.layout : selected.layout} />}
    </>
  )
}
function Handles({ sequence, layout }: { sequence: Sequence; layout: AutolandLayout }) {
  const [from, setFrom] = useState<AutolandLayout>()
  const [turning, setTurning] = useState(false)
  const laidOut = (handle: AutolandHandle, to: LatLng) => {
    const d = dragAutoland(from ?? sequence.layout, handle, to)
    return layOutAutoland(d.land, d.params)
  }
  const handle = (kind: AutolandHandle) => ({
    draggable: true, z: kind === 'move' || kind === 'turn' ? 21 : 20,
    onDragStart: () => {
      setFrom(sequence.layout)
      setTurning(kind === 'turn')
    },
    onDrag: (at: LatLng) => { useAutoland.setState({ drag: { key: sequence.key, layout: laidOut(kind, at) } }) },
    onDrop: (at: LatLng) => {
      const l = laidOut(kind, at)
      useAutoland.setState({ drag: undefined })
      setFrom(undefined)
      setTurning(false)
      change(sequence, l.land, l.params)
    },
  })
  // the map is never turned, so the heading is the direction on the screen
  const heading = (layout.params.heading * Math.PI) / 180
  const out = `translate(${Math.sin(heading) * 30}px, ${-Math.cos(heading) * 30}px)`
  return (
    <>
      {layout.box.map((c, i) => <MapMarker key={i} at={c} {...handle('corner')}><span className="autoland-h corner" data-tip="Drag to resize the landing box" /></MapMarker>)}
      <MapMarker at={layout.downwindMiddle} {...handle('offset')}><span className="autoland-h" data-tip="Drag to move the downwind leg" /></MapMarker>
      <MapMarker at={layout.baseEnd} {...handle('rotate')}><span className="autoland-h" data-tip="Drag to turn the landing heading" /></MapMarker>
      <MapMarker at={layout.land} {...handle('move')}><span className="autoland-h move" data-tip="Drag to move the landing" onClick={() => { select(sequence) }} /></MapMarker>
      <MapMarker at={layout.boxEnd} {...handle('turn')}>
        <span className="autoland-turn" style={{ transform: out }} data-tip="Drag to turn the landing heading">{turning ? `${layout.params.heading.toFixed(0)}°` : <Icon name="redo" size={16} />}</span>
      </MapMarker>
    </>
  )
}
