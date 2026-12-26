/** Geotag Photos: where each photo of a flight was taken, from its log, and copies of them that say so. TP GeoRef/georefimage.cs and .Layout.cs. */
import { useEffect, useRef, useState } from 'react'
import { Button, Card } from '../../components/index.ts'
import { inBrowser } from '../../stores/browser.ts'
import { services } from '../../stores/index.ts'
import { Cell, NumberCell, SelectCell, TickCell } from '../../plan/survey/cells.tsx'
import { GeotagMap } from './GeotagMap.tsx'
import { browseFolder, browseLog, change, estimate, matchPhotos, openKml, tagPhotos, useGeotag, type Way } from './state.ts'
import './geotag.css'

const WAYS: { value: Way; label: string; about: string }[] = [
  { value: 'cam', label: 'Camera messages', about: 'The log has a CAM message for each photo the camera took, in the order of the files.' },
  { value: 'trig', label: 'Trigger messages', about: 'The log has a TRIG message for each time the camera was fired, in the order of the files.' },
  { value: 'time', label: 'Time of day', about: 'Each photo is where the vehicle was at the time in its file, put right by how far the camera’s clock was off.' },
]

function PathCell({ name, path, onBrowse }: { name: string; path: string; onBrowse(): Promise<void> }) {
  return (
    <Cell name={name} hint={path || undefined}>
      <span className="path" aria-label={name}>{path && <bdi>{path}</bdi>}</span>
      <Button size="small" aria-label={`Browse for ${name}`} onClick={() => { onBrowse().catch(console.error) }}>Browse</Button>
    </Cell>
  )
}
function Photo() {
  const { match, shown } = useGeotag()
  const photos = match?.photos ?? []
  const at = photos.findIndex((p) => p.path === shown)
  const [picture, setPicture] = useState<{ path: string; url: string | null }>()
  useEffect(() => {
    if (!shown) return
    let url: string | null = null
    let gone = false
    const show = (b: Uint8Array<ArrayBuffer> | null) => {
      if (gone) return
      url = b && URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))
      setPicture({ path: shown, url })
    }
    services.call('geotag.photo', { path: shown }).then(show, () => { show(null) })
    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [shown])
  const step = (by: number) => { useGeotag.setState({ shown: photos[(at + by + photos.length) % photos.length]?.path }) }
  const photo = photos[at]
  return (
    <div className="geotag-photo">
      {!photo || picture?.path !== photo.path ? <div className="none">{photo ? 'Opening…' : 'Click a photo on the map to see it here'}</div>
        : picture.url ? <img src={picture.url} alt={photo.name} /> : <div className="none">This photo can’t be shown here</div>}
      {photos.length > 0 && (
        <div className="bar">
          <Button size="small" variant="ghost" icon="left" aria-label="Previous photo" onClick={() => { step(at < 0 ? 0 : -1) }} />
          <span title={photo?.name}>{photo ? `${photo.name}, ${at + 1} of ${photos.length}` : `${photos.length} photos`}</span>
          <Button size="small" variant="ghost" icon="right" aria-label="Next photo" onClick={() => { step(1) }} />
        </div>
      )}
    </div>
  )
}
function Output() {
  const lines = useGeotag((s) => s.lines)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [lines])
  return <div className="geotag-out" ref={box} role="log" aria-label="Output" tabIndex={0}>{lines.join('\n')}</div>
}
const pick = (path: string) => { useGeotag.setState({ shown: path }) }

export default function Geotag() {
  const s = useGeotag()
  const matched = !!s.match?.photos
  const { by } = s
  return (
    <div className="geotag">
      <div className="geotag-left">
        <GeotagMap match={s.match} shown={s.shown} onPick={pick} />
        <div className="geotag-below"><Output /><Photo /></div>
      </div>
      <div className="geotag-side">
        <div className="cards">
          <Card title="Files">
            <PathCell name="Flight log" path={s.log} onBrowse={browseLog} />
            <PathCell name="Photos" path={s.folder} onBrowse={browseFolder} />
          </Card>
          <Card title="Matching the photos">
            <span className="about">{WAYS.find((w) => w.value === by)!.about}</span>
            <SelectCell name="By" value={by} options={WAYS} onChange={(v) => { change({ by: v }) }} />
            {by === 'time' ? (
              <>
                <NumberCell name="Time offset" value={s.offset} onChange={(offset) => { change({ offset }) }} min={-1e6} max={1e6} decimals={2} unit="s" />
                <Button size="small" tip="Works it out from the first photos and the log" onClick={() => void estimate()}>Estimate</Button>
                <TickCell name="Positions from camera messages" value={s.camPositions} onChange={(camPositions) => { change({ camPositions }) }} />
              </>
            ) : (
              <>
                <NumberCell name="Skip at the start" value={s.dropStart} onChange={(dropStart) => { change({ dropStart }) }} min={0} max={900} unit="photos" />
                <NumberCell name="Skip at the end" value={s.dropEnd} onChange={(dropEnd) => { change({ dropEnd }) }} min={0} max={900} unit="photos" />
              </>
            )}
            {by === 'cam' && (
              <>
                <NumberCell name="Least time between photos" value={s.minShutter} onChange={(minShutter) => { change({ minShutter }) }} min={0} max={99} decimals={2} step={0.1} unit="s" hint="One sooner than this after another is left out, as it is the same one reported twice" />
                <NumberCell name="Shutter lag" value={s.shutterLag} onChange={(shutterLag) => { change({ shutterLag }) }} min={0} max={100_000} unit="ms" />
              </>
            )}
            <TickCell name="Use the second GPS" value={s.secondGps} onChange={(secondGps) => { change({ secondGps }) }} />
          </Card>
          <Card title="Altitude in the photos">
            {by === 'cam' && <TickCell name="Use the GPS’s altitude" value={s.camGpsAlt} onChange={(camGpsAlt) => { change({ camGpsAlt }) }} />}
            {by === 'trig' && <TickCell name="Use the GPS’s altitude" value={s.trigGpsAlt} onChange={(trigGpsAlt) => { change({ trigGpsAlt }) }} />}
            <TickCell name="Altitude above sea level" value={s.amsl} onChange={(amsl) => { change({ amsl }) }} />
            {!s.amsl && <NumberCell name="Altitude of home" value={s.home} onChange={(home) => { change({ home }) }} min={-1000} max={10_000} decimals={1} unit="m" hint="Added to the heights above home" />}
          </Card>
          <Card title="Footprints in the KML">
            <span className="about">How much of the ground a photo covers, as its camera sees it.</span>
            <NumberCell name="View along the flight" value={s.along} onChange={(along) => { change({ along }) }} min={1} max={179} unit="°" />
            <NumberCell name="View across it" value={s.across} onChange={(across) => { change({ across }) }} min={1} max={179} unit="°" />
            <NumberCell name="Turned by" value={s.turned} onChange={(turned) => { change({ turned }) }} min={-180} max={180} unit="°" hint="How the camera is turned against the vehicle’s nose" />
          </Card>
        </div>
        <div className="foot">
          <Button variant={matched ? 'default' : 'primary'} tip="Finds where each photo was taken, and puts them on the map and in files beside them" onClick={() => void matchPhotos()}>Match Photos</Button>
          {!inBrowser && <Button disabled={!matched} tip="Shows the photos matched in Google Earth" onClick={() => void openKml()}>Open KML</Button>}
          <Button variant={matched ? 'primary' : 'default'} disabled={!matched} tip="Copies the photos matched to a folder called geotagged, with where they were taken in each" onClick={() => void tagPhotos()}>Tag Photos</Button>
        </div>
      </div>
    </div>
  )
}
