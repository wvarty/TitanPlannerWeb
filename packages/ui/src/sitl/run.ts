/** Starts the simulator and connects to it. TP SITL.cs StartSITL, StartSwarmChain, StartSwarmSeperate. */
import { create } from 'zustand'
import type { SitlStatus } from '@tgcs/core/api/services.ts'
import { cameraUrl, type CameraAtStart } from '@tgcs/core/api/services-camera.ts'
import type { RadioOptions } from '@tgcs/core/propagation/radio-link.ts'
import { showMessage } from '../components/dialogs.tsx'
import { writeParam } from '../params/write.ts'
import { navigate } from '../shell/navigation.ts'
import { loadInBackground } from '../stores/after-connect.ts'
import { services } from '../stores/clients.ts'
import { connect, disconnect, useConnectOptions } from '../stores/connect.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { readParam, useLinks, useVehicles } from '../stores/vehicles.ts'
import { leaveHud, playOnHud } from './hud-video.ts'
import { added, type Printed } from './output.ts'

export type SitlVehicle = 'copter' | 'plane' | 'rover' | 'sub'
/** TP's version box, in its order: `sitl_download_version` keeps the place in it. */
export const releases = [['DEV', 'Latest (Dev)'], ['BETA', 'Beta'], ['OFFICIAL', 'Stable'], ['asDownloaded', 'As downloaded']] as const
/** TP's until another is picked. */
export const STABLE = 2
export type Release = (typeof releases)[number][0]
export interface Home { lat: number; lng: number; heading: number }
export interface Wind { speed: number; direction: number; turbulence: number }
export interface StartOptions { vehicle: SitlVehicle; model: string; home: Home; speedup: number; wipe: boolean; extra: string; release: Release; wind: Wind; logging: boolean; camera: CameraAtStart; radio: RadioOptions | undefined; folder?: string }

const idle: SitlStatus = { run: 0, running: false, printed: [] }
/** `printed` is all of it: the status has only what came last */
export const useSitl = create<{ status: SitlStatus; printed: readonly Printed[]; starting: { what: string; /** several vehicles */ swarm: boolean; percent: number; text: string; cancel(): void } | undefined }>(() => ({ status: idle, printed: [], starting: undefined }))
services.on('sitl', (status) => useSitl.setState((s) => ({ status, printed: added(status.run === s.status.run ? s.printed : [], status.printed) })))
services.onAttach(() => void services.call('sitl.status', {}).then((status) => useSitl.setState({ status, printed: added([], status.printed) }), () => undefined))

/** the simulator's own connections, by the port each is on */
const ports = new Set<number>()
export const simulated = () => Object.values(useLinks.getState().links).filter((l) => (l.kind === 'tcp' || l.kind === 'udpcl') && [...ports].some((p) => l.label.endsWith(`127.0.0.1:${p}`)))

async function join(port: number, label: string, getParams: boolean, kind: 'tcp' | 'udpcl' = 'tcp'): Promise<boolean> {
  ports.add(port)
  // the address and the port the person chose last stay theirs
  const kept = ['TCP_host', 'TCP_port', 'UDP_host', 'UDP_port', 'comport'].map((k) => [k, readSetting(k, '')] as const)
  const connected = connect({ kind, host: '127.0.0.1', port }, label, { getParams })
  for (const [k, v] of kept) writeSetting(k, v === '' ? null : v)
  return connected
}

async function run(what: string, swarm: boolean, start: (o: { signal: AbortSignal; onProgress(p: { percent: number; text: string }): void }) => Promise<() => Promise<void>>): Promise<void> {
  if (useSitl.getState().starting) return
  const abort = new AbortController()
  const show = (percent: number, text: string) => useSitl.setState({ starting: { what, swarm, percent, text, cancel: () => abort.abort() } })
  show(-1, 'Starting')
  let go: (() => Promise<void>) | undefined
  try {
    // the one that runs ends with the next: its vehicles would be taken for the new ones
    await leave()
    go = await start({ signal: abort.signal, onProgress: (p) => show(p.percent, p.text) })
  } catch (e) {
    if (!abort.signal.aborted) void showMessage('Error', `Failed to download and start sitl\n${e instanceof Error ? e.message : String(e)}`)
  } finally {
    useSitl.setState({ starting: undefined })
  }
  await go?.()
}
async function leave(): Promise<void> {
  heard = false
  await Promise.all([leaveHud(), ...simulated().map((l) => disconnect(l.id))])
  ports.clear()
}

/** Whether a vehicle was heard on a link to the simulator that runs. */
let heard = false
/**
 * Once every link to it was disconnected after a vehicle was heard on one, it is stopped as Stop does. A connect that fails leaves
 * it running, and so does a link that is lost: a vehicle that reboots drops its own, which TP opens again by itself and a person
 * does here. TP SITL.Layout.cs WatchLinks.
 */
useLinks.subscribe(() => {
  if (ports.size === 0 || useSitl.getState().starting) return
  const links = simulated()
  if (links.some((l) => l.vehicles.length > 0)) heard = true
  else if (heard && links.length === 0) void stopSitl()
})

/** The wind once the parameters are in, whatever the vehicle saved: defaults give way to those. TP SITL.Layout.cs SetWind. */
async function setWind(wind: Wind): Promise<void> {
  const vehicle = simulated().flatMap((l) => l.vehicles)[0]
  if (vehicle === undefined) return
  const now = (name: string) => readParam(name, vehicle)?.value
  for (let i = 0; i < 120 && useVehicles.getState().vehicles[vehicle] && now('SIM_WIND_SPD') === undefined; i++) await new Promise((r) => setTimeout(r, 500))
  for (const [name, value] of [['SIM_WIND_SPD', wind.speed], ['SIM_WIND_DIR', wind.direction], ['SIM_WIND_TURB', wind.turbulence]] as const)
    if (now(name) !== undefined && now(name) !== value) await writeParam(name, value, { vehicle, quiet: true })
}

/** The camera of the one vehicle that runs, on the HUD as soon as there is a picture. One that isn't on, or is switched off meanwhile, isn't waited for. */
async function showCamera(port: number): Promise<void> {
  const run = useSitl.getState().status.run
  const camera = () => {
    const { status } = useSitl.getState()
    return status.run === run ? status.instances?.find((i) => i.port === port)?.camera : undefined
  }
  while (camera()?.on && !camera()?.live) await new Promise<void>((next) => { const stop = useSitl.subscribe(() => { stop(); next() }) })
  const c = camera()
  if (c?.live) await playOnHud(cameraUrl(c.port))
}

export const startVehicle = (name: string, o: StartOptions): Promise<void> => run(name, false, async (call) => {
  const { home: { lat, lng, heading }, ...rest } = o
  const alt = await services.call('sitl.homeAltitude', { lat, lng }, { signal: call.signal })
  const { port, radio } = await services.call('sitl.start', { ...rest, lat, lng, alt, heading }, call)
  return async () => {
    navigate('fly')
    // the link's window doesn't hold up the picture, nor the other way round
    void showCamera(port)
    // a transmitter answers who speaks to it, which a link that only listens doesn't
    const through = radio !== undefined && !useConnectOptions.getState().readOnly
    if (await (through ? join(radio, 'SITL', true, 'udpcl') : join(port, 'SITL', true))) void setWind(o.wind)
  }
})
export const startSwarm = (name: string, o: { vehicle: SitlVehicle; count: number; spacing: number; oneLink: boolean; home: Home; release: Release; wind: Wind; logging: boolean; camera: CameraAtStart }): Promise<void> => run(name, true, async (call) => {
  const { home, ...rest } = o
  const started = await services.call('sitl.startSwarm', { ...rest, ...home }, call)
  return async () => {
    navigate('fly')
    // the parameters of so many follow in the background
    for (const [i, port] of started.ports.entries()) if (!(await join(port, o.oneLink ? 'SITL swarm' : `SITL ${i + 1}`, false))) break
    for (const l of simulated()) loadInBackground(l.id)
  }
})
export async function stopSitl(): Promise<void> {
  useSitl.getState().starting?.cancel()
  await leave()
  await services.call('sitl.stop', {}).catch((e: unknown) => showMessage('Error', `The simulator was not stopped\n${String(e)}`))
}
