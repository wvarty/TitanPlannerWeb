/** Starts the simulator and connects to it. TP SITL.cs StartSITL, StartSwarmChain, StartSwarmSeperate. */
import { create } from 'zustand'
import type { SitlStatus } from '@tpn/core/api/services.ts'
import { showMessage } from '../components/dialogs.tsx'
import { navigate } from '../shell/navigation.ts'
import { loadInBackground } from '../stores/after-connect.ts'
import { services } from '../stores/clients.ts'
import { connect, disconnect } from '../stores/connect.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { useLinks } from '../stores/vehicles.ts'

export type SitlVehicle = 'copter' | 'plane' | 'rover' | 'sub'
/** TP's version box, in its order: `sitl_download_version` keeps the place in it. */
export const releases = [['DEV', 'Latest (Dev)'], ['BETA', 'Beta'], ['OFFICIAL', 'Stable'], ['asDownloaded', 'As downloaded']] as const
export type Release = (typeof releases)[number][0]
export interface Home { lat: number; lng: number; heading: number }
export interface StartOptions { vehicle: SitlVehicle; model: string; home: Home; speedup: number; wipe: boolean; extra: string; release: Release }

const idle: SitlStatus = { running: false, output: [] }
export const useSitl = create<{ status: SitlStatus; starting: { what: string; percent: number; text: string; cancel(): void } | undefined }>(() => ({ status: idle, starting: undefined }))
services.on('sitl', (status) => useSitl.setState({ status }))
services.onAttach(() => void services.call('sitl.status', {}).then((status) => useSitl.setState({ status }), () => undefined))

/** the simulator's own connections, by the port each is on */
const ports = new Set<number>()
const simulated = () => Object.values(useLinks.getState().links).filter((l) => l.kind === 'tcp' && [...ports].some((p) => l.label.endsWith(`127.0.0.1:${p}`)))

async function join(port: number, label: string, getParams: boolean): Promise<boolean> {
  ports.add(port)
  // the address and the port the person chose last stay theirs
  const kept = ['TCP_host', 'TCP_port', 'comport'].map((k) => [k, readSetting(k, '')] as const)
  const connected = connect({ kind: 'tcp', host: '127.0.0.1', port }, label, { getParams })
  for (const [k, v] of kept) writeSetting(k, v === '' ? null : v)
  return connected
}

async function run(what: string, start: (o: { signal: AbortSignal; onProgress(p: { percent: number; text: string }): void }) => Promise<() => Promise<void>>): Promise<void> {
  if (useSitl.getState().starting) return
  const abort = new AbortController()
  const show = (percent: number, text: string) => useSitl.setState({ starting: { what, percent, text, cancel: () => abort.abort() } })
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
  await Promise.all(simulated().map((l) => disconnect(l.id)))
  ports.clear()
}

export const startVehicle = (name: string, o: StartOptions): Promise<void> => run(name, async (call) => {
  const { home: { lat, lng, heading }, ...rest } = o
  const alt = await services.call('sitl.homeAltitude', { lat, lng }, { signal: call.signal })
  const { port } = await services.call('sitl.start', { ...rest, lat, lng, alt, heading }, call)
  return async () => {
    navigate('fly')
    await join(port, 'SITL', true)
  }
})
export const startSwarm = (name: string, o: { vehicle: SitlVehicle; count: number; oneLink: boolean; home: Home; release: Release }): Promise<void> => run(name, async (call) => {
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
