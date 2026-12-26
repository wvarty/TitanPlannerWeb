import './summary.css'
import { useEffect, useMemo } from 'react'
import { LngLatBounds } from 'maplibre-gl'
import type { FlightEnded } from '@tgcs/core/api/fly-extras.ts'
import { alertName } from '@tgcs/core/state/flight-info.ts'
import { Button, Checkbox, Dialog } from '../../components/index.ts'
import { circlePoints, collection, GeoLayer, lineFeature, MapView, polygonFeature, useMap } from '../../map/index.ts'
import { link, readSetting, selectVehicle, useLinks, useSetting, useUnits, useVehicles, vehicleName, writeSetting } from '../../stores/index.ts'
import { Icon } from '../../theme/Icon.tsx'
import { closeWindow, showNode } from '../../windows/WindowHost.tsx'
import { openFlyTab } from '../open-tab.ts'
import { downloadLast } from '../../logs/vehicle-logs.ts'
import { browseLog } from '../../logs/open.tsx'
import { clock, factsOf, modeColor, modeTotals, titleOf } from './facts.ts'
import { slot } from '../../theme/tokens.ts'

/** TP's Common.MessageShowAgain key */
const AGAIN = 'SHOWAGAIN_FlightSummary'
const two = (n: number) => String(n).padStart(2, '0')
const timeOf = (ms: number) => `${two(new Date(ms).getHours())}:${two(new Date(ms).getMinutes())}`

/** Shows each flight's summary in this window. The main window does this, once. TP Utilities/FlightTracking.cs. */
export function followFlights(): void {
  link.on('flightEnded', (e) => {
    if (e.worthShowing && readSetting(AGAIN, true)) showSummary(e)
  })
}
/** Not a modal window: the vehicle may be armed again at once. */
export function showSummary(e: FlightEnded): void {
  const id = `flight-summary ${e.vehicle} ${e.start}`
  const name = useVehicles.getState().vehicles[e.vehicle]
  const about = `${name ? `${vehicleName(name)} ${e.sysid}` : `Vehicle ${e.sysid}`}, ${e.version}`
  const width = Math.min(900, window.innerWidth - 32)
  const at = { x: Math.round((window.innerWidth - width) / 2), y: Math.max(16, Math.round((window.innerHeight - 560) / 2)) }
  showNode(id, () => <Summary e={e} about={about} width={width} at={at} onClose={() => closeWindow(id)} />)
}

function Summary({ e, about, width, at, onClose }: { e: FlightEnded; about: string; width: number; at: { x: number; y: number }; onClose(): void }) {
  const units = useUnits()
  const [again, setAgain] = useSetting(AGAIN, true)
  const saved = useLinks((s) => Object.values(s.links).some((l) => l.vehicles.includes(e.vehicle) && l.tlog !== undefined))
  const present = useVehicles((s) => s.vehicles[e.vehicle] !== undefined)
  const facts = factsOf(e, units), totals = modeTotals(e.modes)
  const alerts = e.alerts.map((a) => `${alertName(a.name)} at ${timeOf(a.time)}`)
  if (!alerts.length && e.summary['failsafe'] === true) alerts.push('failsafe')
  return (
    <Dialog
      title={titleOf(e)} subtitle={about} width={width} modal={false} at={at} onClose={onClose}
      footer={<>
        {saved && <Button variant="primary" tip="The Logs tab, where the telemetry log of this connection is" onClick={() => {
          writeSetting('FlightData_LogsPage', 1)
          openFlyTab('tabTLogs')
          onClose()
        }}>View Log</Button>}
        {present && <Button tip="Get the vehicle's log of this flight and open it in the log browser" onClick={() => {
          writeSetting('FlightData_LogsPage', 0)
          openFlyTab('tabTLogs')
          onClose()
          void selectVehicle(e.vehicle).then(downloadLast).then((path) => path && browseLog(path))
        }}>Download Dataflash log</Button>}
        <Button variant={saved ? 'default' : 'primary'} onClick={onClose}>OK</Button>
        <span className="grow" />
        <Checkbox checked={again} onChange={setAgain}>Show me again</Checkbox>
      </>}
    >
      <div className="flight-summary">
        {e.path.length > 1 && (
          <div className="flown">
            <MapView remember="FlightSummaryMap" label="Where it flew"><Flown path={e.path} /></MapView>
            <span className="pill s11 b when">{new Date(e.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}, {timeOf(e.start)}</span>
          </div>
        )}
        <div className="col g16 grow">
          <dl className="facts">{facts.map((f) => <div key={f.label + f.value}><dd className={f.low ? 'yl' : undefined}>{f.value}</dd><dt className="cap">{f.label}</dt></div>)}</dl>
          {totals.length > 0 && (
            <div className="col g6">
              <span className="cap">Modes</span>
              <div className="fx g2" aria-hidden="true">{e.modes.map((m, i) => <span key={i} className="mode" style={{ flexGrow: Math.max(m.seconds, 1), background: `var(${modeColor(m.mode)})` }} />)}</div>
              <div className="fx g12 s12 wrap">{totals.map((m) => <span key={m.mode} style={{ color: modeColor(m.mode) === '--t3' ? 'var(--t2)' : `var(${modeColor(m.mode)})` }}>{m.mode} {clock(m.seconds)}</span>)}</div>
            </div>
          )}
          {alerts.length > 0 && (
            <div className="fx g8 s12 alerts"><span className="yl"><Icon name="warn" size={16} /></span><span className="b nw">{alerts.length === 1 ? '1 alert' : `${alerts.length} alerts`}</span><span className="t2">{alerts.join(', ')}</span></div>
          )}
          {e.summary['mission_complete'] === true && <div className="fx g8 s12 gn"><Icon name="check" size={16} />Mission completed</div>}
        </div>
      </div>
    </Dialog>
  )
}
const layers = [
  { id: 'flown-case', type: 'line' as const, filter: ['==', ['geometry-type'], 'LineString'] as ['==', [string], string], layout: { 'line-join': 'round' as const, 'line-cap': 'round' as const }, paint: { 'line-color': slot('map.casing'), 'line-opacity': 0.45, 'line-width': 5 } },
  { id: 'flown', type: 'line' as const, filter: ['==', ['geometry-type'], 'LineString'] as ['==', [string], string], layout: { 'line-join': 'round' as const, 'line-cap': 'round' as const }, paint: { 'line-color': slot('map.track'), 'line-width': 2.5 } },
  { id: 'flown-start', type: 'fill' as const, filter: ['==', ['geometry-type'], 'Polygon'] as ['==', [string], string], paint: { 'fill-color': slot('map.home') } },
]
function Flown({ path }: { path: FlightEnded['path'] }) {
  const map = useMap()
  const data = useMemo(() => collection([lineFeature(path), polygonFeature(circlePoints(path[0]!, 4))]), [path])
  useEffect(() => {
    const all = path.reduce((b, p) => b.extend([p.lng, p.lat]), new LngLatBounds())
    map.fitBounds(all, { padding: 36, maxZoom: 18, animate: false })
  }, [map, path])
  return <GeoLayer id="flown" data={data} layers={layers as unknown as Parameters<typeof GeoLayer>[0]['layers']} />
}
