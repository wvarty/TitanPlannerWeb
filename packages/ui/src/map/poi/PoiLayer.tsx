import { poiInk } from '@tgcs/core/poi/poi.ts'
import { useState, type CSSProperties, type MouseEvent } from 'react'
import { Button, Dialog, Field, Labeled, Menu, NumberField, type MenuEntry } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { readSetting, writeSetting } from '../../stores/index.ts'
import { MapMarker } from '../layers.tsx'
import type { LngLat } from '../MapView.tsx'
import { hex, parseColor } from '@tgcs/core/theme/color.ts'
import { css, useToken } from '../../theme/tokens.ts'
import { addPoi, changePoi, clearPois, deletePoi, exportPois, hasPois, importPois, usePois, type Poi } from './store.ts'

/** One without a color of its own is in the theme's, as a color field takes it. */
const useAccent = () => hex(parseColor(useToken('map.poi'))!.rgb)
/** Asks for a point's name, color and position. TP PoiDialog.cs. */
function PoiDialog({ title, poi, onAnswer }: { title: string; poi: Poi; onAnswer(p: Poi | null): void }) {
  const accent = useAccent()
  const [name, setName] = useState(poi.name)
  const [color, setColor] = useState(poi.color ?? accent)
  const [at, setAt] = useState<LngLat>(poi)
  const done = () => {
    // one left in the accent stays in it, whatever the theme is later
    const picked = color.toUpperCase() === (poi.color ?? accent).toUpperCase() ? poi.color : color.toUpperCase()
    if (picked !== poi.color && picked) writeSetting('poi_color', picked)
    onAnswer({ ...at, name, color: picked })
  }
  return (
    <Dialog title={title} width={380} onClose={() => onAnswer(null)} footer={<><Button variant="primary" onClick={done}>OK</Button><Button onClick={() => onAnswer(null)}>Cancel</Button></>}>
      <div className="col g10">
        <Labeled label="Name"><Field value={name} onChange={setName} data-autofocus onCard placeholder="POI" onKeyDown={(e) => { if (e.key === 'Enter') done() }} /></Labeled>
        <div className="fx g10">
          <Labeled label="Latitude"><NumberField value={at.lat} onChange={(lat) => setAt({ ...at, lat })} min={-90} max={90} step={0.0001} decimals={7} onCard width={130} /></Labeled>
          <Labeled label="Longitude"><NumberField value={at.lng} onChange={(lng) => setAt({ ...at, lng })} min={-180} max={180} step={0.0001} decimals={7} onCard width={130} /></Labeled>
          <Labeled label="Color"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 44, height: 30 }} /></Labeled>
        </div>
      </div>
    </Dialog>
  )
}
export async function insertPoi(at: LngLat): Promise<void> {
  const poi: Poi = { lat: at.lat, lng: at.lng, name: '', color: readSetting('poi_color', '') || undefined }
  const p = await ask<Poi | null>((answer) => <PoiDialog title="Add POI" poi={poi} onAnswer={answer} />)
  if (p) addPoi(p)
}
async function editPoi(index: number, poi: Poi): Promise<void> {
  const p = await ask<Poi | null>((answer) => <PoiDialog title="Edit POI" poi={poi} onAnswer={answer} />)
  if (p) changePoi(index, p)
}
/** TP PoiMenu.Fill: for the menus of both maps. */
export const poiMenu = (at: LngLat): MenuEntry => ({
  label: 'POI', items: [
    // TP's says Insert here; Add here by the maintainer
    { label: 'Add here', onSelect: () => void insertPoi(at) },
    { label: 'Import', onSelect: () => void importPois() },
    { label: 'Export', disabled: !hasPois(), onSelect: () => void exportPois() },
    { label: 'Clear all', disabled: !hasPois(), onSelect: () => void clearPois() },
  ],
})

/** The points of interest. Each can be dragged, and has a menu of its own; `first` is what that has before Edit and Delete. */
export function PoiLayer({ first }: { first?: { label: string; run(p: Poi): void } }) {
  const pois = usePois(), color = useAccent()
  const [menu, setMenu] = useState<{ x: number; y: number; index: number }>()
  const open = menu && pois[menu.index]
  return (
    <>
      {pois.map((p, index) => (
        <MapMarker key={`${p.lat},${p.lng},${p.name}`} at={p} draggable anchor="left" onDrop={(at) => changePoi(index, { ...p, lat: at.lat, lng: at.lng })}>
          <div className="wpm poi" style={{ marginLeft: -9 }} data-tip={`${p.name}\n${p.lat.toFixed(7)}  ${p.lng.toFixed(7)}`} role="img" aria-label={`POI ${p.name}`}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e: MouseEvent) => {
              e.preventDefault()
              e.stopPropagation()
              setMenu({ x: e.clientX, y: e.clientY, index })
            }}><i style={{ '--color': p.color ?? css('map.poi'), '--ink': poiInk(p.color ?? color) } as CSSProperties} />{p.name}</div>
        </MapMarker>
      ))}
      {menu && open && (
        <Menu anchor={menu} label={open.name} onClose={() => setMenu(undefined)} entries={[
          ...(first ? [{ label: first.label, onSelect: () => first.run(open) }] : []),
          { label: 'Edit', onSelect: () => void editPoi(menu.index, open) },
          { label: 'Delete', onSelect: () => deletePoi(menu.index) },
        ]} />
      )}
    </>
  )
}
