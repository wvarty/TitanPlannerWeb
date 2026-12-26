/** The settings beside the map. TP Grid/SurveyCards.cs and GridUI.Layout.cs, SimpleGridUI.Layout.cs, Plugins/FaceMap/FaceMapUI.Layout.cs. */
import { readPhoto } from '@tgcs/core/geotag/exif.ts'
import type { FaceMapSettings } from '@tgcs/core/grid/face-map.ts'
import type { SimpleSettings } from '@tgcs/core/grid/settings.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import type { SurveySettings, SurveyTrigger } from '@tgcs/core/mission/survey-mission.ts'
import { cameraSpacing, longestSide, START_FROM, type Camera, type StartFrom } from '@tgcs/core/mission/survey.ts'
import { Button, Card, confirm, prompt, showError, showMessage } from '../../components/index.ts'
import { desktop, useUnits } from '../../stores/index.ts'
import type { VehicleClass } from '@tgcs/core/state/current-state.ts'
import type { Shown } from './SurveyMap.tsx'
import { Cell, NumberCell, PairCell, SelectCell, TickCell } from './cells.tsx'
import { allCameras, changeSurvey, isBuiltIn, keepCamera, lensOf, type OpenSurvey } from './state.ts'

const START: Record<StartFrom, string> = { Home: 'Home', BottomLeft: 'Bottom left', TopLeft: 'Top left', BottomRight: 'Bottom right', TopRight: 'Top right', Point: 'Corner by its number' }
function StartCell({ area, value, onChange }: { area: readonly LatLng[]; value: StartFrom; onChange(v: { startFrom: StartFrom; startPoint?: LatLng | undefined }): void }) {
  const pick = async (v: StartFrom) => {
    if (v !== 'Point') {
      onChange({ startFrom: v })
      return
    }
    const answer = await prompt({
      title: 'Start from', label: `The number of the corner to start from, 1 to ${area.length}`, value: '1', action: 'Start Here',
      check: (t) => (/^\d+$/.test(t.trim()) && Number(t) >= 1 && Number(t) <= area.length ? undefined : `1 to ${area.length}`),
    })
    if (answer !== null) onChange({ startFrom: 'Point', startPoint: area[Number(answer) - 1] })
  }
  return <SelectCell name="Start from" hint="The corner the first line is nearest to" value={value} options={START_FROM.map((s) => ({ value: s, label: START[s] }))} onChange={(v) => void pick(v)} />
}
function CameraCell({ value, onChange, hint }: { value: string; onChange(camera: Camera): void; hint: string }) {
  const names = allCameras().map((c) => c.name)
  const all = value && !names.includes(value) ? [value, ...names] : names
  return <SelectCell name="Camera" hint={hint} width={200} value={value} options={[{ value: '', label: 'None' }, ...all.map((n) => ({ value: n, label: n }))]} onChange={(n) => { onChange(lensOf(n)) }} />
}

const WAYS: { value: SurveyTrigger; label: string }[] = [
  { value: 'distance', label: 'By distance flown' }, { value: 'digicam', label: 'At each photo point' }, { value: 'repeat servo', label: 'Servo, in pulses' }, { value: 'set servo', label: 'Servo, held along each line' },
]
type Trigger = Pick<SurveySettings, 'trigger' | 'onlyLines' | 'repeatServo' | 'setServo'>
function TriggerCard({ s, set }: { s: Trigger; set(change: Partial<Trigger>): void }) {
  const about = s.trigger === 'distance' ? 'The autopilot fires the camera by itself as it flies.'
    : s.trigger === 'digicam' ? 'A waypoint at each photo point has the autopilot fire the camera.'
      : s.trigger === 'set servo' ? 'A servo output is held for as long as a line is flown.'
        : s.onlyLines ? 'A servo output pulses all along a line.' : 'A waypoint at each photo point has a servo output pulse once.'
  return (
    <Card title="Camera trigger">
      <span className="about">{about}</span>
      <SelectCell name="Photos are taken" value={s.trigger} options={WAYS} onChange={(trigger) => { set({ trigger }) }} width={200} />
      {(s.trigger === 'distance' || s.trigger === 'repeat servo') && <TickCell name="Only along the lines" value={s.onlyLines} onChange={(onlyLines) => { set({ onlyLines }) }} />}
      {s.trigger === 'repeat servo' && <>
        <NumberCell name="Servo output" min={5} max={32} value={s.repeatServo.servo} onChange={(servo) => { set({ repeatServo: { ...s.repeatServo, servo } }) }} />
        <NumberCell name="Pulse" unit="µs" min={0} max={5000} value={s.repeatServo.pwm} onChange={(pwm) => { set({ repeatServo: { ...s.repeatServo, pwm } }) }} />
        <NumberCell name="Cycle time" unit="s" min={1} max={5000} decimals={1} value={s.repeatServo.seconds} onChange={(seconds) => { set({ repeatServo: { ...s.repeatServo, seconds } }) }} />
      </>}
      {s.trigger === 'set servo' && <>
        <NumberCell name="Servo output" min={5} max={32} value={s.setServo.servo} onChange={(servo) => { set({ setServo: { ...s.setServo, servo } }) }} />
        <NumberCell name="Along a line" unit="µs" min={0} max={5000} value={s.setServo.low} onChange={(low) => { set({ setServo: { ...s.setServo, low } }) }} />
        <NumberCell name="Between lines" unit="µs" min={0} max={5000} value={s.setServo.high} onChange={(high) => { set({ setServo: { ...s.setServo, high } }) }} />
      </>}
    </Card>
  )
}
function LensCard({ lens, onLens, onCamera }: { lens: Camera; onLens(lens: Camera): void; onCamera(lens: Camera): void }) {
  const set = (change: Partial<Camera>) => { onLens({ ...lens, ...change }) }
  const sample = async () => {
    try {
      const picked = await desktop.call('file.openFiles', { title: 'Read from Photo', filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'tif', 'tiff'] }], multiple: false })
      const file = picked?.files[0]
      if (!file) return
      const info = readPhoto(file.data)
      if (info.focalLength === undefined && info.width === undefined) {
        void showMessage('Read from Photo', 'The photo doesn’t say what lens or size it was taken with.')
        return
      }
      set({ ...(info.focalLength && { focalLength: info.focalLength }), ...(info.width && { imageWidth: info.width }), ...(info.height && { imageHeight: info.height }) })
    } catch (e) {
      void showError('The photo was not read', e)
    }
  }
  const save = async () => {
    const name = (await prompt({ title: 'Save Camera', label: 'Its name in the list of cameras', value: lens.name, action: 'Save Camera', check: (t) => (t.trim() ? undefined : 'A camera needs a name') }))?.trim()
    if (!name) return
    if (isBuiltIn(name) && !(await confirm({ title: 'Save Camera', text: `${name} is one of the cameras that come with the list. Use these numbers for it?`, action: 'Save Camera' }))) return
    const camera = { ...lens, name }
    keepCamera(camera)
    onCamera(camera)
  }
  return (
    <Card title="Lens and sensor">
      <NumberCell name="Focal length" unit="mm" min={0.5} max={1000} step={0.1} decimals={2} value={lens.focalLength} onChange={(focalLength) => { set({ focalLength }) }} />
      <NumberCell name="Sensor width" unit="mm" min={0.1} max={1000} step={0.1} decimals={2} value={lens.sensorWidth} onChange={(sensorWidth) => { set({ sensorWidth }) }} />
      <NumberCell name="Sensor height" unit="mm" min={0.1} max={1000} step={0.1} decimals={2} value={lens.sensorHeight} onChange={(sensorHeight) => { set({ sensorHeight }) }} />
      <NumberCell name="Image width" unit="px" min={1} max={100_000} value={lens.imageWidth} onChange={(imageWidth) => { set({ imageWidth }) }} />
      <NumberCell name="Image height" unit="px" min={1} max={100_000} value={lens.imageHeight} onChange={(imageHeight) => { set({ imageHeight }) }} />
      <div className="fx g8">
        <span data-tip="Reads the focal length and the image's size from a photo the camera took"><Button size="small" onClick={() => void sample()}>Read from Photo</Button></span>
        <span data-tip="Keeps these under a name in the list of cameras"><Button size="small" onClick={() => void save()}>Save Camera</Button></span>
      </div>
    </Card>
  )
}
export interface CardsProps { open: OpenSurvey; shown: Shown; setShown(s: Shown): void; tab: string; vehicle: VehicleClass; connected: boolean }

/** With the spacing its camera sets. */
export function spaced(s: SurveySettings, lens: Camera): SurveySettings {
  if (!s.camera) return s
  const { photoDistance, lineDistance } = cameraSpacing(lens, s.altitude, s.overlap, s.sidelap, s.forward)
  return { ...s, photoDistance, lineDistance }
}
export function SurveyCards({ open, shown, setShown, tab, vehicle, connected }: CardsProps) {
  const units = useUnits()
  const { survey: s, area, lens } = open
  const set = (change: Partial<SurveySettings>) => {
    const next = { ...s, ...change }
    // the heading held goes round with the lines
    if (change.angle !== undefined && !open.ownHeading) next.heading = (((s.heading + change.angle - s.angle) % 360) + 360) % 360
    changeSurvey({ survey: next })
  }
  const straight = s.pattern !== 'spiral'
  const spiral = s.pattern === 'spiral'
  const camera = s.camera !== ''
  const copter = !connected || vehicle === 'Copter' || s.delay > 0 || s.holdHeading || s.spline
  const plane = !connected || vehicle === 'Plane' || s.minLaneSeparation > 0 || s.fromOvershoot
  const longest = Math.round(longestSide(area))
  if (tab === 'lines') return (
    <>
      <Card title="Lines">
        <SelectCell name="Pattern" hint="Lines from side to side over the area, a corridor along its outline as a path, or a spiral into it" value={s.pattern}
          options={[{ value: 'grid', label: 'Lines' }, { value: 'corridor', label: 'Corridor' }, { value: 'spiral', label: 'Spiral' }]} onChange={(pattern) => { set({ pattern }) }} />
        {s.pattern === 'corridor' && <NumberCell name="Corridor width" unit="m" min={1} max={5000} decimals={1} value={s.width} onChange={(width) => { set({ width }) }} />}
        {spiral && <>
          <NumberCell name="Laps" min={1} max={9999} value={s.laps} onChange={(laps) => { set({ laps }) }} />
          <NumberCell name="Clockwise laps" hint="-1 for all of them" min={-1} max={9999} value={s.clockwiseLaps} onChange={(clockwiseLaps) => { set({ clockwiseLaps }) }} />
          <TickCell name="Close the first lap" value={s.closeFirstLap} onChange={(closeFirstLap) => { set({ closeFirstLap }) }} />
        </>}
        <NumberCell name="Distance between lines" unit="m" min={0.3} max={9999} decimals={2} value={spaced(s, lens).lineDistance} disabled={camera} hint={camera ? 'The camera, the altitude and the side overlap set it' : undefined} onChange={(lineDistance) => { set({ lineDistance }) }} />
        <NumberCell name="Distance between photos" unit="m" min={0} max={5000} decimals={2} value={spaced(s, lens).photoDistance} disabled={camera} hint={camera ? 'The camera, the altitude and the front overlap set it' : '0 for no photos'} onChange={(photoDistance) => { set({ photoDistance }) }} />
        <StartCell area={area} value={s.startFrom} onChange={set} />
        {straight && <PairCell name="Overshoot" min={-999} max={9999} value={s.overshoot} onChange={(overshoot) => { set({ overshoot }) }} />}
        {straight && <PairCell name="Lead-in" min={-999} max={9999} value={s.leadIn} onChange={(leadIn) => { set({ leadIn }) }} />}
        <TickCell name="Cross grid" value={s.crossGrid} onChange={(crossGrid) => { set({ crossGrid }) }} />
      </Card>
      {copter && <Card title="Copter options">
        <NumberCell name="Wait at each waypoint" unit="s" min={0} max={9999} step={0.1} decimals={1} value={s.delay} onChange={(delay) => { set({ delay }) }} />
        <TickCell name="Hold one heading" value={s.holdHeading} onChange={(holdHeading) => { set({ holdHeading }) }} />
        {s.holdHeading && <>
          <Cell name="Turn it round" hint="Has it point the other way along the lines"><Button size="small" disabled={open.ownHeading} onClick={() => { set({ heading: (s.heading + 180) % 360 }) }}>Turn 180°</Button></Cell>
          <NumberCell name="Heading" unit="°" min={0} max={360} value={s.heading} disabled={!open.ownHeading} onChange={(heading) => { set({ heading: heading % 360 }) }} />
          <TickCell name="Set the heading yourself" value={open.ownHeading} onChange={(ownHeading) => { changeSurvey({ ownHeading, ...(!ownHeading && { survey: { ...s, heading: s.angle % 360 } }) }) }} />
        </>}
        <TickCell name="Curve into each line" value={s.spline} onChange={(spline) => { set({ spline }) }} />
      </Card>}
      {plane && straight && <Card title="Plane options">
        <NumberCell name="Lines to skip in a turn" min={0} max={9999} value={s.minLaneSeparation} onChange={(minLaneSeparation) => { set({ minLaneSeparation }) }} />
        <TickCell name="Shorter turns" value={s.fromOvershoot} onChange={(fromOvershoot) => { set({ fromOvershoot }) }} />
      </Card>}
    </>
  )
  if (tab === 'camera') return (
    <>
      <TriggerCard s={s} set={set} />
      <LensCard lens={lens} onLens={(l) => { changeSurvey({ lens: l }) }} onCamera={(l) => { changeSurvey({ lens: l, survey: { ...s, camera: l.name } }) }} />
    </>
  )
  return (
    <>
      <Card title="Photos">
        <CameraCell value={s.camera} onChange={(l) => { changeSurvey({ lens: l, survey: { ...s, camera: l.name } }) }} hint="What the lines' distance, the photos' and the numbers under the map are worked out for. With none the lines are as far apart as is set on the Lines tab." />
        <NumberCell name="Front overlap" hint="How much of a photo the next one along the line has too" unit="%" min={0} max={99.9} decimals={1} disabled={!camera} value={s.overlap} onChange={(overlap) => { set({ overlap }) }} />
        <NumberCell name="Side overlap" hint="How much of a photo the one beside it on the next line has too" unit="%" min={0} max={99.9} decimals={1} disabled={!camera} value={s.sidelap} onChange={(sidelap) => { set({ sidelap }) }} />
        <TickCell name="Camera top faces forward" hint="The photos' shorter side along the lines. Unticked, the camera is mounted sideways." value={s.forward} onChange={(forward) => { set({ forward }) }} />
      </Card>
      <Card title="Flight">
        <NumberCell name="Altitude" unit={units.alt} min={1} max={99_999} step={10} value={s.altitude} onChange={(altitude) => { set({ altitude }) }} />
        <NumberCell name="Line direction" hint="Which way the lines go. They start out along the area's longest side." unit="°" min={0} max={360} disabled={s.pattern !== 'grid' && !s.crossGrid} value={s.angle} onChange={(angle) => { set({ angle }) }} />
        {s.pattern === 'grid' && s.angle !== longest && <div><Button size="small" variant="ghost" onClick={() => { set({ angle: longest }) }}>Along the longest side</Button></div>}
        <NumberCell name="Flying speed" hint="What the times and the shutter under the map are worked out for" unit={units.speed} min={0.1} max={360} decimals={1} value={s.speed} onChange={(speed) => { set({ speed }) }} />
        <TickCell name="Set this speed in the mission" value={s.setSpeed} onChange={(setSpeed) => { set({ setSpeed }) }} />
      </Card>
      <Card title="Mission">
        <TickCell name="Add takeoff and landing" value={s.takeoffAndLand} onChange={(takeoffAndLand) => { set({ takeoffAndLand }) }} />
        {s.takeoffAndLand && <TickCell name="Land with RTL" value={s.returnToLaunch} onChange={(returnToLaunch) => { set({ returnToLaunch }) }} />}
        <NumberCell name="Split into flights" min={1} max={300} value={s.flights} onChange={(flights) => { set({ flights }) }} />
      </Card>
      <Card title="On the map">
        <div className="ticks">
          <TickCell name="Boundary" value={shown.boundary} onChange={(boundary) => { setShown({ ...shown, boundary }) }} />
          <TickCell name="Lines" value={shown.lines} onChange={(lines) => { setShown({ ...shown, lines }) }} />
          <TickCell name="Waypoints" value={shown.waypoints} onChange={(waypoints) => { setShown({ ...shown, waypoints }) }} />
          <TickCell name="Photo points" value={s.showPhotos} onChange={(showPhotos) => { set({ showPhotos }) }} />
          <TickCell name="Footprints" {...(!camera && { hint: 'They need a camera' })} disabled={!camera} value={s.showFootprints && camera} onChange={(showFootprints) => { set({ showFootprints }) }} />
        </div>
      </Card>
    </>
  )
}

export function SimpleCards({ open, shown, setShown }: CardsProps) {
  const units = useUnits()
  const { simple: s, area } = open
  const set = (change: Partial<SimpleSettings>) => { changeSurvey({ simple: { ...s, ...change } }) }
  return (
    <>
      <Card title="Lines">
        <NumberCell name="Altitude" unit={units.alt} min={5} max={9999} step={10} value={s.altitude} onChange={(altitude) => { set({ altitude }) }} />
        <NumberCell name="Line direction" hint="Which way the lines go. They start out along the area's longest side." unit="°" min={0} max={360} value={s.angle} onChange={(angle) => { set({ angle }) }} />
        <NumberCell name="Distance between them" unit="m" min={0.1} max={99_999} decimals={2} value={s.lineDistance} onChange={(lineDistance) => { set({ lineDistance }) }} />
        <StartCell area={area} value={s.startFrom} onChange={set} />
        <PairCell name="Overshoot" min={0} max={9999} value={s.overshoot} onChange={(overshoot) => { set({ overshoot }) }} />
        <NumberCell name="Flying speed" unit={units.speed} min={0.1} max={360} decimals={1} value={s.speed} onChange={(speed) => { set({ speed }) }} />
        <TickCell name="Waypoints along the lines" value={s.photos} onChange={(photos) => { set({ photos }) }} />
        {s.photos && <NumberCell name="Distance between waypoints" unit="m" min={0.1} max={5000} decimals={2} value={s.photoDistance} onChange={(photoDistance) => { set({ photoDistance }) }} />}
      </Card>
      <Card title="On the map">
        <div className="ticks">
          <TickCell name="Lines" value={shown.lines} onChange={(lines) => { setShown({ ...shown, lines }) }} />
          <TickCell name="Waypoints" value={shown.waypoints} onChange={(waypoints) => { setShown({ ...shown, waypoints }) }} />
          <TickCell name="Boundary" value={shown.boundary} onChange={(boundary) => { setShown({ ...shown, boundary }) }} />
        </div>
      </Card>
    </>
  )
}

export function FaceCards({ open, shown, setShown, tab }: CardsProps) {
  const units = useUnits()
  const { face: s, faceLens: lens } = open
  const set = (change: Partial<FaceMapSettings>) => { changeSurvey({ face: { ...s, ...change } }) }
  if (tab === 'passes') return (
    <Card title="Passes">
      <NumberCell name="First pass above the toe" unit="m" min={1} max={9999} decimals={1} value={s.firstPass} onChange={(firstPass) => { set({ firstPass }) }} />
      <NumberCell name="Extra passes along the toe" hint="As low as the first, each with the camera further down to the toe" min={0} max={100} value={s.toePasses} onChange={(toePasses) => { set({ toePasses }) }} />
      <TickCell name="Extra photos at the corners" value={s.extraPhotos} onChange={(extraPhotos) => { set({ extraPhotos }) }} />
      {s.extraPhotos && <NumberCell name="Wait for each" unit="s" min={0} max={60} decimals={1} value={s.photoWait} onChange={(photoWait) => { set({ photoWait }) }} />}
    </Card>
  )
  if (tab === 'camera') return (
    <>
      <TriggerCard s={s} set={set} />
      <LensCard lens={lens} onLens={(l) => { changeSurvey({ faceLens: l }) }} onCamera={(l) => { changeSurvey({ faceLens: l, face: { ...s, camera: l.name } }) }} />
    </>
  )
  return (
    <>
      <Card title="Face">
        <NumberCell name="Bench height" unit={units.dist} min={1} max={99_999} decimals={2} value={s.benchHeight} onChange={(benchHeight) => { set({ benchHeight }) }} />
        <NumberCell name="Face angle" hint="How steep it is: 90 is upright" unit="°" min={1} max={90} value={s.angle} onChange={(angle) => { set({ angle }) }} />
        <NumberCell name="Benches" min={1} max={200} value={s.benches} onChange={(benches) => { set({ benches }) }} />
        <NumberCell name="Berm depth" hint="How far back the next bench stands" unit="m" min={0} max={9999} decimals={1} value={s.bermDepth} onChange={(bermDepth) => { set({ bermDepth }) }} />
        <NumberCell name="Toe height" hint="How high the foot of the lowest bench is" unit="m" min={-9999} max={9999} decimals={1} value={s.toeHeight} onChange={(toeHeight) => { set({ toeHeight }) }} />
        <TickCell name="Face on the line's other side" hint="Flies along the other side of the line drawn, facing back to it" value={s.otherSide} onChange={(otherSide) => { set({ otherSide }) }} />
      </Card>
      <Card title="Photos">
        <CameraCell value={s.camera} onChange={(l) => { changeSurvey({ faceLens: l, face: { ...s, camera: l.name } }) }} hint="What the passes' distance and the photos' are worked out for. With none they are for the lens on the Camera tab." />
        <NumberCell name="Distance from the face" unit={units.dist} min={1} max={9999} decimals={1} value={s.distance} onChange={(distance) => { set({ distance }) }} />
        <NumberCell name="Overlap up and down" unit="%" min={0} max={99} value={s.overlap} onChange={(overlap) => { set({ overlap }) }} />
        <NumberCell name="Overlap along the line" unit="%" min={0} max={99} value={s.sidelap} onChange={(sidelap) => { set({ sidelap }) }} />
        <TickCell name="Set the camera pitch yourself" value={s.ownPitch} onChange={(ownPitch) => { set({ ownPitch }) }} />
        {s.ownPitch && <NumberCell name="Camera pitch" hint="How far down it looks" unit="°" min={0} max={89} value={s.pitch} onChange={(pitch) => { set({ pitch }) }} />}
      </Card>
      <Card title="Mission">
        <NumberCell name="Flying speed" unit={units.speed} min={0.1} max={360} decimals={1} value={s.speed} onChange={(speed) => { set({ speed }) }} />
        <TickCell name="Set this speed in the mission" value={s.setSpeed} onChange={(setSpeed) => { set({ setSpeed }) }} />
        <TickCell name="Add takeoff and landing" value={s.takeoffAndLand} onChange={(takeoffAndLand) => { set({ takeoffAndLand }) }} />
        {s.takeoffAndLand && <TickCell name="Land with RTL" value={s.returnToLaunch} onChange={(returnToLaunch) => { set({ returnToLaunch }) }} />}
        <TickCell name="Fly the passes back home" value={s.pathHome} onChange={(pathHome) => { set({ pathHome }) }} />
        <NumberCell name="Split into flights" min={1} max={300} value={s.flights} onChange={(flights) => { set({ flights }) }} />
      </Card>
      <Card title="On the map">
        <div className="ticks">
          <TickCell name="Toe line" value={shown.boundary} onChange={(boundary) => { setShown({ ...shown, boundary }) }} />
          <TickCell name="Flight path" value={shown.lines} onChange={(lines) => { setShown({ ...shown, lines }) }} />
          <TickCell name="Waypoints" value={shown.waypoints} onChange={(waypoints) => { setShown({ ...shown, waypoints }) }} />
        </div>
      </Card>
    </>
  )
}
