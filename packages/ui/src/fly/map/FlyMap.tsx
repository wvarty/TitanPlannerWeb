import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DowdingLayer, dowdingMenu } from '../dowding/index.tsx'
import { speechConversion } from '@tgcs/core/state/speech.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import type { CurrentState } from '@tgcs/core/state/current-state.ts'
import { Checkbox, Disc, Icon, Menu, Segmented, type MenuEntry } from '../../components/index.ts'
import { useMapMode, type MapMode } from '../../map/camera.ts'
import { NorthButton } from '../../map/NorthButton.tsx'
import { LEAST, ModelLayer } from '../../map/ModelLayer.tsx'
import { baseOf, posesOf } from '../../map/poses.ts'
import { smoothTrack } from '../../map/track-math.ts'
import { project3, sceneOf } from '../../map/scene3d.ts'
import { Hold } from '../touch/Hold.tsx'
import { Director, FLIGHT } from './Director.tsx'
import { HudPane } from '../hud/HudPane.tsx'
import { defaults as in3D, keys as keys3D } from '../../map3d/settings.ts'
import { isShown, toggleOverlay, useVideo } from '../../video/store.ts'
import { keysText } from '../../shell/shortcut-list.ts'
import { useShortcut } from '../../shell/shortcuts.ts'
import { AreaSelect, MapView, PropagationLayer, MapMarker, recordTracks, Scale, useMap, useTrack, VehicleLayer, ZoomRail, type LngLat, type MapViewProps } from '../../map/index.ts'
import { desktop, fastRef, readField, selectVehicle, useAllFields, useField, useSelectedKey, useSelectedVehicle, useSetting, useUnits, useVehicleList } from '../../stores/index.ts'
import { flyToCoords, flyToHere, flyToHereAlt, jumpToTag, pointCameraAtCoords, pointCameraHere, setHomeHere, setOriginHere, takeoff, triggerCamera, type Point } from './commands.tsx'
import { coordSystem, coordText, copyText, nextSystem } from './coords.ts'
import { MapSettings, TRACK } from './MapSettings.tsx'
import { RemoteIdStatus } from '../../windows/outputs/RemoteIdStatus.tsx'
import { MapPictures } from '../../windows/outputs/web-images.ts'
import { Airspace } from '../../map/airspace/Airspace.tsx'
import { AdsbLayer } from '../../map/airspace/AdsbLayer.tsx'
import { AisLayer } from '../../map/airspace/AisLayer.tsx'
import { clickTaken, takeClick } from '../../map/clicks.ts'
import { pinMark } from '../../map/PointerMark.tsx'
import { insertPoi, PoiLayer, poiMenu } from '../../map/poi/PoiLayer.tsx'
import { KmlLayer } from '../../plan/kml-overlay.tsx'
import { MissionOnMap, MissionProgressBar } from './MissionOnMap.tsx'
import { OrbitLayer } from '../stacked-orbit/OrbitLayer.tsx'
import { stackedOrbitHere } from '../stacked-orbit/state.ts'
import { gimbalMenu, GimbalPointer, GimbalStage } from '../../video/GimbalOnMap.tsx'
import { PhotoLayer } from '../photos/PhotoLayer.tsx'
import { PluginLayers, pluginMenu } from '../../plugins/parts.tsx'
import { usePhotos } from '../photos/photos.ts'
import { css, token } from '../../theme/tokens.ts'

recordTracks()

/** The map of the FLY screen: TP's 2D map (FlightData.cs gMapControl1, DataMapOverlay.cs) and its 3D map (Controls/Map3D) in one (F-80). */
export function FlyMap({ touch }: { touch?: { /** the vehicle does not move the map now */ still: boolean; onHold(at: LngLat): void; children: ReactNode } } = {}) {
  const [provider] = useSetting('MapType', '')
  // only its button ends it: a map that is dragged away comes back to the vehicle (Director.tsx)
  const [follows, setFollows] = useSetting('CHK_autopan', true)
  const following = follows && !touch?.still
  const [menu, setMenu] = useState<{ at: LngLat; x: number; y: number; quick?: true }>()
  // a press on the bare map opens the few things of its menu that are done most, once it is clear that it is not the first of
  // a double press, which flies there
  const pressed = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(pressed.current), [])
  // A press that closes a menu, or the box that asks for an altitude, does only that: it opens no menu where it fell, and
  // is not the first of a double press that flies there. Known as it comes down, before the menu has heard of it.
  const closing = useRef({ now: false, at: -Infinity })
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.map')) return
      const open = document.querySelector('.pop.menu:not(.leaving)') !== null
      closing.current = { now: open, at: open ? performance.now() : closing.current.at }
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [])
  // The place something is asked about, a menu or a box, stays marked until it is answered: the map under it may move on with
  // the vehicle (PointerMark.tsx pinMark)
  const [asked, setAsked] = useState<LngLat>()
  const keep = (at: LngLat) => (what: Promise<unknown>): void => {
    setAsked(at)
    void what.catch(() => undefined).finally(() => setAsked((a) => (a === at ? undefined : a)))
  }
  const [settings, setSettings] = useState(false)
  const overlap = usePhotos((s) => s.overlap)
  const vehicle = useSelectedKey()
  const wind = useSetting('Map2D_ShowWind', true)[0]
  const where = useSetting('Map2D_ShowPosition', true)[0]
  const several = useVehicleList().length > 1
  const copter = useSelectedVehicle()?.firmware === 'ArduCopter2'
  // TP's Dowding plugin adds its two where it is installed, which it is not in TP's own build: here while Dowding is enabled
  const [dowding] = useSetting('Dowding_enabled', false)
  return (
    <>
      <GimbalStage>
      <MapView provider={provider} label="Map" tilt
        {...(!touch && { onDoubleClick: (at, e) => {
          clearTimeout(pressed.current)
          if (performance.now() - closing.current.at < CLOSED_MS) return
          // a waypoint's own click is the one that counts there. Always, by the maintainer: TP has a setting for it
          // (DoubleClickFlyToHere)
          if (!(e.originalEvent.target as Element).closest('.wpm')) keep(at)(flyToHere(at, { x: e.originalEvent.clientX, y: e.originalEvent.clientY }))
        }, onClick: (at, e) => {
          const press = e.originalEvent
          if (closing.current.now) return
          if (press.ctrlKey) return keep(at)(flyToHere(at, { x: press.clientX, y: press.clientY }))
          // not on a marker, and not one that a vehicle or an aircraft took, which is known once every listener has had it
          if (!(press.target instanceof HTMLCanvasElement)) return
          clearTimeout(pressed.current)
          pressed.current = setTimeout(() => { if (!clickTaken(press)) setMenu({ at, x: press.clientX, y: press.clientY, quick: true }) }, DOUBLE_MS)
        }, onContextMenu: (at, e) => {
          clearTimeout(pressed.current)
          setMenu({ at, x: e.clientX, y: e.clientY })
        } } satisfies Partial<MapViewProps>)}>
        <Held at={menu?.at ?? asked} />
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
        <Views vehicle={vehicle} following={following} />
        {/* touch has the HUD on the screen already */}
        {!touch && <FpvHud />}
        {touch && <Hold onHold={touch.onHold} />}
        {touch?.children}
        {touch ? <div className="over"><div className="tmap-right col g8">
          <button type="button" className="tmap" onClick={() => setSettings(true)}><Icon name="layers" size={22} />Map</button>
          <button type="button" className="tmap" aria-pressed={follows} onClick={() => setFollows(!follows)}><Icon name="follow" size={22} />Follow</button>
          <TouchViews vehicle={vehicle !== undefined} />
        </div></div> : <div className="over">
          {/* Two lines, the mission's strip beside the first, or one line without it: laid out, so that they are in line
              whatever sizes a theme gives the buttons (fly.css) */}
          <div className="fly-top">
            <Disc icon="wrench" label="Map Settings" className="tool" onClick={() => setSettings(true)} />
            <MissionProgressBar />
            <Disc icon="follow" label="Follow" pressed={following} className={following ? 'follow on' : 'follow'} onClick={() => setFollows(!following)} />
            <ViewSwitch vehicle={vehicle !== undefined} />
          </div>
          <Free over><ZoomRail /></Free>
          <div className="fly-where col g6">
            {wind && <Wind />}
            <RemoteIdStatus />
            <Free><MapScale /></Free>
            {where && <Where />}
          </div>
        </div>}
      </MapView>
      </GimbalStage>
      {menu && <Menu anchor={menu} entries={menu.quick ? quickMenu(menu.at, menu, keep(menu.at)) : mapMenu(menu.at, overlap, several, copter, dowding, menu, keep(menu.at))} label="Map" onClose={() => setMenu(undefined)} />}
      {settings && <MapSettings onClose={() => setSettings(false)} />}
    </>
  )
}

/** From above, from the side, behind the vehicle and from it: the one map's views. The last two go with a vehicle. */
function ViewSwitch({ vehicle }: { vehicle: boolean }) {
  const [mode, setMode] = useMapMode()
  const [hud, setHud] = useSetting(keys3D.hud, in3D.hud)
  // TP's key of its 3D map
  useShortcut('Alt+F', 'Look from the vehicle, and back', () => { if (vehicle) setMode(mode === 'fpv' ? 'chase' : 'fpv') })
  // TP's key is the video's, where the HUD has it, and of the HUD over the view from the vehicle otherwise
  useShortcut('Alt+H', 'Show the HUD over the 3D map, and hide it', () => {
    if (mode !== 'fpv' || isShown(useVideo.getState().hud)) toggleOverlay()
    else setHud(!hud)
  })
  return (
    <div className="fly-view">
      <NorthButton />
      <Segmented<'2d' | '3d' | 'chase' | 'fpv'> look="accent" label="View" value={mode} onChange={setMode} options={[
          { value: '2d', label: '2D', tip: 'From above' }, { value: '3d', label: '3D', tip: 'Or drag with the middle button' },
          { value: 'chase', label: 'Chase', disabled: !vehicle, tip: 'Behind the vehicle. Drag to go round it, scroll to come closer' }, { value: 'fpv', label: 'FPV', disabled: !vehicle, tip: `From the vehicle (${keysText('Alt+F')})` },
        ]} />
      {mode === 'fpv' && <Checkbox checked={hud} onChange={setHud}>HUD</Checkbox>}
    </div>
  )
}
const VIEWS: [MapMode, string][] = [['2d', '2D'], ['3d', '3D'], ['chase', 'Chase'], ['fpv', 'FPV']]
/** The same views for a finger: one button, which says the view there is. */
function TouchViews({ vehicle }: { vehicle: boolean }) {
  const [mode, setMode] = useMapMode()
  const [anchor, setAnchor] = useState<Element>()
  return (
    <>
      <button type="button" className="tmap" aria-label="View" onClick={(e) => setAnchor(e.currentTarget)}><Icon name="cube" size={22} />{VIEWS.find(([m]) => m === mode)![1]}</button>
      {anchor && <Menu anchor={anchor} label="View" onClose={() => setAnchor(undefined)} entries={VIEWS.map(([m, label]) => ({ label, checked: m === mode, disabled: !vehicle && (m === 'chase' || m === 'fpv'), onSelect: () => { setMode(m); setAnchor(undefined) } }))} />}
    </>
  )
}
/** TP's HUD Overlay of its 3D map (Map3D.cs:527, map3d_hud_overlay): the HUD's marks over the view from the vehicle, which is where they are of it. */
function FpvHud() {
  const [mode] = useMapMode()
  const [hud] = useSetting(keys3D.hud, in3D.hud)
  // With the view it comes as the camera arrives: its fade ends when the flight to the view does. Ticked while the camera is
  // there already, it comes at once; and it goes at once, with its tick or with the view
  const [was, setWas] = useState(mode)
  const [arrived, setArrived] = useState(true)
  const fresh = was !== mode
  if (fresh) {
    setWas(mode)
    setArrived(false)
  }
  useEffect(() => {
    if (mode !== 'fpv' || arrived) return
    const timer = setTimeout(() => setArrived(true), FLIGHT - HUD_FADE)
    return () => clearTimeout(timer)
  }, [mode, arrived])
  const on = mode === 'fpv' && hud && arrived && !fresh
  // it fades in and out, and is there until it is out of sight
  const [there, setThere] = useState(on)
  if (on && !there) setThere(true)
  useEffect(() => {
    if (on || !there) return
    const timer = setTimeout(() => setThere(false), HUD_FADE)
    return () => clearTimeout(timer)
  }, [on, there])
  return there ? <div className={on ? 'fly-hudover on' : 'fly-hudover'} style={{ transitionDuration: `${HUD_FADE}ms` }}><HudPane overlay /></div> : null
}
/** how long the HUD over the map takes to come and to go, in ms */
const HUD_FADE = 250
/**
 * What is of the map's own zoom: not there while the camera goes with a vehicle, whose distance is another, nor while it
 * is on its way from that to a view of the map's own, when the zoom is the flight's and not the one it lands at. It fades
 * in once the camera is there, and out with the view. `over`: it has the whole map to lay itself out in, as its controls do.
 */
function Free({ children, over = false }: { children: ReactNode; over?: boolean }) {
  const [mode] = useMapMode()
  const rig = (m: string) => m === 'chase' || m === 'fpv'
  const [was, setWas] = useState(mode)
  const [arrived, setArrived] = useState(true)
  const fresh = was !== mode
  if (fresh) {
    setWas(mode)
    // between two of the map's own views it tilts where it is, unless it was still on its way to the first
    setArrived(arrived && !rig(was) && !rig(mode))
  }
  useEffect(() => {
    if (arrived) return
    const timer = setTimeout(() => setArrived(true), FLIGHT + 150)
    return () => clearTimeout(timer)
  }, [arrived, mode])
  const on = !rig(mode) && arrived && !fresh
  const [there, setThere] = useState(on)
  if (on && !there) setThere(true)
  useEffect(() => {
    if (on || !there) return
    const timer = setTimeout(() => setThere(false), HUD_FADE)
    return () => clearTimeout(timer)
  }, [on, there])
  return there ? <div className={`fly-free${over ? ' over' : ''}${on ? ' on' : ''}`}>{children}</div> : null
}
/** how long the camera takes out of the view from the vehicle, and a little more, in ms */
const LEAVES = 1500
/** The vehicles' models, and what moves the camera with a vehicle. The one looked from has no model: it would be all around the eye. */
function Views({ vehicle, following }: { vehicle: string | undefined; following: boolean }) {
  const [mode] = useMapMode()
  // it is still the one looked from on the camera's way out of it
  const fpv = mode === 'fpv'
  const [within, setWithin] = useState(fpv)
  if (fpv && !within) setWithin(true)
  useEffect(() => {
    if (fpv || !within) return
    const timer = setTimeout(() => setWithin(false), LEAVES)
    return () => clearTimeout(timer)
  }, [fpv, within])
  return (
    <>
      <ModelLayer hide={within ? vehicle : undefined} />
      <Director vehicle={vehicle} follow={following} />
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
/** how long a press waits for a second one, which with the first flies there, and what Go here says of that */
const DOUBLE_MS = 250, DOUBLE = 'Double click'
/** a double press this soon after a press that closed a menu has that press for its first */
const CLOSED_MS = 700
/**
 * What a press on the map opens: the three of its menu that are done most. By the maintainer (F-105); TP's map has its menu on
 * the right button alone, which has all of it here too.
 */
export const quickMenu = (at: LngLat, from?: Point, keep: (what: Promise<unknown>) => void = (what) => void what): MenuEntry[] => [
  { label: 'Go here', shortcut: DOUBLE, onSelect: () => keep(flyToHere(at, from)) },
  { label: 'Add POI', onSelect: () => keep(insertPoi(at)) },
  { label: 'Point gimbal', onSelect: () => keep(pointCameraHere(at)) },
]
/** Holds the map's mark at a place while something is asked about it; lets it go with none. */
function Held({ at }: { at: LngLat | undefined }) {
  const map = useMap()
  const lat = at?.lat, lng = at?.lng
  useEffect(() => {
    pinMark(map, lat === undefined || lng === undefined ? undefined : { lat, lng })
    return () => pinMark(map, undefined)
  }, [map, lat, lng])
  return null
}
/** `from`: where on the screen the menu was asked for; what it asks next is asked there. `keep`: until that is answered. */
export function mapMenu(at: LngLat, overlap: boolean, several: boolean, copter: boolean, dowding: boolean, from?: Point, keep: (what: Promise<unknown>) => void = (what) => void what): MenuEntry[] {
  return [
    { label: 'Go here', shortcut: DOUBLE, onSelect: () => keep(flyToHere(at, from)) },
    { label: 'Set altitude', onSelect: () => keep(flyToHereAlt(from)) },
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

/**
 * The way the selected vehicle came, at the heights it flew: a curve through where it was every third of a second, and from
 * the last of those to the vehicle itself, where it is drawn now. Flight Path in Map Settings turns it off.
 */
function Track() {
  const map = useMap()
  const vehicle = useSelectedKey()
  const points = useTrack(vehicle)
  const [shown] = useSetting(TRACK, true)
  const end = useRef<{ lat: number; lng: number; alt: number }>(undefined)
  useEffect(() => {
    if (vehicle === undefined || !shown) return
    const scene = sceneOf(map), base = baseOf(vehicle)
    // without the newest, which the vehicle as it is drawn may not have reached: the line would go past it and back
    const path = smoothTrack(points.slice(0, -1).map((p) => ({ lat: p.lat, lng: p.lng, alt: base + p.alt })))
    end.current = path.at(-1)
    scene.set('track', { lines: [{ path, color: token('map.track'), width: 2.5 }] })
    return () => {
      end.current = undefined
      scene.set('track', undefined)
    }
  }, [map, vehicle, points, shown])
  useEffect(() => {
    if (vehicle === undefined || !shown) return
    const poses = posesOf(map), scene = sceneOf(map)
    let was = ''
    const off = poses.use(() => {
      // to the vehicle while it is armed, as the path is of then: disarmed and carried off, no line goes after it
      const p = readField<boolean>('armed', vehicle) === true ? poses.get(vehicle) : undefined, from = end.current
      const now = p && from ? `${from.lat} ${from.lng} ${p.lat.toFixed(7)} ${p.lng.toFixed(7)} ${p.alt.toFixed(1)}` : ''
      if (now === was) return
      was = now
      scene.set('track-head', p && from ? { lines: [{ path: [from, { lat: p.lat, lng: p.lng, alt: p.alt }], color: token('map.track'), width: 2.5 }] } : undefined)
    })
    return () => {
      off()
      scene.set('track-head', undefined)
    }
  }, [map, vehicle, shown])
  return null
}

function MapScale() {
  return <Scale feet={useUnits().dist.name === 'ft'} />
}

/** What goes with the vehicles: the tooltip of the selected one (TP's setting mapicondesc), and a press that selects one (ClickSwapMAV). */
function Vehicles() {
  const map = useMap()
  const list = useVehicleList()
  const [swap] = useSetting('ClickSwapMAV', false)
  const [template] = useSetting('mapicondesc', '')
  const vehicle = useSelectedVehicle()
  useEffect(() => {
    if (!swap) return
    const click = (e: { point: { x: number; y: number }; originalEvent: Event }) => {
      // where each is drawn: at its height
      const hit = list.map((v) => ({ v, f: fastRef(v.key).current })).filter(({ f }) => f && (f.lat !== 0 || f.lng !== 0))
        .map(({ v, f }) => ({ v, p: project3(map, { lat: f!.lat, lng: f!.lng, alt: baseOf(v.key) + f!.alt }) })).map(({ v, p }) => ({ v, away: p ? Math.hypot(p.x - e.point.x, p.y - e.point.y) : Infinity }))
        // as far for a finger, whose vehicles are drawn smaller
        .filter((h) => h.away <= LEAST / 2 + 4).sort((a, b) => a.away - b.away)[0]
      if (!hit) return
      takeClick(e.originalEvent)
      void selectVehicle(hit.v.key)
    }
    map.on('click', click)
    return () => { map.off('click', click) }
  }, [map, list, swap])
  if (!vehicle || !template) return null
  return <VehicleTip key={vehicle.key} vehicle={vehicle.key}><TipText vehicle={vehicle} template={template} /></VehicleTip>
}
/** Where the vehicle is drawn, as it moves: the state's own position comes a few times a second. */
function usePlace(vehicle: string): (LngLat & { alt: number }) | undefined {
  const [at, setAt] = useState<LngLat & { alt: number }>()
  useEffect(() => {
    let frame = 0
    const look = () => {
      frame = requestAnimationFrame(look)
      const f = fastRef(vehicle).current
      const next = f && (f.lat !== 0 || f.lng !== 0) ? { lat: f.lat, lng: f.lng, alt: Math.round(baseOf(vehicle) + f.alt) } : undefined
      setAt((was) => (was?.lat === next?.lat && was?.lng === next?.lng && was?.alt === next?.alt ? was : next))
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [vehicle])
  return at
}
/** Always beside the selected vehicle, at its height: the person's own text. */
function VehicleTip({ vehicle, children }: { vehicle: string; children: ReactNode }) {
  const at = usePlace(vehicle)
  if (!at) return null
  return (
    <MapMarker at={at} anchor="left" z={4} alt={at.alt}>
      <div className="pill ghost s12 n col" style={{ marginLeft: 40, height: 'auto', padding: '5px 10px', whiteSpace: 'pre', alignItems: 'flex-start', gap: 2, pointerEvents: 'none' }}>{children}</div>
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
