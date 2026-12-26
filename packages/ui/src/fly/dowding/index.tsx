/** TP Plugins/Dowding on the FLY map: the "dowding" overlay, and the map menu's Dowding and Dowding Point At. */
import { useEffect } from 'react'
import type { LngLat } from '../../map/MapView.tsx'
import { keyOf, shown, tracking } from '@tgcs/core/outputs/dowding.ts'
import { prompt, showError, showMessage, type MenuEntry } from '../../components/index.ts'
import { MapMarker } from '../../map/index.ts'
import { useMap } from '../../map/MapView.tsx'
import { link } from '../../stores/index.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import { listen, useDowding } from './store.ts'
import './dowding.css'

/** TP updateMarkersAsNeeded: a blue dot each; a click follows it, another click lets it go */
export function DowdingLayer() {
  useEffect(listen, [])
  const map = useMap()
  const { ticks, target } = useDowding()
  const c = map.getCenter(), now = Date.now(), followed = target && 'tick' in target ? target.tick : undefined
  return ticks.filter((t) => shown(t, now, c)).map((t) => {
    const key = keyOf(t), on = key === followed
    return (
      <MapMarker key={key} at={{ lat: t.lat, lng: t.lon }}>
        <button type="button" className={`dwd${on ? ' on' : ''}`} aria-label={`Dowding ${key}`} aria-pressed={on} data-tip={on ? undefined : `${t.vendor ?? ''} ${t.model ?? ''} ${t.serial ?? ''}`.trim()}
          onClick={() => void link.call('dowding.track', { target: on ? null : { tick: key } }).catch((e: unknown) => showError('Dowding', e))}>
          {on && <span className="dwd-tip">{tracking(t)}</span>}
        </button>
      </MapMarker>
    )
  })
}

/** TP men2_Click: the tracker turns to the place clicked, at the altitude typed */
async function pointAt(at: LngLat): Promise<void> {
  const text = await prompt({ title: 'Altitude', label: 'Enter HAE altitude', value: '0' })
  if (text === null) return
  const alt = Number(text.trim().replace(',', '.'))
  if (text.trim() === '' || !Number.isFinite(alt)) return showMessage('Altitude', 'Invalid Number')
  await link.call('dowding.pointAt', { lat: at.lat, lng: at.lng, alt }).catch((e: unknown) => showError('Dowding Point At', e))
}
export const dowdingMenu = (at: LngLat): MenuEntry[] => [
  { label: 'Dowding', onSelect: () => showWindow('dowding') },
  { label: 'Dowding Point At', onSelect: () => void pointAt(at) },
]
