/** TP ConfigHWCompass2.cs, ConfigHWCompass.cs (before COMPASS_PRIOn_ID), CompassCalibration.cs, MagCalib.cs. */
import { useEffect, useRef, useState } from 'react'
import { MAV_CMD, MAV_PROTOCOL_CAPABILITY } from '@tgcs/core/mavlink/generated/enums.ts'
import { barText, hasFailed, isDone, isHeard, isOpen, isRunning, needsReboot, noteOf, rebootText, tell, type CompassCalState } from '@tgcs/core/setup/compass-cal.ts'
import { compassesOf, moved, orderName, orderWrites, placeName, placeNames, stateOf, useName, USED } from '@tgcs/core/setup/compass-list.ts'
import { DIRECTIONS, type LiveFit } from '@tgcs/core/setup/mag-fit.ts'
import { Button, Card, confirm, IconButton, NumberField, ProgressBar, prompt, Select, showError, showMessage } from '../../../components/index.ts'
import { ParamCheck, ParamSelect, useMeta, writeParam } from '../../../params/index.ts'
import { link, readParam, useParams, useSelectedKey, useSelectedVehicle } from '../../../stores/index.ts'
import { About, isPlaneFirmware, LinkTo, openUrl, ParamRow, reboot, refusal, Said, Setting, SetupPage, Table, Tr, useArmed, useFirmware, useNow, writeAll } from './parts.tsx'

function useCalibration(key: string): CompassCalState | undefined {
  const [state, setState] = useState<{ key: string; s: CompassCalState }>()
  useEffect(() => {
    const off = link.on('compassCal', (e) => e.key === key && setState({ key, s: e.state }))
    link.call('compass.state', { vehicle: key }).then((s) => setState({ key, s }), () => undefined)
    return off
  }, [key])
  return state?.key === key ? state.s : undefined
}
const versionAbove = (text: string, least: number[]) => { const v = /(\d+)\.(\d+)\.(\d+)/.exec(text)?.slice(1).map(Number) ?? [99]; for (let i = 0; i < 3; i++) if (v[i] !== least[i]) return (v[i] ?? 0) > least[i]!; return false }

export default function Compass() {
  const key = useSelectedKey() ?? '', params = useParams(), vehicle = useSelectedVehicle(), firmware = useFirmware(), armed = useArmed(), cal = useCalibration(key), now = useNow(500)
  const newer = params.has(orderName(0))
  const list = compassesOf(params, params.keys())
  const order = [0, 1, 2].map((i) => Math.round(params.get(orderName(i))?.value ?? 0))
  const changed = newer && cal?.started !== undefined && cal.started.join() !== order.join()
  const waits = changed || (cal !== undefined && needsReboot(cal, now))
  const there = newer ? list.length > 0 : params.has('COMPASS_OFS_X') || params.has('COMPASS_USE')
  const onboard = vehicle !== undefined && (vehicle.capabilities & MAV_PROTOCOL_CAPABILITY.COMPASS_CALIBRATION) !== 0
  const byApp = !newer && (!onboard || (isPlaneFirmware(firmware) && !versionAbove(vehicle?.versionString ?? '', [3, 7, 0])))
  // asked as the page is left, when the vehicle can't fly until it is rebooted
  const leave = useRef({ waits, key })
  useEffect(() => { leave.current = { waits, key } })
  useEffect(() => () => {
    const { waits: need, key: k } = leave.current
    if (need) void confirm({ title: 'Reboot', text: 'Reboot required, reboot now?', action: 'Reboot', cancel: 'Later' }).then((yes) => yes && reboot(k))
  }, [])
  return (
    <SetupPage title="Compass">
      {newer ? <Newer changed={changed} list={list} /> : there ? <Older /> : <About>This vehicle has no compass, or its compasses are turned off.</About>}
      {there && <div className="two">
        {onboard || newer ? <Onboard vehicle={key} cal={cal} now={now} changed={changed} nameOf={(i) => list.find((c) => c.id === cal?.started?.[i])?.name} /> : <Live vehicle={key} />}
        <div className="col g12">
          <h3 className="n">Other ways to calibrate</h3>
          <Large vehicle={key} disabled={armed} />
          {byApp && onboard && <Live vehicle={key} />}
          {newer && params.has('COMPASS_LEARN') && <Card title="Learn it in flight"><ParamCheck name="COMPASS_LEARN" on={3}>Learn on the next flight</ParamCheck></Card>}
          {!newer && !(firmware === 'ArduCopter2' && versionAbove(vehicle?.versionString ?? '', [3, 2, 1])) && <Quick />}
          {!newer && <LinkTo href="https://www.youtube.com/watch?v=DmsueBS0J3E">YouTube Example</LinkTo>}
        </div>
      </div>}
    </SetupPage>
  )
}

function Newer({ changed, list }: { changed: boolean; list: ReturnType<typeof compassesOf> }) {
  const key = useSelectedKey() ?? '', params = useParams(), [busy, setBusy] = useState(false)
  const write = async (ids: number[]) => {
    setBusy(true)
    await writeAll(orderWrites(params, ids), key)
    setBusy(false)
  }
  const ids = list.map((c) => c.id)
  // what a compass has goes by its place in the vehicle's order, which can be another since its parameters were read
  const turn = async (id: number, to: number) => {
    setBusy(true)
    try {
      const names = placeNames(params, 'DEV_ID')
      let place = -1
      for (const [i, name] of names.entries()) if (Math.round((await link.call('params.read', { vehicle: key, name })).value) === id) place = i
      const orient = place < 0 ? undefined : placeName(params, place, 'ORIENT')
      if (orient) await writeParam(orient, to, { vehicle: key })
      else void showMessage('Compass', 'The vehicle has no orientation for this compass now. Reboot it, then try again.')
    } catch (e) { void showError('Error communicating with the vehicle', e) }
    setBusy(false)
  }
  const orientations = useMeta()(params.has('COMPASS1_ORIENT') ? 'COMPASS1_ORIENT' : 'COMPASS_ORIENT')?.values?.all.map((o) => ({ value: o.value, label: o.name })) ?? []
  return <>
    {list.length === 0 ? <About>No compass was found. Check its wiring, and reboot the vehicle.</About> : (
      <Table label="Compasses" columns="24px 34px minmax(110px,2fr) minmax(110px,2fr) 72px 90px minmax(150px,2fr) 60px" least={740} heads={['#', 'Use', 'Compass', 'Connection', 'Mounted', 'State', 'Orientation', '']}>
        {list.map((c, i) => {
          const use = i < USED ? useName(params, i) : undefined, state = stateOf(c, i)
          return <Tr key={`${c.id}${c.missing}`} label={c.name} off={i >= USED} cells={[i + 1, use && <ParamCheck name={use} label={`Use compass ${i + 1}`} />, <span className="n" key="n" data-tip={`ID ${c.id}`}>{c.name}</span>, c.connection, c.external === undefined ? '' : c.external ? 'External' : 'Built in',
            <span key="s" className={c.missing ? 'rd' : state === 'Not calibrated' ? 'yl' : ''} data-tip={i >= USED ? 'Only the first three are used. Move it up to use it.' : undefined}>{state}</span>,
            c.external && c.orient ? <OrientSelect name={c.orient} label={`Orientation of compass ${i + 1}`} options={orientations} disabled={busy} onPick={(to) => void turn(c.id, to)} /> : c.external === false ? <span className="t2" key="o" data-tip="A built-in compass is turned as the autopilot is (AHRS_ORIENTATION)">As the board</span> : '',
            <span className="fx" key="m"><IconButton icon="up" label={`Move ${c.name} up`} disabled={busy || i === 0} onClick={() => void write(moved(ids, i, -1))} /><IconButton icon="down" label={`Move ${c.name} down`} disabled={busy || i === list.length - 1} onClick={() => void write(moved(ids, i, 1))} /></span>]} />
        })}
      </Table>
    )}
    {list.some((c) => c.missing) && <Card title="A compass is missing"><About>The vehicle had it before and doesn&apos;t find it now. Check its wiring and reboot, or remove it from the list if it is gone.</About>
      <div><Button disabled={busy} onClick={() => void write(list.filter((c) => !c.missing).map((c) => c.id))}>Remove Missing</Button></div></Card>}
    {changed && <Card title="Reboot to use the new order" active><About>The vehicle keeps to the old order until it is rebooted, and can&apos;t calibrate its compasses until then.</About><div><Button variant="primary" onClick={() => void reboot(key)}>Reboot</Button></div></Card>}
  </>
}
const OrientSelect = ({ name, label, options, disabled, onPick }: { name: string; label: string; options: { value: number; label: string }[]; disabled: boolean; onPick(to: number): void }) => {
  const value = Math.round(readParam(name)?.value ?? 0)
  const all = options.some((o) => o.value === value) ? options : [...options, { value, label: `${value}` }]
  return <span data-tip="How it is turned from the vehicle. Calibrate again after changing it."><Select label={label} width={170} disabled={disabled} value={value} options={all} onChange={onPick} /></span>
}

function Older() {
  const params = useParams(), v = (n: string) => params.get(n)?.value ?? 0
  const suffix = ['', '2', '3'], there = [0, 1, 2].filter((i) => params.has(`COMPASS_OFS${suffix[i]!}_X`))
  const degrees = (v('COMPASS_DEC') * 180) / Math.PI, d = Math.trunc(degrees), m = Math.round(Math.abs(degrees - d) * 60)
  const [minus, setMinus] = useState(false)
  // 0 degrees and some minutes can be to the west as well
  const west = degrees < 0 || (d === 0 && m === 0 && minus)
  const set = (deg: number, min: number, w: boolean) => void writeParam('COMPASS_DEC', ((w ? -1 : 1) * (Math.abs(deg) + min / 60) * Math.PI) / 180)
  return <>
    <Table label="Compasses" columns="90px 44px 70px minmax(150px,2fr) minmax(130px,1fr) minmax(130px,1fr)" least={680} heads={['Compass', 'Use', 'External', 'Orientation', 'Offsets', 'Motor compensation']}>
      {there.map((i) => {
        const s = suffix[i]!, of = ['X', 'Y', 'Z'].map((a) => v(`COMPASS_OFS${s}_${a}`)), motor = ['X', 'Y', 'Z'].map((a) => v(`COMPASS_MOT${s}_${a}`))
        const most = Math.max(...of.map(Math.abs)), none = of.every((o) => o === 0), extern = i === 0 ? 'COMPASS_EXTERNAL' : `COMPASS_EXTERN${s}`
        return <Tr key={i} cells={[<span className="n" key="n">Compass {i + 1}</span>, <ParamCheck key="u" name={`COMPASS_USE${s}`} label={`Use compass ${i + 1}`} />, <ParamCheck key="e" name={extern} label={`Compass ${i + 1} is external`} />,
          v(extern) > 0 ? <ParamSelect name={`COMPASS_ORIENT${s}`} label={`Orientation of compass ${i + 1}`} /> : <span className="t2">As the board</span>,
          <span key="o" className={most > 600 ? 'rd' : most > 400 || none ? 'yl' : ''}>{none ? 'Not calibrated' : of.map((o) => o.toFixed(0)).join(', ')}</span>, motor.every((o) => o === 0) ? 'None' : motor.map((o) => o.toFixed(2)).join(', ')]} />
      })}
    </Table>
    <Card title="Settings">
      {there.includes(1) && <ParamRow title="Primary compass" of="COMPASS_PRIMARY" />}
      <ParamRow title="Automatic declination" of="COMPASS_AUTODEC" tick />
      {params.has('COMPASS_DEC') && v('COMPASS_AUTODEC') === 0 && <Setting name="Declination">
        <Button aria-pressed={west} onClick={() => { setMinus(!west); if (degrees !== 0) set(d, m, !west) }}>{west ? 'West' : 'East'}</Button>
        <NumberField aria-label="Declination, degrees" value={Math.abs(d)} min={0} max={180} decimals={0} unit="degrees" width={110} onChange={(x) => set(x, m, west)} /><NumberField aria-label="Declination, minutes" value={m} min={0} max={59} decimals={0} unit="minutes" width={110} onChange={(x) => set(d, x, west)} />
        <Button onClick={() => openUrl('http://www.magnetic-declination.com/')}>Look It Up</Button>
      </Setting>}
      {params.has('COMPASS_LEARN') && <ParamCheck name="COMPASS_LEARN">Learn the offsets in flight</ParamCheck>}
    </Card>
  </>
}
function Onboard({ vehicle, cal, now, changed, nameOf }: { vehicle: string; cal: CompassCalState | undefined; now: number; changed: boolean; nameOf(i: number): string | undefined }) {
  const armed = useArmed(), [said, setSaid] = useState<string>(), [busy, setBusy] = useState(false)
  const act = async (action: 'start' | 'accept' | 'cancel') => {
    if (action === 'start' && changed) {
      if (await confirm({ title: 'Reboot', text: 'Reboot required, reboot now?', action: 'Reboot' })) await reboot(vehicle)
      return
    }
    setBusy(true)
    setSaid(undefined)
    try {
      const r = await link.call('compass.calibrate', { vehicle, action })
      if (r.outcome === 'timeout') setSaid("The vehicle didn't answer. Check the link and try again.")
      else if (r.outcome !== 'accepted') setSaid(action === 'start' ? `The vehicle didn't start: ${/^[A-Z_]+$/.test(r.text) ? 'it has to be disarmed, with a compass connected and in use.' : r.text}` : refusal(r))
    } catch (e) { void showError('Compass', e) }
    setBusy(false)
  }
  const running = cal !== undefined && isRunning(cal, now), open = cal !== undefined && isOpen(cal, now), wait = cal !== undefined && needsReboot(cal, now), heard = cal?.compasses.flatMap((c, i) => (isHeard(c) ? [[c, i] as const] : [])) ?? []
  return (
    <Card title="Calibrate" aria-label="Calibrate">
      <b>1. Take the vehicle outside</b><About>Well away from cars, buildings, metal and power lines. Keep keys, phones and magnets away from it.</About>
      <b>2. Turn it around every axis</b><About>Press Start. Hold it with its nose, tail, left, right, top and bottom down in turn, and turn it slowly all the way around at each, until every bar is full.</About>
      {heard.map(([c, i]) => <div key={i} className="col g4"><div className="fx g8"><span className="n">Compass {i + 1}{nameOf(i) ? `, ${nameOf(i)!}` : ''}</span><span className="grow" /><span>{barText(c)}</span></div>
        <ProgressBar label={`Compass ${i + 1}`} value={c.percent} tone={isDone(c) ? 'good' : hasFailed(c) ? 'bad' : 'accent'} />{tell(c, now) && <span className="t2" style={{ fontSize: 12 }}>{tell(c, now)}</span>}</div>)}
      <div className="fx g8"><Button variant="primary" disabled={busy || armed || running} tip={armed ? 'Disarm the vehicle first' : undefined} onClick={() => void act('start')}>Start</Button><Button disabled={busy || !open} onClick={() => void act('cancel')}>Cancel</Button></div>
      <Said tone="caution">{said ?? (cal && noteOf(cal, now))}</Said>
      <b>3. Keep what is calibrated</b><About>Each compass is saved as it finishes. If one doesn&apos;t, Accept ends the calibration with those that have.</About>
      <div><Button disabled={busy || !open || !cal.compasses.some(isDone)} onClick={() => void act('accept')}>Accept</Button></div>
      <b>4. Reboot the vehicle</b>{wait && <Said tone="caution">{rebootText(cal)}</Said>}
      <div><Button variant={wait ? 'primary' : 'default'} disabled={!wait || armed} onClick={() => void reboot(vehicle)}>Reboot</Button></div>
      <ParamRow title="Fitness" of="COMPASS_CAL_FIT" hint="How closely the readings have to fit. Relax it if the calibration keeps failing." />
    </Card>
  )
}
function Live({ vehicle }: { vehicle: string }) {
  const armed = useArmed(), [fits, setFits] = useState<LiveFit[]>(), [end, setEnd] = useState<LiveFit[]>(), run = useRef<AbortController>(undefined)
  useEffect(() => () => run.current?.abort(), [vehicle])
  const start = async () => {
    if (!(await confirm({ title: 'Live Calibration', text: 'Please click ok and move the autopilot around all axes in a circular motion.\n\nThe offsets the vehicle has are cleared while it is calibrated, and come back if it is canceled.', action: 'OK' }))) return
    const abort = (run.current = new AbortController())
    setEnd(undefined)
    setFits([])
    try { setEnd(await link.call('compass.live', { vehicle }, { signal: abort.signal, onProgress: setFits })) } catch (e) { if (!abort.signal.aborted) void showError('Live Calibration', e) }
    setFits(undefined)
  }
  const done = async () => {
    const some = fits?.some((f) => f.samples > 100 && f.covered < DIRECTIONS * 0.7) || !fits?.some((f) => f.samples > 100)
    if (some && !(await confirm({ title: 'Live Calibration', text: 'You are missing data points. do you want to run the calibration anyway?', action: 'run anyway' }))) return
    await link.call('compass.liveDone', { vehicle }).catch((e: unknown) => showError('Live Calibration', e))
  }
  return (
    <Card title="Calibrate with the app">
      <About>For a vehicle that can&apos;t calibrate by itself: turn it around every axis while the app records what its compasses read.</About>
      {fits?.map((f) => <div key={f.compass} className="col g4"><div className="fx g8"><span className="n">Compass {f.compass}</span><span className="grow" /><span>{f.samples} readings{f.error !== undefined && `, error ${f.error.toFixed(1)}`}</span></div><ProgressBar label={`Compass ${f.compass}`} value={(100 * f.covered) / DIRECTIONS} tone="accent" /></div>)}
      <div className="fx g8">{fits ? <><Button variant="primary" onClick={() => void done()}>Done</Button><Button onClick={() => run.current?.abort()}>Cancel</Button></> : <Button disabled={armed} onClick={() => void start()}>Live Calibration</Button>}</div>
      {end?.map((f) => <Said key={f.compass} tone="good">New offsets for compass #{f.compass} are {f.offsets?.map((o) => o.toFixed(1)).join(' ')}. These have been saved for you.</Said>)}
    </Card>
  )
}
function Large({ vehicle, disabled }: { vehicle: string; disabled: boolean }) {
  const [said, setSaid] = useState<{ ok: boolean; text: string }>(), [busy, setBusy] = useState(false)
  const run = async () => {
    const text = await prompt({ title: 'Large Vehicle MagCal', label: "The vehicle's heading now, in degrees from true north (not magnetic).\nIt needs a GPS fix." })
    if (text === null) return
    const heading = text.trim() === '' ? NaN : Number(text.trim().replace(',', '.'))
    if (!(heading >= -360 && heading <= 360)) return setSaid({ ok: false, text: 'Enter the heading as a number of degrees, from 0 to 360.' })
    setBusy(true)
    try {
      const r = await link.call('vehicle.command', { vehicle, command: MAV_CMD.FIXED_MAG_CAL_YAW, params: [heading], requireAck: true })
      setSaid(r.outcome === 'accepted' ? { ok: true, text: `Calibrated for a heading of ${Number(heading.toFixed(1))}°.` } : { ok: false, text: r.outcome === 'timeout' || r.outcome === 'sent' ? "The vehicle didn't answer. Check the link and try again." : 'The vehicle refused. Check that it has a GPS fix, and that its compasses are connected.' })
    } catch (e) { void showError('Large Vehicle MagCal', e) }
    setBusy(false)
  }
  return <Card title="Large Vehicle MagCal"><About>For a vehicle too big to turn around. Point it in a direction you know, with a GPS fix, and enter its heading from true north.</About><div><Button busy={busy} disabled={disabled} onClick={() => void run()}>Enter Heading</Button></div>{said && <Said tone={said.ok ? 'good' : 'bad'}>{said.text}</Said>}</Card>
}
/** MAV_SENSOR_ROTATION_ROLL_180 */
const ROLL_180 = 8
function Quick() {
  const params = useParams()
  const set = (o: Record<string, number>) => void writeAll(Object.entries({ COMPASS_PRIMARY: 0, COMPASS_LEARN: 1, COMPASS_USE: 1, COMPASS_USE3: 0, COMPASS_EXTERN2: 0, COMPASS_EXTERN3: 0, ...o }).filter(([n]) => params.has(n)).map(([name, value]) => ({ name, value })))
  return <Card title="Quick setup"><About>Sets the compasses up as they usually are on one of these boards.</About><div className="fx g8 wrap"><Button tip="Firmware newer than Copter 3.01 or Plane 2.74" onClick={() => set({ COMPASS_USE2: 1, COMPASS_EXTERNAL: 1, COMPASS_ORIENT: 0 })}>Pixhawk/PX4</Button><Button tip="Copter 3.01, Plane 2.74 or older" onClick={() => set({ COMPASS_USE2: 1, COMPASS_EXTERNAL: 0, COMPASS_ORIENT: ROLL_180 })}>Pixhawk/PX4, older firmware</Button>
    <Button onClick={() => set({ COMPASS_USE2: 0, COMPASS_EXTERNAL: 0, COMPASS_ORIENT: 0 })}>APM2.5 (Internal Compass)</Button><Button onClick={() => set({ COMPASS_USE2: 0, COMPASS_EXTERNAL: 1, COMPASS_ORIENT: ROLL_180 })}>APM and External Compass</Button></div></Card>
}
