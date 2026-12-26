/** The main window's part in the simulated vehicles' cameras: it has a worker draw them, and brings the pictures to the services, which stream them. */
import { create } from 'zustand'
import type { CameraOptions, SitlCamera } from '@tgcs/core/api/services-camera.ts'
import { showError } from '../../components/dialogs.tsx'
import { services } from '../../stores/clients.ts'
import { readField, useVehicles } from '../../stores/vehicles.ts'
import { leaveHud } from '../hud-video.ts'
import { simulated, useSitl } from '../run.ts'
import type { FromCamera, ToCamera } from './camera.worker.ts'

/** How the drawing of each goes, by instance. */
export interface Drawn { fps: number; /** tiles still to come */ loading: number; online: boolean }
export const useDrawn = create<Record<number, Drawn | undefined>>(() => ({}))

type Preview = Extract<FromCamera, { t: 'preview' }>
const previews = new Map<number, (p: Preview) => void>()
const feeds = new Map<number, AbortController>()
/** The worker goes when no camera has been on for a while: its map takes much of the graphics memory. */
const IDLE_MS = 10_000
/** A graphics card that is lost again so soon won't draw it. */
const LOST_MS = 10_000
let worker: Worker | undefined
let idle: number | undefined
let lost = -Infinity

const tell = (m: ToCamera) => worker?.postMessage(m)
function start(): Worker {
  const w = new Worker(new URL('./camera.worker.ts', import.meta.url), { type: 'module', name: 'SITL camera' })
  const failed = (instance: number, error: string) => { services.call('sitl.cameraFailed', { instance, error }).catch(console.error) }
  w.onmessage = ({ data: m }: MessageEvent<FromCamera>) => {
    switch (m.t) {
      // one that ended meanwhile takes no more
      case 'picture': services.call('sitl.cameraPicture', { instance: m.instance, picture: m.picture }).catch(() => undefined); break
      case 'preview': previews.get(m.instance)?.(m); break
      case 'state': useDrawn.setState({ [m.instance]: { fps: m.fps, loading: m.loading, online: m.online } }); break
      case 'failed': failed(m.instance, m.error); break
      case 'lost': {
        const again = performance.now() - lost > LOST_MS, open = [...feeds.keys()]
        lost = performance.now()
        w.terminate()
        worker = undefined
        if (!again) return open.forEach((i) => failed(i, 'The graphics card stopped drawing it'))
        for (const f of feeds.values()) f.abort()
        feeds.clear()
        sync()
      }
    }
  }
  w.onerror = (e) => { for (const i of feeds.keys()) failed(i, e.message || 'The camera’s worker failed') }
  return w
}
function open(instance: number): void {
  const abort = new AbortController()
  feeds.set(instance, abort)
  clearTimeout(idle)
  worker ??= start()
  tell({ t: 'open', instance })
  tell({ t: 'armed', instance, armed: isArmed(instance) })
  tell({ t: 'preview', instance, on: previews.has(instance) })
  const mine = () => feeds.get(instance) === abort
  services.call('sitl.cameraFeed', { instance }, { signal: abort.signal, onProgress: (feed) => { if (mine()) tell({ t: 'feed', instance, feed }) } })
    .catch(() => undefined).then(() => {
      if (!mine()) return
      feeds.delete(instance)
      tell({ t: 'close', instance })
      useDrawn.setState({ [instance]: undefined })
      if (feeds.size) return
      clearTimeout(idle)
      idle = window.setTimeout(() => { worker?.terminate(); worker = undefined }, IDLE_MS)
    })
}
/** Draws every camera that is on. One that is switched off ends its feed by itself. */
function sync(): void {
  for (const i of useSitl.getState().status.instances ?? []) if (i.camera.on && !feeds.has(i.instance)) open(i.instance)
}

/** The motors shake it. */
function isArmed(instance: number): boolean {
  const sysid = useSitl.getState().status.instances?.find((i) => i.instance === instance)?.sysid, { vehicles } = useVehicles.getState()
  return simulated().some((l) => l.vehicles.some((v) => vehicles[v]?.sysid === sysid && vehicles[v]?.compid === 1 && readField<boolean>('armed', v) === true))
}

/** The main window alone. */
export function followCameras(): void {
  useSitl.subscribe(sync)
  sync()
  setInterval(() => { for (const instance of feeds.keys()) tell({ t: 'armed', instance, armed: isArmed(instance) }) }, 1000)
  // what the Video tab had before a simulator that ended with the app
  void services.call('sitl.status', {}).then((s) => { if (!s.running) return leaveHud() }, () => undefined)
}

/** Small pictures of what it draws, while they are looked at. Returns what ends them. */
export function watchPreview(instance: number, show: (p: Preview) => void): () => void {
  previews.set(instance, show)
  tell({ t: 'preview', instance, on: true })
  return () => {
    if (previews.get(instance) !== show) return
    previews.delete(instance)
    tell({ t: 'preview', instance, on: false })
  }
}

/** Changes a camera, or switches it on or off. */
export function setCamera(instance: number, changes: Partial<CameraOptions> & { on?: boolean }): Promise<void> {
  const { on, ...options } = changes
  // shown at once; the services tell it back a moment later
  patch(instance, on === false ? { ...options, on } : options)
  return services.call('sitl.camera', { instance, ...changes }).catch((e: unknown) => void showError(on ? 'The camera didn’t start' : 'The camera wasn’t changed', e))
}
const patch = (instance: number, camera: Partial<SitlCamera>) => {
  useSitl.setState(({ status }) => ({ status: { ...status, ...(status.instances && { instances: status.instances.map((i) => (i.instance === instance ? { ...i, camera: { ...i.camera, ...camera } } : i)) }) } }))
}
