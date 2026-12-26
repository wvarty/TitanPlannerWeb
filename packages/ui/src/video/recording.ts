/** Keeps the HUD with its video as a film in the log folder, and single pictures of it. TP Utilities/AviWriter.cs and HUD.cs wrote an AVI. */
import { create } from 'zustand'
import type { VideoChannel } from '@tgcs/core/api/services-video.ts'
import { showError, toast } from '../components/index.ts'
import { drawHud } from '../hud/draw.ts'
import type { HudData, HudOptions } from '../hud/index.ts'
import { desktop, services } from '../stores/clients.ts'
import { player } from './player.ts'
import { place } from './VideoPicture.tsx'
import { token } from '../theme/tokens.ts'

/** TP's 25 pictures a second */
const RATE = 25
const TYPES = [['mp4', 'video/mp4;codecs=avc1.640028'], ['mp4', 'video/mp4;codecs=avc1.42E01F'], ['mp4', 'video/mp4'], ['webm', 'video/webm;codecs=vp9'], ['webm', 'video/webm']] as const
export const recordType = (): readonly ['mp4' | 'webm', string] | undefined => TYPES.find(([, t]) => MediaRecorder.isTypeSupported(t))

export interface HudNow { data: HudData; options: HudOptions; free: boolean; marks: boolean }
/** Draws what the HUD shows at any size, with its video behind it. Also for the planner's web server. */
export class HudPainter {
  readonly canvas = document.createElement('canvas')
  readonly #over = document.createElement('canvas')
  constructor(width: number, height: number) { this.canvas.width = this.#over.width = width; this.canvas.height = this.#over.height = height }
  draw({ data, options, free, marks }: HudNow, picture: { image: CanvasImageSource; width: number; height: number } | null = player('hud').picture): void {
    const { width, height } = this.canvas, ctx = this.canvas.getContext('2d')!
    ctx.fillStyle = token('video.background')
    ctx.fillRect(0, 0, width, height)
    if (picture) {
      const at = place(free ? 'cover' : 'fill', width, height, picture.width, picture.height)
      ctx.drawImage(picture.image, at.x, at.y, at.w, at.h)
      if (!marks) return
    }
    drawHud(this.#over.getContext('2d')!, width, height, 1, data, picture ? { ...options, background: 'none' } : options, Date.now())
    ctx.drawImage(this.#over, 0, 0)
  }
}
/** The size of a film: the video's own up to 1080 lines, else a wide HUD. Encoders want even numbers. */
export function filmSize(width = 0, height = 0): { width: number; height: number } {
  if (!width || !height) return { width: 1280, height: 720 }
  const k = Math.min(1, 1920 / width, 1080 / height)
  return { width: Math.round((width * k) / 2) * 2, height: Math.round((height * k) / 2) * 2 }
}

/** `watchers`: others that want the HUD as a picture, the web server's pages */
interface Recording { state: 'off' | 'on' | 'ending'; path: string; watchers: number }
export const useRecording = create<Recording>(() => ({ state: 'off', path: '', watchers: 0 }))
/** set by the HudRecorder component while a recording is wanted */
export const hudNow: { current: HudNow | null } = { current: null }
/** The HUD with its video as JPEGs, for as long as someone looks (main window). Call `grab` as often as wanted; null while there is nothing yet. */
export function hudPictures(width = 640, height = 360): { grab(): Promise<Uint8Array | null>; close(): void } {
  const painter = new HudPainter(width, height), off = player('hud').listen(() => {})
  useRecording.setState((s) => ({ watchers: s.watchers + 1 }))
  return {
    grab: async () => {
      if (!hudNow.current) return null
      painter.draw(hudNow.current)
      const blob = await new Promise<Blob | null>((r) => { painter.canvas.toBlob(r, 'image/jpeg', 0.8) })
      return blob && new Uint8Array(await blob.arrayBuffer())
    },
    close: () => { off(); useRecording.setState((s) => ({ watchers: s.watchers - 1 })) },
  }
}
let end: (() => Promise<void>) | null = null
export const fileName = (path: string): string => path.split(/[\\/]/).pop()!
export const show = (path: string): void => { desktop.call('shell.showItem', { path }).catch((e: unknown) => void showError('The folder didn’t open', e)) }

export async function startRecording(): Promise<void> {
  if (useRecording.getState().state !== 'off') return
  useRecording.setState({ state: 'on', path: '' })
  const type = recordType()
  let file: { id: number; path: string } | undefined
  try {
    if (!type) throw new Error('This system can’t write video')
    // the component gives the HUD's data with its next rendering
    for (let i = 0; !hudNow.current && i < 250; i++) await new Promise((r) => setTimeout(r, 20))
    file = await services.call('video.create', { extension: type[0] })
    const { id, path } = file, picture = player('hud').picture, size = filmSize(picture?.width, picture?.height), painter = new HudPainter(size.width, size.height)
    const draw = (): void => { if (hudNow.current) painter.draw(hudNow.current) }
    draw()
    const stream = painter.canvas.captureStream(RATE), recorder = new MediaRecorder(stream, { mimeType: type[1], videoBitsPerSecond: 8_000_000 })
    const timer = window.setInterval(draw, 1000 / RATE), off = player('hud').listen(() => {})
    let writing: Promise<unknown> = Promise.resolve(), failed: unknown
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return
      writing = writing.then(async () => { if (failed === undefined) await services.call('video.write', { id, data: new Uint8Array(await data.arrayBuffer()) }) })
        .catch((e: unknown) => { if (failed === undefined) { failed = e; void stopRecording() } })
    }
    const stopped = new Promise<void>((r) => { recorder.onstop = () => { r() } })
    recorder.onerror = () => { failed ??= new Error('The video could not be encoded'); void stopRecording() }
    end = async () => {
      clearInterval(timer); off()
      if (recorder.state !== 'inactive') recorder.stop()
      await stopped
      stream.getTracks().forEach((t) => { t.stop() })
      await writing
      await services.call('video.close', { id, keep: true })
      if (failed !== undefined) throw failed
      toast({ key: 'recording', title: 'The HUD was recorded', text: fileName(path), action: { label: 'Open Folder', run: () => { show(path) } } })
    }
    // a second at a time, so that a crash loses no more
    recorder.start(1000)
    useRecording.setState({ path })
  } catch (e) {
    if (file) await services.call('video.close', { id: file.id, keep: false }).catch(() => {})
    useRecording.setState({ state: 'off', path: '' })
    void showError('The recording didn’t start', e)
  }
}
export async function stopRecording(): Promise<void> {
  const ending = end
  if (!ending) return
  end = null
  useRecording.setState({ state: 'ending' })
  try { await ending() } catch (e) { void showError('The recording ended early', e) } finally { useRecording.setState({ state: 'off', path: '' }) }
}

/** The picture now, in its own size and without marks, into the log folder. */
export async function snapshot(channel: VideoChannel): Promise<void> {
  const p = player(channel).picture
  if (!p) return
  try {
    const canvas = new OffscreenCanvas(p.width, p.height)
    canvas.getContext('2d')!.drawImage(p.image, 0, 0)
    const data = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
    const { id, path } = await services.call('video.create', { extension: 'png' })
    await services.call('video.write', { id, data })
    await services.call('video.close', { id, keep: true })
    toast({ key: 'snapshot', title: 'The picture was saved', text: fileName(path), action: { label: 'Open Folder', run: () => { show(path) } } })
  } catch (e) { void showError('The picture wasn’t saved', e) }
}
