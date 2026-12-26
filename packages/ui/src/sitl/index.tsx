import './sitl.css'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Card, Checkbox, Combobox, confirm, cx, Field, NumberField, ProgressBar, prompt, Segmented, Select, showMessage, Tabs } from '../components/index.ts'
import { MapMarker, MapView, Scale, useMap, ZoomRail, type LngLat } from '../map/index.ts'
import { HomeMark } from '../map/MissionLayer.tsx'
import { useShortcut } from '../shell/shortcuts.ts'
import { services, useSetting, useUnits } from '../stores/index.ts'
import { quadPlanePicture, subPicture } from '../theme/vehicle-pictures.tsx'
import { cameraAtStart, CameraCard, CameraOptionsCard } from './CameraCard.tsx'
import { OptionCard } from './OptionCard.tsx'
import { RadioOptionsCard, radioAtStart } from './RadioCard.tsx'
import { addPlace, allPlaces, checkHeading, checkName, firstPlace, parsePlaces } from './locations.ts'
import { flyDemo } from './DemoFlight.tsx'
import { releases, STABLE, startSwarm, startVehicle, stopSitl, useSitl, type SitlVehicle } from './run.ts'
import { Terminal } from './Terminal.tsx'

/**
 * `model`: what the tile starts while the Model box is empty; '' is the vehicle's own. `swarm`: several can be started at once:
 * TP's are all but the helicopter (SITL.Layout.cs Swarms), and the two that TP hasn't are started one at a time as they were.
 */
interface Tile { name: string; about: string; vehicle: SitlVehicle; model: string; swarm?: true; picture: ReactNode }
const arms = [[46.1, 17.9], [46.1, 46.1], [17.9, 46.1], [17.9, 17.9]] as const
const plane = <path d="M32 8c2 0 3 3 3 6v8l20 11v5l-20-6v10l6 5v4l-9-3-9 3v-4l6-5V32L9 38v-5l20-11v-8c0-3 1-6 3-6z" />
const tiles: readonly Tile[] = [
  { name: 'Multirotor', about: 'Quad, hexa, octa', vehicle: 'copter', model: '', swarm: true, picture: <>{arms.map(([x, y]) => <g key={`${x}${y}`} fill="none" stroke="currentColor" strokeWidth="3"><line className="dim" x1="32" y1="32" x2={x} y2={y} /><circle cx={x} cy={y} r="8" /></g>)}<rect x="27" y="27" width="10" height="10" rx="2" /></> },
  { name: 'Plane', about: 'Fixed wing', vehicle: 'plane', model: '', swarm: true, picture: plane },
  { name: 'Rover', about: 'Car', vehicle: 'rover', model: '', swarm: true, picture: <><rect x="18" y="14" width="28" height="36" rx="6" />{[[10, 16], [48, 16], [10, 36], [48, 36]].map(([x, y]) => <rect key={`${x}${y}`} className="dim" fill="currentColor" x={x} y={y} width="6" height="12" rx="2" />)}</> },
  { name: 'Helicopter', about: 'Traditional', vehicle: 'copter', model: 'heli', picture: <><rect x="4" y="18" width="52" height="3" rx="1.5" className="dim" fill="currentColor" /><rect x="28" y="20" width="3" height="8" /><ellipse cx="29" cy="35" rx="15" ry="9" /><path d="M42 32l17-1v4l-17 3z" /><rect x="57" y="25" width="3" height="14" rx="1.5" /></> },
  { name: 'QuadPlane', about: 'Vertical take-off', vehicle: 'plane', model: 'quadplane', picture: quadPlanePicture },
  { name: 'Sub', about: 'Underwater', vehicle: 'sub', model: '', picture: subPicture },
]

/** The map goes to a place when one is chosen, not when home is put somewhere on it. */
function Show({ at }: { at: LngLat }) {
  const map = useMap()
  useEffect(() => void map.jumpTo({ center: [at.lng, at.lat], zoom: 16 }), [map, at])
  return null
}
const Line = ({ name, children }: { name: string; children: ReactNode }) => <div className="kv"><span className="k">{name}</span>{children}</div>

/** TP GCSViews/SITL.cs, its SIMULATION screen. */
export default function Sitl() {
  const [saved, setSaved] = useSetting('sitl_saved_locations', '')
  const [last, setLast] = useSetting('sitl_last_location', firstPlace.Name)
  const own = parsePlaces(saved), places = allPlaces(own)
  const chosen = places.find((p) => p.Name === last) ?? firstPlace
  const [home, setHome] = useState({ lat: chosen.Lat, lng: chosen.Lng })
  const [shown, setShown] = useState<LngLat>(home)
  const [heading, setHeading] = useState(chosen.Heading)
  const [version, setVersion] = useSetting('sitl_download_version', STABLE)
  const [model, setModel] = useState('')
  const [speedup, setSpeedup] = useState(1)
  const [wipe, setWipe] = useState(false)
  const [extra, setExtra] = useState('')
  const [logging, setLogging] = useSetting('SITL_Logging', true)
  const [speed, setSpeed] = useSetting('SITL_WindSpeed', 0), [direction, setDirection] = useSetting('SITL_WindDirection', 0), [turbulence, setTurbulence] = useSetting('SITL_WindTurbulence', 0)
  // TP's tiles are the first four, in its order: SITL_Vehicle is the place among them
  const [vehicle, setVehicle] = useSetting('SITL_Vehicle', 0)
  const which = tiles[vehicle] ? vehicle : 0, tile = tiles[which]!
  // TP's swarm is a count over 1, which starts at 1 each time (SITL.Layout.cs SwarmCard). By the maintainer a tick has it on, off
  // until it is ticked and kept as the camera's and the radio's are, and it is of two at least
  const [several, setSeveral] = useSetting('SITL_Swarm', false)
  const [count, setCount] = useState(10), [spacing, setSpacing] = useSetting('SITL_SwarmSpacing', 10)
  const [oneLink, setOneLink] = useSetting('SITL_SwarmOneLink', true)
  // whether Start starts a swarm, and all of it on one link, which a rover's can't be: TP Swarm, OneLink
  const swarm = tile.swarm === true && several, one = oneLink && tile.vehicle !== 'rover'
  const [picked, setPicked] = useState({ run: 0, vehicle: 0 })
  const [models, setModels] = useState<string[]>([])
  const { status, printed, starting } = useSitl()
  const feet = useUnits().dist.name === 'ft'
  useEffect(() => void services.call('sitl.options', {}).then((o) => setModels(o.models.filter(Boolean)), () => undefined), [])

  const release = (releases[version] ?? releases[STABLE])[0]
  const at = { ...home, heading }, wind = { speed, direction, turbulence }
  const goTo = (p: { lat: number; lng: number }) => {
    setHome(p)
    setShown({ lat: p.lat, lng: p.lng })
  }
  const choose = (name: string, list = places) => {
    const p = list.find((x) => x.Name === name) ?? firstPlace
    setLast(p.Name)
    setHeading(p.Heading)
    goTo({ lat: p.Lat, lng: p.Lng })
  }
  const startSwarmOf = (of: SitlVehicle, link: boolean) => void startSwarm(`Swarm of ${count}`, { vehicle: of, count, spacing, oneLink: link, home: at, release, wind, logging, camera: cameraAtStart(true) })
  useShortcut('Ctrl+S', 'Start a swarm of simulated vehicles, each following the one before', () => startSwarmOf('copter', true))
  useShortcut('Ctrl+D', 'Start a swarm of separate simulated copters', () => startSwarmOf('copter', false))

  const find = async () => {
    const query = (await prompt({ title: 'Find Location', label: 'Enter a location to search for:', action: 'Find' }))?.trim()
    if (!query) return
    try {
      const found = await services.call('geocode.search', { query })
      if (found) goTo(found)
      else await showMessage('Location Not Found', `Could not find location: '${query}'`)
    } catch (e) {
      await showMessage('Location Not Found', `Could not find location: '${query}'\nReason: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const add = async () => {
    const name = (await prompt({ title: 'Save Location', label: 'Enter a name for this location:', action: 'Save', check: checkName }))?.trim()
    if (!name) return
    const text = await prompt({ title: 'Heading', label: 'Enter the heading (0-360):', value: String(heading), action: 'Save', check: checkHeading })
    if (text === null) return
    const list = addPlace(parsePlaces(saved), { Name: name, Lat: home.lat, Lng: home.lng, Heading: Number(text) })
    setSaved(JSON.stringify(list))
    setLast(name)
    setHeading(Number(text))
  }
  const remove = async () => {
    if (!(await confirm({ title: 'Remove Location', text: `Remove location '${chosen.Name}'?`, action: 'Remove', danger: true }))) return
    setSaved(JSON.stringify(parsePlaces(saved).filter((p) => p.Name !== chosen.Name)))
    choose(firstPlace.Name)
  }
  // from a start to Stop what they print is in the map's place, and the rest is off: TP SITL.Layout.cs ShowRunning. The first
  // vehicle's until another is picked
  const text = printed.find((p) => picked.run === status.run && p.vehicle === picked.vehicle) ?? printed[0]
  const nameOf = (n: number) => (n === 0 ? 'Simulator output' : `Vehicle ${n}`)
  const pick = (vehicle: number) => setPicked({ run: status.run, vehicle })
  // the camera is that vehicle's too
  const seen = status.instances?.find((i) => text && (text.vehicle === 0 || i.sysid === text.vehicle))
  // from Start until Stop, whether or not what was started still runs; and whether that is a swarm, whose vehicles have numbers
  // (TP RunningSwarm)
  const active = starting !== undefined || status.running || text !== undefined
  const ofSwarm = starting ? starting.swarm : printed.some((p) => p.vehicle > 0)
  // Start runs the vehicle picked, as a swarm where the Swarm card is on; Stop stops whatever runs, and a start that is under way.
  // TP SITL.Layout.cs StartOrStop
  const go = () => {
    if (active) void stopSitl()
    else if (swarm) startSwarmOf(tile.vehicle, one)
    else void startVehicle(tile.name, { vehicle: tile.vehicle, model: model.trim() || tile.model, home: at, speedup, wipe, extra, release, wind, logging, camera: cameraAtStart(), radio: radioAtStart() })
  }

  return (
    <div className="body sitl">
      {text && (
        <div className="pn sitl-printed">
          {printed.length > 1 && <Tabs label="Simulators" tabs={printed.map((p) => ({ id: String(p.vehicle), label: nameOf(p.vehicle) }))} value={String(text.vehicle)} onChange={(id) => pick(Number(id))} />}
          <Terminal key={`${status.run} ${text.vehicle}`} printed={text} label={nameOf(text.vehicle)} />
        </div>
      )}
      <div className="pn rel" style={{ display: text && 'none' }}>
        <MapView provider={useSetting('MapType', '')[0]} remember="sitl_map" label="Home location" onClick={({ lat, lng }) => setHome({ lat, lng })}>
          <Show at={shown} />
          <MapMarker at={home} draggable onDrop={({ lat, lng }) => setHome({ lat, lng })}><HomeMark tip="Home. Click on the map, or drag this, to put it somewhere else" /></MapMarker>
          <div className="over">
            <ZoomRail />
            <div className="sitl-where col g6"><Scale feet={feet} /><span className="pill n" style={{ height: 30, padding: '0 12px' }}>{home.lat.toFixed(5)} {home.lng.toFixed(5)}</span></div>
          </div>
        </MapView>
      </div>
      <div className="pn side">
        {/* the camera of what runs, over the options, which are blurred from Start until Stop */}
        {!starting && seen && (
          <div className="sitl-now">
            <CameraCard key={`${status.run} ${seen.instance}`} instance={seen.instance} camera={seen.camera} alone={printed.length === 1}>
              {printed.length > 1 && <Line name="Vehicle"><Select label="Vehicle" onCard width={168} value={text!.vehicle} onChange={pick} options={printed.map((p) => ({ value: p.vehicle, label: nameOf(p.vehicle) }))} /></Line>}
            </CameraCard>
          </div>
        )}
        <div className={cx('cards', active && 'off')}><fieldset disabled={active}>
          {/* one at a time, kept for the next time: TP SITL.Layout.cs Pick */}
          <div className="sitl-tiles" role="radiogroup" aria-label="Vehicle">
            {tiles.map((t, i) => (
              <button key={t.name} type="button" role="radio" aria-checked={i === which} aria-label={t.name} className={cx('card sitl-tile', i === which && 'on')} onClick={() => setVehicle(i)}>
                <svg aria-hidden width="56" height="56" viewBox="0 0 64 64" fill="currentColor">{t.picture}</svg>
                <span className="col grow"><span className="s15" style={{ fontWeight: 700 }}>{t.name}</span><span className="s12 t2">{t.about}</span></span>
              </button>
            ))}
          </div>
          <Card title="Home Location">
            <Line name="Location"><Select label="Location" onCard width={204} value={chosen.Name} onChange={(n) => choose(n)} options={places.map((p) => ({ value: p.Name, label: p.Name, ...(p !== firstPlace && { group: own.includes(p) ? 'Saved' : 'ArduPilot' }) }))} /></Line>
            <Line name="Heading"><NumberField aria-label="Heading" onCard width={96} unit="°" min={0} max={360} value={heading} onChange={setHeading} /></Line>
            <div className="fx g4">
              <Button size="small" className="grow" tip="Goes to a place or an address" onClick={() => void find()}>Find</Button>
              <Button size="small" className="grow" tip="Keeps where home is now under a name you give" onClick={() => void add()}>Add</Button>
              <Button size="small" className="grow" disabled={!own.includes(chosen)} onClick={() => void remove()}>Remove</Button>
            </div>
          </Card>
          <Card title="Options">
            <Line name="Version"><Select label="Version" onCard width={168} value={releases[version] ? version : STABLE} onChange={setVersion} options={releases.map(([, label], value) => ({ value, label }))} /></Line>
            <Line name="Model"><Combobox label="Model" onCard width={168} value={model} onChange={setModel} options={[{ value: '', label: 'Default' }, ...models.map((m) => ({ value: m, label: m }))]} allow={(t) => /^[\w+.:-]*$/.test(t)} /></Line>
            <Line name="Speed"><NumberField aria-label="Simulation speed" onCard width={96} unit="x" min={1} max={100} value={speedup} onChange={setSpeedup} /></Line>
            <Line name="Wipe"><Checkbox label="Wipe" tip="Start with default parameters" checked={wipe} onChange={setWipe} /></Line>
            <Line name="Logging"><Checkbox label="Logging" tip="The vehicle writes DataFlash logs" checked={logging} onChange={setLogging} /></Line>
            <Line name="Wind speed"><NumberField aria-label="Wind speed" onCard width={96} unit="m/s" min={0} max={40} decimals={0} value={speed} onChange={setSpeed} /></Line>
            <Line name="Wind direction"><NumberField aria-label="Wind direction" data-tip="The direction it blows from" onCard width={96} unit="°" min={0} max={359} decimals={0} value={direction} onChange={setDirection} /></Line>
            <Line name="Turbulence"><NumberField aria-label="Turbulence" onCard width={96} unit="m/s" min={0} max={20} decimals={0} value={turbulence} onChange={setTurbulence} /></Line>
            <Line name="Extra command line"><Field aria-label="Extra command line" onCard width={200} value={extra} onChange={setExtra} placeholder="--defaults my.parm" /></Line>
          </Card>
          <CameraOptionsCard />
          <RadioOptionsCard />
          {/* how many, how far apart and how they are linked, for Start to start the vehicle picked as a swarm: TP SITL.Layout.cs SwarmCard */}
          <OptionCard title="Swarm" label="Swarm on" on={swarm} onChange={setSeveral} disabled={!tile.swarm}>
            <Line name="Count"><NumberField aria-label="Count" onCard width={96} min={2} max={100} decimals={0} value={count} onChange={setCount} /></Line>
            <Line name="Spacing"><NumberField aria-label="Spacing" data-tip="Between vehicles, along the heading" onCard width={96} unit="m" min={1} max={1000} decimals={0} value={spacing} onChange={setSpacing} /></Line>
            <Line name="Links">
              <Segmented look="accent" label="Links" value={one ? 'one' : 'each'} onChange={(v) => setOneLink(v === 'one')}
                options={[{ value: 'one', label: 'One link', disabled: tile.vehicle === 'rover' }, { value: 'each', label: 'Separate' }]} />
            </Line>
          </OptionCard>
        </fieldset></div>
        {/* TP SITL.Layout.cs _go: the one way to start and to stop. Under the options, by the maintainer, where TP has it over them; how a start goes is over it */}
        <div className="sitl-start">
          {starting && (
            <Card role="status" aria-label="Starting the simulator">
              <div className="fx g12"><span style={{ fontWeight: 700 }}>{starting.what}</span><span className="t2 s12 el grow">{starting.text}</span></div>
              <ProgressBar value={starting.percent} label="Starting the simulator" />
            </Card>
          )}
          {!active && <Button tip="A simulated plane with a mission loaded, ready to arm" onClick={() => void flyDemo()}>Demo Flight</Button>}
          <Button size="large" variant={active ? 'danger' : 'go'} className="sitl-go" onClick={go}>{active ? (ofSwarm ? 'Stop Swarm' : 'Stop') : swarm ? 'Start Swarm' : 'Start'}</Button>
        </div>
      </div>
    </div>
  )
}
