import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { DowdingLayer, dowdingMenu } from '../dowding/index.tsx'
import { speechConversion } from '@tpn/core/state/speech.ts'
import type { VehicleInfo } from '@tpn/core/api/link.ts'
import type { CurrentState } from '@tpn/core/state/current-state.ts'
import type { LatLngAlt } from '@tpn/core/state/geo.ts'
import { Disc, Icon, Menu, type MenuEntry } from '../../components/index.ts'
import { AreaSelect, MapView, PropagationLayer, GeoLayer, lineFeature, collection, MapMarker, recordTracks, Scale, useMap, useTrack, VehicleLayer, ZoomRail, type LngLat, type MapViewProps } from '../../map/index.ts'
import { desktop, fastRef, selectVehicle, useAllFields, useField, useSelectedKey, useSelectedVehicle, useSetting, useUnits, useVehicleList } from '../../stores/index.ts'
import { flyToCoords, flyToHere, flyToHereAlt, jumpToTag, pointCameraAtCoords, pointCameraHere, setHomeHere, setOriginHere, takeoff, triggerCamera } from './commands.tsx'
import { coordSystem, coordText, copyText, nextSystem } from './coords.ts'
import { Hold } from '../touch/Hold.tsx'
import { Follow, Rotate } from './Follow.tsx'
import { MapSettings } from './MapSettings.tsx'
import { RemoteIdStatus } from '../../windows/outputs/RemoteIdStatus.tsx'
import { MapPictures } from '../../windows/outputs/web-images.ts'
import { Airspace } from '../../map/airspace/Airspace.tsx'
import { AdsbLayer } from '../../map/airspace/AdsbLayer.tsx'
import { AisLayer } from '../../map/airspace/AisLayer.tsx'
import { PoiLayer, poiMenu } from '../../map/poi/PoiLayer.tsx'
import { KmlLayer } from '../../plan/kml-overlay.tsx'
import { MissionOnMap, MissionProgressBar } from './MissionOnMap.tsx'
import { OrbitLayer } from '../stacked-orbit/OrbitLayer.tsx'
import { stackedOrbitHere } from '../stacked-orbit/state.ts'
import { gimbalMenu, GimbalPointer, GimbalStage } from '../../video/GimbalOnMap.tsx'
import { PhotoLayer } from '../photos/PhotoLayer.tsx'
import { PluginLayers, pluginMenu } from '../../plugins/parts.tsx'
import { usePhotos } from '../photos/photos.ts'
import { css, slot } from '../../theme/tokens.ts'

recordTracks()

/** The 2D map of the FLY screen. TP FlightData.cs gMapControl1 and DataMapOverlay.cs. */
export function FlyMap({ touch }: { touch?: { /** the vehicle does not move the map now */ still: boolean; onHold(at: LngLat): void; children: ReactNode } } = {}) {
  const [provider] = useSetting('MapType', '')
  const [doubleClick] = useSetting('DoubleClickFlyToHere', true)
  const [follows, setFollows] = useSetting('CHK_autopan', true)
  // dragging the map stops it until Follow is pressed, or the app starts again
  const [dragged, setDragged] = useState(false)
  const following = follows && !dragged && !touch?.still
  const [menu, setMenu] = useState<{ at: LngLat; x: number; y: number }>()
  const [settings, setSettings] = useState(false)
  const overlap = usePhotos((s) => s.overlap)
  const vehicle = useSelectedKey()
  const wind = useSetting('Map2D_ShowWind', true)[0]
  const where = useSetting('Map2D_ShowPosition', true)[0]
  const [rotate, setRotate] = useSetting('CHK_maprotation', false)
  const several = useVehicleList().length > 1
  const copter = useSelectedVehicle()?.firmware === 'ArduCopter2'
  // TP's Dowding plugin adds its two where it is installed, which it is not in TP's own build: here while Dowding is enabled
  const [dowding] = useSetting('Dowding_enabled', false)
  // TP turns the setting itself off with a second vehicle
  useEffect(() => { if (rotate && several) setRotate(false) }, [rotate, several, setRotate])
  return (
    <>
      <GimbalStage>
      <MapView provider={provider} label="Map"
        {...(!touch && { onDoubleClick: (at, e) => {
          // a waypoint's own click is the one that counts there
          if (doubleClick && !(e.originalEvent.target as Element).closest('.wpm')) void flyToHere(at)
        }, onClick: (at, e) => { if (e.originalEvent.ctrlKey) void flyToHere(at) }, onContextMenu: (at, e) => setMenu({ at, x: e.clientX, y: e.clientY }) } satisfies Partial<MapViewProps>)}>
        <AreaSelect />
        <PropagationLayer />
        <MapPictures />
        <Airspace />
        <Track />
        <KmlLayer fly />
        <MissionOnMap />
        <PhotoLayer />
        <GimbalPointer />
        <OrbitLayer />
        <PluginLayers />
        <DowdingLayer />
        <PoiLayer first={{ label: 'Go here', run: (p) => void flyToHere(p) }} />
        <AdsbLayer />
        <AisLayer />
        <VehicleLayer />
        <Vehicles />
        {rotate && !several && vehicle !== undefined && <Rotate vehicle={vehicle} />}
        <Follow vehicle={vehicle} on={following} onDragged={() => setDragged(true)} />
        {touch && <Hold onHold={touch.onHold} />}
        {touch?.children}
        {touch ? <div className="over"><div className="tmap-right col g8">
          <button type="button" className="tmap" onClick={() => setSettings(true)}><Icon name="layers" size={22} />Map</button>
          <button type="button" className="tmap" aria-pressed={follows && !dragged} onClick={() => { setFollows(!(follows && !dragged)); setDragged(false) }}><Icon name="follow" size={22} />Follow</button>
        </div></div> : <div className="over">
          <div className="fly-left col g8">
            <Disc icon="wrench" label="2D Map Settings" onClick={() => setSettings(true)} />
            <Disc icon="follow" label="Follow" pressed={following} className={following ? 'on' : ''} onClick={() => {
              setFollows(!following)
              setDragged(false)
            }} />
          </div>
          <MissionProgressBar />
          <ZoomRail />
          <div className="fly-where col g6">
            {wind && <Wind />}
            <RemoteIdStatus />
            <MapScale />
            {where && <Where />}
          </div>
        </div>}
      </MapView>
      </GimbalStage>
      {menu && <Menu anchor={menu} entries={mapMenu(menu.at, overlap, several, copter, dowding)} label="Map" onClose={() => setMenu(undefined)} />}
      {settings && <MapSettings onClose={() => setSettings(false)} />}
    </>
  )
}

/**
 * TP's menu as FlightData.cs ArrangeMapMenu leaves it (at b96e9ae08), item for item and in its words: the fly-to items and the
 * POIs, then the camera with the gimbal's video and Home, and Misc at the bottom for what is seldom wanted in flight. TP hides
 * Flight planner there, and Takeoff, a copter's that it had for every vehicle. Two of Misc are ours, and there only where they
 * are of use (F-69): Takeoff with a copter, and Stacked orbit here, which TP took out with its Swarm tab, while several vehicles
 * are connected. What plugins add comes after, as in TP: Dowding's two while it is enabled, and those of plugins that were
 * turned on. A fresh install has none, as TP's own build.
 */
export function mapMenu(at: LngLat, overlap: boolean, several: boolean, copter: boolean, dowding: boolean): MenuEntry[] {
  return [
    { label: 'Go here', onSelect: () => void flyToHere(at) },
    { label: 'Set altitude', onSelect: () => void flyToHereAlt() },
    { label: 'Go to coords', onSelect: () => void flyToCoords() },
    poiMenu(at),
    'divider',
    { label: 'Camera/gimbal', items: [
      { label: 'Point here', onSelect: () => void pointCameraHere(at) },
      { label: 'Point at coords', onSelect: () => void pointCameraAtCoords() },
      { label: 'Trigger now', onSelect: () => void triggerCamera() },
      { label: 'Show photo overlap', checked: overlap, onSelect: () => usePhotos.setState((s) => ({ overlap: !s.overlap })) },
      'divider',
      ...gimbalMenu(),
    ] },
    { label: 'Home', items: [
      { label: 'Set EKF origin here', onSelect: () => void setOriginHere(at) },
      { label: 'Set home here', onSelect: () => void setHomeHere(at) },
    ] },
    'divider',
    { label: 'Misc', items: [
      { label: 'Jump to tag', onSelect: () => void jumpToTag() },
      ...(copter ? [{ label: 'Takeoff', onSelect: () => void takeoff() }] : []),
      ...(several ? [{ label: 'Stacked orbit here', onSelect: () => stackedOrbitHere(at) }] : []),
    ] },
    ...(dowding ? dowdingMenu(at) : []),
    ...pluginMenu('mapMenu', at),
  ]
}

const trackLayers = [
  { id: 'track-case', type: 'line' as const, layout: { 'line-join': 'round' as const, 'line-cap': 'round' as const }, paint: { 'line-color': slot('map.casing'), 'line-opacity': 0.45, 'line-width': 5 } },
  { id: 'track', type: 'line' as const, layout: { 'line-join': 'round' as const, 'line-cap': 'round' as const }, paint: { 'line-color': slot('map.track'), 'line-width': 2.5 } },
]
/** The way the selected vehicle came. */
function Track() {
  const points = useTrack(useSelectedKey())
  const data = useMemo(() => collection(points.length > 1 ? [lineFeature(points)] : []), [points])
  return <GeoLayer id="track" data={data} layers={trackLayers} />
}

function MapScale() {
  return <Scale feet={useUnits().dist.name === 'ft'} />
}

/** What goes with the vehicles: the tooltip of the selected one (TP's settings mapicondesc and CHK_disttohomeflightdata), and a press that selects one (ClickSwapMAV). */
function Vehicles() {
  const map = useMap()
  const list = useVehicleList()
  const [swap] = useSetting('ClickSwapMAV', false)
  const [template] = useSetting('mapicondesc', '')
  const [home] = useSetting('CHK_disttohomeflightdata', false)
  const vehicle = useSelectedVehicle()
  useEffect(() => {
    if (!swap) return
    const click = (e: { point: { x: number; y: number } }) => {
      const hit = list.map((v) => ({ v, f: fastRef(v.key).current })).filter(({ f }) => f && (f.lat !== 0 || f.lng !== 0))
        .map(({ v, f }) => ({ v, p: map.project([f!.lng, f!.lat]) })).map(({ v, p }) => ({ v, away: Math.hypot(p.x - e.point.x, p.y - e.point.y) }))
        .filter((h) => h.away <= 18).sort((a, b) => a.away - b.away)[0]
      if (hit) void selectVehicle(hit.v.key)
    }
    map.on('click', click)
    return () => { map.off('click', click) }
  }, [map, list, swap])
  if (!vehicle || (!template && !home)) return null
  return <VehicleTip key={vehicle.key} vehicle={vehicle.key} home={home}>{template && <TipText vehicle={vehicle} template={template} />}</VehicleTip>
}
/** Where the vehicle is drawn, as it moves: the state's own position comes a few times a second. */
function usePlace(vehicle: string): LngLat | undefined {
  const [at, setAt] = useState<LngLat>()
  useEffect(() => {
    let frame = 0
    const look = () => {
      frame = requestAnimationFrame(look)
      const f = fastRef(vehicle).current
      const next = f && (f.lat !== 0 || f.lng !== 0) ? { lat: f.lat, lng: f.lng } : undefined
      setAt((was) => (was?.lat === next?.lat && was?.lng === next?.lng ? was : next))
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [vehicle])
  return at
}
/** Always beside the selected vehicle: how far it is from home, and the person's own text. TP has the first at the pointer, from there. */
function VehicleTip({ vehicle, home, children }: { vehicle: string; home: boolean; children?: ReactNode }) {
  const at = usePlace(vehicle)
  const from = useField<LatLngAlt | undefined>('HomeLocation', undefined), away = useField('DistToHome', 0), unit = useUnits().dist
  const far = home && from && (from.lat !== 0 || from.lng !== 0) ? `Dist to Home: ${(away * unit.multiplier).toFixed(0)} ${unit.name}` : undefined
  if (!at || (!far && !children)) return null
  return (
    <MapMarker at={at} anchor="left" z={4}>
      <div className="pill ghost s12 n col" style={{ marginLeft: 40, height: 'auto', padding: '5px 10px', whiteSpace: 'pre', alignItems: 'flex-start', gap: 2, pointerEvents: 'none' }}>
        {far && <span>{far}</span>}
        {children}
      </div>
    </MapMarker>
  )
}
/** TP's mapicondesc, filled in. */
function TipText({ vehicle, template }: { vehicle: VehicleInfo; template: string }) {
  const fields = useAllFields(), units = useUnits()
  // the mirror of a CurrentState has its fields and no more
  const state = { ...fields, options: { units }, vehicle: { sysid: vehicle.sysid, compid: vehicle.compid } } as unknown as CurrentState
  return <span>{speechConversion(state, template)}</span>
}

/** The wind: its speed, and a mark on the rim where it blows to, larger the stronger it is. None when it is calm. TP DataMapOverlay.DrawWind. */
function Wind() {
  const from = useField('wind_dir', 0), speed = useField('wind_vel', 0)
  const unit = useUnits().speed
  const map = useMap()
  const [turned, setTurned] = useState(() => map.getBearing())
  useEffect(() => {
    const turn = () => { setTurned(map.getBearing()) }
    map.on('rotate', turn)
    return () => { map.off('rotate', turn) }
  }, [map])
  const shown = speed * unit.multiplier
  const size = 6 + 4 * Math.min(1, speed / 10)
  const text = shown.toFixed(shown < 10 ? 1 : 0)
  return (
    <svg className="fly-wind" viewBox="-27 -27 54 54" role="img" aria-label={`Wind ${text} ${unit.name} from ${from.toFixed(0)} degrees`}>
      <circle r="22" style={{ fill: 'none', stroke: css('map.compassRing') }} strokeDasharray="1 3" />
      {speed >= 0.5 && (
        <g transform={`rotate(${from + 180 - turned})`} style={{ fill: css('map.compass') }}>
          <path d={`M0 -25L${size * 0.8} ${-25 + size * 1.1}H${-size * 0.8}Z`} />
          <circle cy="22" r="2.5" opacity=".65" />
        </g>
      )}
      <text textAnchor="middle" y="3" style={{ fill: css('map.label') }} fontSize="14" fontWeight="600">{text}</text>
      <text textAnchor="middle" y="13" style={{ fill: css('map.compassUnit') }} fontSize="9" fontWeight="600">{unit.name}</text>
    </svg>
  )
}

/** The vehicle's position and its height above home, or above sea level with Alt AMSL. A press shows the next coordinate system; its menu copies it. */
function Where() {
  const lat = useField('lat', 0), lng = useField('lng', 0), alt = useField('alt', 0), amsl = useField('altoffsethome', 0) !== 0
  const unit = useUnits().alt
  const [text, setText] = useSetting('Map2D_CoordinateSystem', 'GEO')
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  const system = coordSystem(text)
  const fix = lat !== 0 || lng !== 0
  const place = fix ? coordText({ lat, lng }, system) ?? '-' : 'No position'
  const height = `${(alt * unit.multiplier).toFixed(1)} ${unit.name}`
  const copy = (s: string) => void desktop.call('clipboard.write', { text: s }).catch(console.error)
  return (
    <>
      <button type="button" className="pill n s12" data-tip="The vehicle's position: press for the next coordinate system, right-click to copy it" onClick={() => setText(nextSystem(system))}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setMenu({ x: e.clientX, y: e.clientY })
        }}>
        <span>{place}</span>
        {fix && <span className="t2 note">{height} above {amsl ? 'sea level' : 'home'}</span>}
        <span className="cy">{system}</span>
      </button>
      {menu && (
        <Menu anchor={menu} label="Position" onClose={() => setMenu(undefined)} entries={[
          { label: 'Copy Location', disabled: !fix, onSelect: () => copy(copyText({ lat, lng }, system)) },
          { label: 'Copy All', disabled: !fix, onSelect: () => copy(`${system} ${place.replace(/\s+/g, ' ')} Alt ${height}`) },
        ]} />
      )}
    </>
  )
}
