import { Button, KeyValue, Select } from '../../components/index.ts'
import { ProviderPicker } from '../../map/ProviderPicker.tsx'
import { useProviders } from '../../map/MapView.tsx'
import { useSetting } from '../../stores/index.ts'
import { setUpMap } from './setup.tsx'
import { showError } from '../../components/index.ts'

const own = [['Custom', 'A tile server of your own, or imported tiles'], ['WMS Custom', 'A WMS server'], ['WMTS Custom', 'A WMTS server'], ['MapBox Satellite', 'Mapbox satellite, with your key'],
  ['MapBox User', 'A Mapbox style of your own'], ['GDAL Custom', 'GeoTIFF pictures from a folder']] as const

/** The map of FLY and PLAN, and the servers that are the user's own. TP keeps these in the map type box of the planner. */
export default function MapType() {
  const providers = useProviders()
  const [access, setAccess] = useSetting('mapCache', 'ServerAndCache')
  return (
    <div className="col g12">
      <KeyValue name="Map"><ProviderPicker width={260} note={false} /></KeyValue>
      <KeyValue name="Map Access"><Select label="Map Access" value={access} onChange={setAccess} width={260}
        options={[{ value: 'ServerAndCache', label: 'Server and Cache' }, { value: 'ServerOnly', label: 'Server Only' }, { value: 'CacheOnly', label: 'Cache Only' }]} /></KeyValue>
      <div className="col g6" role="group" aria-label="Your own maps">
        <span className="cap">Your own maps</span>
        {own.map(([id, text]) => (
          <div className="fx g8" key={id}>
            <span className="grow el"><span className="b">{id}</span> <span className="t2">{text}</span></span>
            {providers.find((p) => p.id === id)?.configured && <span className="s12 gn">set up</span>}
            <Button size="small" aria-label={`Set up ${id}`} onClick={() => void setUpMap(id).catch((e: unknown) => showError('Map', e))}>Set Up…</Button>
          </div>
        ))}
      </div>
    </div>
  )
}
