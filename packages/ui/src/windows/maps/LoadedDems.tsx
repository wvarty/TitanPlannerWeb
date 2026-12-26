import './maps.css'
import { useCallback, useEffect, useState } from 'react'
import type { ElevationModel, MapArea } from '@tgcs/core/api/services.ts'
import { Button, EmptyState, Row, showError } from '../../components/index.ts'
import { reloadMap, showAreaOnMap } from '../../map/area.ts'
import { desktop, services } from '../../stores/index.ts'
import { withProgress } from './progress.tsx'
import { plural } from './text.ts'

const places = (a: MapArea) => `${a.south.toFixed(4)}, ${a.west.toFixed(4)} to ${a.north.toFixed(4)}, ${a.east.toFixed(4)}`

/** The GeoTIFF files that give terrain heights. TP Controls/LoadedDems.cs */
export default function LoadedDems() {
  const [models, setModels] = useState<ElevationModel[]>()
  const [skipped, setSkipped] = useState<{ path: string; why: string }[]>([])
  const tell = (e: unknown) => void showError('Loaded DEMs', e)
  const load = useCallback(() => services.call('elevation.models', {}).then((r) => setModels(r.files.filter((f) => f.kind === 'elevation'))), [])
  useEffect(() => { load().catch(tell) }, [load])
  const scan = async () => {
    const r = await withProgress('Scanning terrain files', (w) => services.call('elevation.scan', {}, w))
    setSkipped(r.skipped)
    setModels(r.files.filter((f) => f.kind === 'elevation'))
    reloadMap()
  }
  return (
    <div className="col g12">
      {models?.length === 0 && <EmptyState icon="layers" title="None are loaded">Put GeoTIFF files in the folder, then scan again.</EmptyState>}
      {models !== undefined && models.length > 0 && (
        <div className="dem-list" role="list" aria-label="Loaded DEMs">
          {models.map((m) => (
            <Row key={m.path} role="listitem" height={44} className="g12">
              <span className="col grow" style={{ minWidth: 0 }} title={`${m.path}\n${places(m.area)}`}><span className="b el">{m.name}</span><span className="s12 t2 el">{m.projection}</span></span>
              <span className="n s14 nw">{m.width} x {m.height}</span>
              <span className="n s14 nw t2">{m.bits} bits</span>
              <Button size="small" aria-label={`Show ${m.name}`} onClick={() => showAreaOnMap(m.area)}>Show</Button>
            </Row>
          ))}
        </div>
      )}
      {skipped.length > 0 && <div className="s12 yl">{skipped.slice(0, 8).map((s) => <div key={s.path}>{s.path.split(/[\\/]/).pop()}: {s.why}</div>)}</div>}
      <div className="fx g6">
        <Button size="small" onClick={() => void desktop.call('shell.openDataFolder', { folder: 'srtm' }).catch(tell)}>Open Folder</Button>
        <Button size="small" onClick={() => void scan().catch(tell)}>Scan Again</Button>
        <span className="grow" />
        <span className="s12 t2">{models ? plural(models.length, 'model') : 'Reading…'}</span>
      </div>
    </div>
  )
}
