/** The gimbal's video: where it is shown, its cameras, and the commands with the vehicle's answer. TP Controls/GimbalVideoControl.cs, GCSViews/FlightData.cs */
import { create } from 'zustand'
import type { CameraView } from '@tgcs/core/api/camera.ts'
import type { CommandResult } from '@tgcs/core/api/link.ts'
import { parseControls } from '@tgcs/core/camera/controls.ts'
import type { CameraStream } from '@tgcs/core/camera/camera.ts'
import { pipelineSource } from '@tgcs/core/camera/stream.ts'
import { showError, toast } from '../components/index.ts'
import { link } from '../stores/clients.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { closeWindow } from '../windows/WindowHost.tsx'
import { appWindows, popOutWindow } from '../windows/registry.ts'
import { startVideo, stopVideo } from './store.ts'

export const CONTROLS = 'GimbalControlPreferences', STREAM = 'gimbal_video_stream'
export const useCameras = create<CameraView>(() => {
  const take = (v: CameraView): void => { useCameras.setState(v, true) }
  link.on('camera', take)
  link.onAttach(() => void link.call('camera.view', {}).then(take, console.error))
  return { cameras: [], active: null, gimbal: null, readOnly: true }
})
export const readControls = () => parseControls(readSetting(CONTROLS, ''))

/** On FLY's map: over all of it, or in its corner. `miniMap`: the map stays in the corner of the large video. `pointer`: the ground under the mouse in the picture. */
export const useGimbal = create<{ place: 'off' | 'full' | 'mini'; miniMap: boolean; lock: boolean; pointer: { lat: number; lng: number } | null; answer: { text: string; bad: boolean } | null }>(() =>
  ({ place: 'off', miniMap: true, lock: readControls().DefaultLockedMode, pointer: null, answer: null }))

/** Shows what the vehicle answered, in the video's own line. */
export function tell(what: string, p: Promise<CommandResult | null>): void {
  p.then((r) => { useGimbal.setState({ answer: r && { text: `${what}: ${r.text}`, bad: r.outcome === 'rejected' || r.outcome === 'timeout' } }) },
    (e: unknown) => { useGimbal.setState({ answer: { text: `${what}: ${(e as Error).message}`, bad: true } }) })
}
export const fovNow = () => { const c = readControls(); return { hfov: c.CameraHFOV, vfov: c.CameraVFOV, useReported: c.UseFOVReportedByCamera } }

export const streams = (v: CameraView): { camera: string; model: string; stream: CameraStream }[] => v.cameras.flatMap((c) => c.streams.map((stream) => ({ camera: c.key, model: c.model, stream })))
/** The camera whose stream is shown takes the commands, when it has said what it can do. */
export const cameraOf = (v: CameraView, uri: string): { key?: string } => {
  const key = streams(v).find((s) => s.stream.uri === uri)?.camera
  return key !== undefined && v.cameras.find((c) => c.key === key)?.known ? { key } : {}
}

export function playStream(s: CameraStream): void {
  writeSetting(STREAM, s.uri)
  startVideo('gimbal', s.source ?? pipelineSource(s.pipeline), s.name || 'Gimbal').catch((e: unknown) => void showError('The video didn’t start', e))
}
export function placeGimbal(place: 'off' | 'full' | 'mini'): void {
  closeWindow('gimbal-video')
  useGimbal.setState({ place, pointer: null })
  if (place === 'off') stopVideo('gimbal').catch(console.error)
}
export function popOutGimbal(): void {
  useGimbal.setState({ place: 'off', pointer: null })
  popOutWindow(appWindows.find((w) => w.id === 'gimbal-video')!)
}
/** TP's Ctrl+Z. */
export function wakeCamera(): void {
  link.call('camera.wake', {}).then((r) => { if (r) toast({ key: 'camera', title: 'The camera was asked to start its stream', text: r.text }) }, (e: unknown) => void showError('The camera didn’t answer', e))
}
