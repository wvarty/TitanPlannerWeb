import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { Button, Disc, Icon, IconButton, Menu, Pill, type IconName, type MenuEntry } from '../components/index.ts'
import { useT } from '../components/text.ts'
import { mapMode, setMapMode } from '../map/camera.ts'
import { ModelLayer } from '../map/ModelLayer.tsx'
import { NorthButton } from '../map/NorthButton.tsx'
import { TiltButton } from '../map/TiltButton.tsx'
import { AreaSelect, MapView, PropagationLayer, Scale, useMap, VehicleLayer, ZoomRail, type LngLat } from '../map/index.ts'
import { pickProvider, useProviders } from '../map/MapView.tsx'
import { PoiLayer } from '../map/poi/PoiLayer.tsx'
import { Airspace } from '../map/airspace/Airspace.tsx'
import { useSetting, useUnits } from '../stores/index.ts'
import { mac } from '../shell/shortcuts.ts'
import { isTouch, useForm, useTouch } from '../stores/form.ts'
import { Hold } from '../fly/touch/Hold.tsx'
import { useTouchPlan } from './touch-plan.ts'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { editor, plan, usePlan, usePlanScreen } from './context.ts'
import { Estimate, HomePill, PointerCard, PolygonCard, WaypointCard } from './cards.tsx'
import { outlineAt, pressWhileDrawing, useDrawing } from './drawing.ts'
import { addHere } from './edit.ts'
import { extensions } from './extensions.ts'
import { Ghost } from './Ghost.tsx'
import { loadKml, loadPlan, loadShape, savePlan, takeFiles } from './files.ts'
import { KmlLayer } from './kml-overlay.tsx'
import { mapEntries, partEntries, polygonEntries, zoomEntries } from './map-menu.ts'
import { injectCustomMap, Measure, offlineMaps } from './map-tools.tsx'
import { Boxes, corner, Drawn, FencePlan, finishDrawing, Grid, MarkedArea, Mission, outlines, Polygons, RallyPlan, type Target } from './PlanLayers.tsx'
import { usePointer } from './state.ts'
import type { MissionProfile } from '@tgcs/core/mission/profile.ts'
import { PROFILE_HEAD, ProfileMark, TerrainProfile } from './TerrainProfile.tsx'
import { chooseMethod, readPlan, transferMethod, writePlan } from './transfer.tsx'
import { below, findLocation } from './view.ts'

const onMarker = (e: MapMouseEvent) => (e.originalEvent.target as Element).closest('.maplibregl-marker') !== null
const centerOf = (): LngLat => {
  const c = plan().map?.getCenter()
  return c ? { lat: c.lat, lng: c.lng } : { lat: 0, lng: 0 }
}

/** What a click on the map is for. TP MainMap_MouseUp, FlightPlanner.PolygonDrawing.cs. */
function click(at: LngLat, e: MapMouseEvent): void {
  // one with a key held is for picking or marking
  if (onMarker(e) || (mac ? e.originalEvent.metaKey : e.originalEvent.ctrlKey) || e.originalEvent.altKey || e.originalEvent.button !== 0) return
  const place = { lat: at.lat, lng: at.lng }
  const { pick } = usePlanScreen.getState()
  if (pick) return pick.done(place)
  const { corners } = useDrawing.getState()
  if (corners) {
    const what = pressWhileDrawing(corners.map((c) => e.target.project([c.lng, c.lat])), e.point)
    if (what === 'finish') finishDrawing()
    else if (what === 'corner') useDrawing.setState({ corners: [...corners, place] })
    return
  }
  corner.now = undefined
  if (extensions.some((x) => x.onMapClick?.(plan(), place))) return
  const hit = outlineAt(outlines(e), e.point)
  if (hit) return plan().selectPolygon(hit)
  // with a finger the map is moved, and Add has the place under its crosshair
  if (!isTouch()) void addHere(place)
}

/** Hands the map to the screen's state while it is there. */
function Share() {
  const map = useMap()
  useEffect(() => {
    usePlanScreen.setState({ map })
    return () => usePlanScreen.setState({ map: undefined })
  }, [map])
  return null
}

export function PlanMap({ profile }: { profile: MissionProfile | undefined }) {
  const { vehicle, polygon, type } = usePlan()
  const pick = usePlanScreen((s) => s.pick)
  const drawing = useDrawing((s) => s.corners !== undefined)
  const [provider] = useSetting('MapType', '')
  const [menu, setMenu] = useState<{ at: LngLat; x: number; y: number; target: Target | undefined }>()
  const [button, setButton] = useState<{ anchor: Element; label: string; entries: () => MenuEntry[] }>()
  const [card, setCard] = useState<number>()
  const [grid, setGrid] = useState(false)
  const touch = useTouch(), phone = useForm((s) => s.form === 'phone'), adding = useTouchPlan((s) => s.adding)
  // over a phone's map there is no room for it until it is asked for
  const [terrain, setTerrain] = useState(false)
  const profileShown = !touch || (terrain && !adding)
  const [saved, save] = useSetting('plan_terrain_profile_height', 142)
  const [live, setLive] = useState<number>()
  const [open] = useSetting('plan_terrain_profile_open', true)
  const height = live ?? saved
  const foot = profileShown ? 12 + (open ? height : PROFILE_HEAD) + 10 : 10
  useEffect(() => { below.height = foot }, [foot])
  useEffect(() => setCard(undefined), [type])
  const opened = useRef(false)
  const handlers = {
    onOpen: setCard,
    onMenu: (e: MouseEvent, target: Target) => {
      const { map } = plan()
      if (!map) return
      const r = map.getContainer().getBoundingClientRect()
      const at = map.unproject([e.clientX - r.left, e.clientY - r.top])
      setMenu({ at: { lat: at.lat, lng: at.lng }, x: e.clientX, y: e.clientY, target })
    },
  }
  const show = (label: string, entries: () => MenuEntry[]) => (e: MouseEvent<HTMLElement>) => setButton({ anchor: e.currentTarget, label, entries })
  const [type_, setType] = useSetting('MapType', ''), providers = useProviders()
  const mapMenu: MenuEntry[] = !touch ? [] : [
    { label: 'Map type', items: providers.map((p) => ({ label: p.name, checked: p.id === pickProvider(providers, type_)?.id, onSelect: () => setType(p.id) })) },
    { label: 'Zoom to', items: zoomEntries() }, { label: 'Find Location', onSelect: () => void findLocation() },
    ...(plan().map ? [{ label: '3D', checked: mapMode(plan().map!) !== '2d', onSelect: () => setMapMode(plan().map!, mapMode(plan().map!) === '2d' ? '3d' : '2d') }] : []),
    { label: 'Terrain Profile', checked: terrain, onSelect: () => setTerrain(!terrain) }, { label: 'Grid', checked: grid, onSelect: () => setGrid(!grid) }, 'divider',
    { label: 'Offline Maps', onSelect: offlineMaps }, { label: 'Inject Custom Map', onSelect: () => void injectCustomMap() },
  ]
  return (
    <div className={`plan-map${drawing || pick ? ' aiming' : ''}`} style={{ '--foot': `${foot}px` } as CSSProperties} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={(e) => {
      if (!e.dataTransfer.files.length) return
      e.preventDefault()
      void Promise.all([...e.dataTransfer.files].map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))).then((files) => takeFiles(files))
    }} onPointerDownCapture={(e) => {
      // a press that closes a menu does only that. A menu's own presses come through here too
      if ((e.target as Element).closest('.map')) opened.current = document.querySelector('.menu:not(.leaving)') !== null
    }}>
      <MapView provider={provider} label="Plan map" tilt onPointer={(at) => usePointer.setState({ at: at && { lat: at.lat, lng: at.lng } })}
        onClick={(at, e) => {
          if (!opened.current) click(at, e)
        }}
        onDoubleClick={(_, e) => { if (useDrawing.getState().corners && !onMarker(e)) finishDrawing() }}
        onContextMenu={(at, e) => {
          if (touch) return
          if (useDrawing.getState().corners) return finishDrawing()
          setMenu({ at: { lat: at.lat, lng: at.lng }, x: e.clientX, y: e.clientY, target: undefined })
        }}>
        <Share />
        {touch && <Hold skip=".maplibregl-marker" onHold={(at, x, y) => { if (useDrawing.getState().corners) finishDrawing(); else setMenu({ at, x, y, target: undefined }) }} />}
        <Airspace plan />
        {grid && <Grid />}
        <AreaSelect />
        <Propagation />
        <KmlLayer />
        <FencePlan {...handlers} />
        <Polygons {...handlers} />
        <Mission {...handlers} />
        <RallyPlan {...handlers} />
        <Ghost />
        <PoiLayer />
        <VehicleLayer />
        <ModelLayer />
        {extensions.map((x, i) => x.Layer && <ErrorBoundary key={i} name="A part of PLAN"><x.Layer /></ErrorBoundary>)}
        <MarkedArea /><Drawn /><Measure /><Boxes />
        <ProfileMark profile={profile} />
        <div className="over">
          {touch && <>
            {adding && <svg className="tplan-aim" viewBox="-50 -50 100 100" aria-hidden><circle r="24" /><circle className="dot" r="2.5" /><path d="M0 -50V-14M0 50V14M-50 0H-14M50 0H14" /></svg>}
            <div className="tmap-right col g8">
              <button type="button" className="tmap" disabled={!editor.canUndo} onClick={() => editor.undo()}><Icon name="undo" size={22} />Undo</button>
              <button type="button" className="tmap" onClick={show('Map', () => mapMenu)}><Icon name="layers" size={22} />Map</button>
              {!adding && <button type="button" className="tmap" onClick={show('Survey', () => [...polygonEntries(centerOf()), 'divider', ...partEntries('map', centerOf())])}><Icon name="poly" size={22} />Survey</button>}
              {!adding && <button type="button" className="tmap" onClick={show('Plan', () => [...loadEntries(), { label: 'Save File', onSelect: () => void savePlan() }, 'divider', { label: 'How to write', items: methodEntries() }])}><Icon name="folder" size={22} />File</button>}
            </div>
          </>}
          {!touch && <div className="plan-top">
            <Pill className="plan-tools">
              <Tool icon="folder" label="Load File" look="pri" onClick={show('Load File', loadEntries)} />
              <Tool icon="save" label="Save File" look="pri" onClick={() => void savePlan()} />
              <Tool icon="search" label="Find Location" onClick={() => void findLocation()} />
              <Tool icon="layers" label="Offline Maps" onClick={offlineMaps} />
            </Pill>
            <Pill className="plan-tools">
              <IconButton icon="undo" label="Undo" disabled={!editor.canUndo} onClick={() => editor.undo()} />
              <IconButton icon="redo" label="Redo" disabled={!editor.canRedo} onClick={() => editor.redo()} />
            </Pill>
            <span className="grow" />
            <Pill className="plan-tools">
              <Tool icon="dl" label="Read" look="pri" worded disabled={!vehicle} onClick={() => void readPlan()} />
              <Tool icon="ul" label="Write" look="write" worded disabled={!vehicle} onClick={() => void writePlan()} />
              <Method onClick={show('How to write', methodEntries)} />
            </Pill>
          </div>}
          {!touch && <div className="plan-left col g8">
            <Disc icon="poly" label="Polygon" onClick={show('Polygon', () => polygonEntries(centerOf()))} />
            <Disc icon="tgt" label="Zoom to" onClick={show('Zoom to', zoomEntries)} />
            <Disc icon="layers" label="Map" onClick={show('Map', () => [{ label: 'Grid', checked: grid, onSelect: () => setGrid(!grid) }, 'divider', { label: 'Inject Custom Map', onSelect: () => void injectCustomMap() }])} />
            <TiltButton />
            <NorthButton />
            <Parts />
          </div>}
          {!touch && <><ZoomRail /><MapType /></>}
          {!polygon ? null : <PolygonCard />}
          {card !== undefined && type === 0 && editor.row(card) && <WaypointCard key={card} rowKey={card} onClose={() => setCard(undefined)} />}
          {(pick ?? drawing) && <div className="pill plan-prompt s14">{pick ? pick.prompt : touch ? 'Tap to place each corner' : 'Click to place each corner'}
            {pick ? <Button size="small" onClick={() => pick.done(undefined)}>Cancel</Button> : <><Button size="small" variant="primary" onClick={finishDrawing}>Done</Button></>}</div>}
          {!touch && <div className="plan-scale" style={{ bottom: foot + 72 }}><MapScale /></div>}
          {!touch && <PointerCard bottom={foot + 36} />}
          {!adding && <Estimate bottom={foot} />}
          {!phone && <HomePill bottom={foot} />}
          {profileShown && <TerrainProfile profile={profile} height={height} onHeight={(h, done) => {
            const most = (plan().map?.getContainer().clientHeight ?? 600) - 220
            const next = Math.min(Math.max(120, most), h)
            if (!done) return setLive(next)
            setLive(undefined)
            save(Math.round(next))
          }} />}
        </div>
      </MapView>
      {menu && <Menu anchor={menu} entries={mapEntries(menu.at, menu.target)} label="Plan map" onClose={() => setMenu(undefined)} />}
      {button && <Menu anchor={button.anchor} entries={button.entries()} label={button.label} onClose={() => setButton(undefined)} />}
    </div>
  )
}
const loadEntries = (): MenuEntry[] => [
  { label: 'Load WP File', shortcut: 'Ctrl+O', onSelect: () => void loadPlan() }, { label: 'Load and Append', onSelect: () => void loadPlan(true) },
  { label: 'Load KML File', onSelect: () => void loadKml() }, { label: 'Load SHP File', onSelect: () => void loadShape() },
]
const methodEntries = (): MenuEntry[] => {
  const now = transferMethod(editor.type)
  return [
    { label: 'Standard', ...(now === 'Standard' && { icon: 'check' as const }), onSelect: () => chooseMethod('Standard') },
    { label: 'Fast', disabled: editor.type !== 0, end: 'missions only', ...(now === 'Fast' && { icon: 'check' as const }), onSelect: () => chooseMethod('Fast') },
    { label: 'MAVFTP', ...(now === 'MAVFTP' && { icon: 'check' as const }), onSelect: () => chooseMethod('MAVFTP') },
  ]
}
function Method({ onClick }: { onClick(e: MouseEvent<HTMLElement>): void }) {
  const { type } = usePlan()
  useSetting('UseMissionMAVFTP', false)
  useSetting('plan_write_fast', false)
  return <button type="button" className="fx g4 s12 b t2 method" aria-haspopup="menu" aria-label="How to write" onClick={onClick}>{transferMethod(type)}<Icon name="down" size={12} /></button>
}
/** `look`: TP's own buttons there (FlightPlanner.MapOverlay.cs AddPlanButtons): the files and Read in the accent, Write in red. */
function Tool({ icon, label, look, worded, disabled, onClick }: { icon: IconName; label: string; look?: 'pri' | 'write'; /** keeps its word where there is little room */ worded?: boolean; disabled?: boolean; onClick(e: MouseEvent<HTMLElement>): void }) {
  const t = useT()
  return <button type="button" className={`ptool${look ? ` ${look}` : ''}`} aria-label={t(label)} data-tip={t(label)} disabled={disabled} onClick={onClick}><Icon name={icon} size={15} /><span className={worded ? 'kept' : ''}>{t(label)}</span></button>
}
/** The round buttons of the other parts: Fixed Wing Autoland. */
function Parts() {
  usePlan()
  return partEntries('map', centerOf()).map((e) => (e !== 'divider' && 'label' in e ? <Disc key={e.label} icon={e.icon ?? 'plan'} label={e.label} disabled={e.disabled} onClick={e.onSelect} /> : null))
}
function MapScale() {
  return <Scale feet={useUnits().dist.name === 'ft'} />
}
/** TP comboBoxMapType: the map under the plan, which the FLY map shares. */
function MapType() {
  const providers = useProviders()
  const [type, setType] = useSetting('MapType', '')
  const [anchor, setAnchor] = useState<Element>()
  const shown = pickProvider(providers, type)
  return (
    <>
      <button type="button" className="pill s12 plan-type" aria-haspopup="menu" aria-label={`Map type: ${shown?.name ?? ''}`} onClick={(e) => setAnchor(e.currentTarget)}>{shown?.name ?? 'Map type'}<Icon name="down" size={12} /></button>
      {anchor && <Menu anchor={anchor} placement="below-end" label="Map type" onClose={() => setAnchor(undefined)} entries={providers.map((p) => ({
        label: p.name, ...(p.id === shown?.id && { icon: 'check' as const }), onSelect: () => setType(p.id),
      }))} />}
    </>
  )
}

function Propagation() {
  usePlan()
  return <PropagationLayer home={editor.home} />
}
