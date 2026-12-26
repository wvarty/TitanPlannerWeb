import { useState } from 'react'
import type { MapLayer } from '@tgcs/core/api/services.ts'
import { Button, Dialog, Field, Labeled, Select } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { refreshProviders } from '../../map/MapView.tsx'
import { reloadMap } from '../../map/area.ts'
import { readSetting, services, writeSetting } from '../../stores/index.ts'
import { chooseImagery } from './files.tsx'

/** The maps that are the user's own, with what they ask for. */
const own: Record<string, (() => Promise<boolean>) | undefined> = {
  Custom: () => text({
    title: 'Custom Map', label: 'Tile address', key: 'map_custom_url', placeholder: 'https://tiles.example.com/{z}/{x}/{y}.png',
    note: '{z}, {x} and {y} stand for the zoom, column and row; {-y} counts rows from the south, and {q} is a quadkey. Left empty, the map shows the tiles that Import Map Tiles copied.',
    check: (t) => (!t || (/^https?:\/\//i.test(t) && /\{q\}|\{z\}/.test(t)) ? undefined : 'An address starts with http:// or https:// and has {z}, {x} and {y} in it'), empty: true,
  }),
  'MapBox User': () => text({
    title: 'MapBox Style', label: 'Enter MapBox Share URL', key: 'MapBoxURL', placeholder: 'https://api.mapbox.com/styles/v1/…?access_token=…',
    note: 'In Mapbox Studio, choose Share on the style and copy its address, which holds the key.',
    check: (t) => (/\/styles\/[^/]+\/[^/]+\/[^/.]+.*access_token=[^#&=]+/.test(t) ? undefined : 'Not a style’s share address with its access token'),
  }),
  'MapBox Satellite': () => text({
    title: 'MapBox Satellite', label: 'Access token', key: 'MapBoxAPIKey', placeholder: 'pk.…', note: 'A key of your own Mapbox account. Mapbox’s terms for it apply.',
    check: (t) => (/^\S+$/.test(t) ? undefined : 'Enter the token'),
  }),
  'WMS Custom': () => server('WMS'),
  'WMTS Custom': () => server('WMTS'),
  'GDAL Custom': () => chooseImagery(),
}
export const needsSetup = (id: string): boolean => own[id] !== undefined

/** Asks for what a map needs. False when it was cancelled. */
export async function setUpMap(id: string): Promise<boolean> {
  const done = (await own[id]?.()) ?? true
  if (done) {
    // an empty address for Custom is a choice too: it shows the tiles that were imported
    const ready = id !== 'Custom' || readSetting('map_custom_url', '') !== ''
    await refreshProviders((list) => list.find((p) => p.id === id)?.configured === ready)
    reloadMap()
  }
  return done
}

interface TextOptions { title: string; label: string; key: string; placeholder: string; note: string; check(text: string): string | undefined; empty?: boolean }
async function text(o: TextOptions): Promise<boolean> {
  const answer = await ask<string | null>((done) => <TextDialog o={o} done={done} />)
  if (answer === null) return false
  writeSetting(o.key, answer || null)
  return true
}
function TextDialog({ o: { title, label, key, placeholder, note, check, empty }, done }: { o: TextOptions; done(text: string | null): void }) {
  const [value, setValue] = useState(readSetting(key, ''))
  const [tried, setTried] = useState(false)
  const trimmed = value.trim()
  const wrong = !trimmed && empty ? undefined : check(trimmed)
  const save = () => {
    if (wrong) setTried(true)
    else done(trimmed)
  }
  return (
    <Dialog title={title} width={520} onClose={() => done(null)} footer={<><Button variant="primary" onClick={save}>Save</Button><Button onClick={() => done(null)}>Cancel</Button></>}>
      <Labeled label={label} error={tried ? wrong : undefined}>
        <Field value={value} onChange={setValue} placeholder={placeholder} aria-label={label} autoFocus spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
      </Labeled>
      <p className="s12 t2">{note}</p>
    </Dialog>
  )
}

const servers = {
  WMS: { title: 'WMS Server', url: 'WMSserver', layer: 'WMSLayer', ask: 'Enter the WMS server URL', method: 'tiles.wmsLayers' },
  WMTS: { title: 'WMTS Server', url: 'WMSTserver', layer: 'wmts_layer_id', ask: 'Enter the WMTS server URL', method: 'tiles.wmtsLayers' },
} as const
const server = (kind: keyof typeof servers): Promise<boolean> => ask((done) => <ServerDialog kind={kind} done={done} />)
/** TP asks for the address, then for the number of a layer in a list. */
function ServerDialog({ kind, done }: { kind: keyof typeof servers; done(ok: boolean): void }) {
  const s = servers[kind]
  const [url, setUrl] = useState(readSetting(s.url, ''))
  const [layers, setLayers] = useState<MapLayer[]>()
  const [layer, setLayer] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const look = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const found = await services.call(s.method, { url: url.trim() })
      if (!found.length) throw new Error('The server lists no layer that can be shown here')
      const before = readSetting<string>(s.layer, '')
      setLayers(found)
      setLayer(found.some((l) => l.id === before) ? before : found[0]!.id)
    } catch (e) {
      setLayers(undefined)
      setError(`Failed to make ${kind} Server request: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }
  const save = () => {
    writeSetting(s.url, url.trim())
    writeSetting(s.layer, layer)
    done(true)
  }
  return (
    <Dialog title={s.title} width={520} onClose={() => done(false)} footer={<>
      <Button variant="primary" disabled={!layers || !layer} onClick={save}>Use This Layer</Button><Button onClick={() => done(false)}>Cancel</Button>
    </>}>
      <Labeled label={s.ask} error={error}>
        <div className="fx g6">
          <Field value={url} onChange={(v) => {
            setUrl(v)
            setLayers(undefined)
          }} placeholder="https://" aria-label={s.ask} autoFocus spellCheck={false} width="100%" onKeyDown={(e) => { if (e.key === 'Enter' && url.trim() && !busy) void look() }} />
          <Button disabled={busy || !url.trim()} onClick={() => void look()}>{busy ? 'Asking…' : 'Get Layers'}</Button>
        </div>
      </Labeled>
      {layers && (
        <Labeled label={`Layer (${layers.length} found)`}>
          <Select label="Layer" value={layer} onChange={setLayer} width="100%" options={layers.map((l) => ({ value: l.id, label: l.title || l.id, ...(l.title && l.title !== l.id && { hint: l.id }) }))} />
        </Labeled>
      )}
    </Dialog>
  )
}
