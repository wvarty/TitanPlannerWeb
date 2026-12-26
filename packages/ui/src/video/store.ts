/** What plays where, as the services tell it, and the settings of the video. TP Controls/FlightPlannerVideoOptions.cs */
import { create } from 'zustand'
import type { VideoChannel, VideoStatus } from '@tgcs/core/api/services-video.ts'
import { autoSources, autoVideo } from '@tgcs/core/camera/auto.ts'
import type { VideoSource } from '@tgcs/core/camera/stream.ts'
import { services } from '../stores/clients.ts'
import { fromLaptop, laptopVideo, useFromLaptop } from './feed.ts'
import { onSettings, readSetting, writeSetting } from '../stores/settings.ts'

const off = (channel: VideoChannel): VideoStatus => ({ channel, run: 0, state: 'off', name: '', source: null, width: 0, height: 0, quiet: 0, error: '' })
/** Each connection's runs are other ones, to a player too. */
let joined = 0
const RUNS = 1e6
function takeLaptop(s: VideoStatus): void {
  if (!fromLaptop()) return
  const run = joined * RUNS + s.run, before = useVideo.getState()[s.channel]
  // the size is what this device sees, not whether the laptop looks at it too
  const size = s.width || before.run !== run ? {} : { width: before.width, height: before.height }
  useVideo.setState({ [s.channel]: { ...s, ...size, run } })
}
/** Nothing that was seen before the connection went stays on the screen. */
export function lostLaptopVideo(): void {
  joined++
  useVideo.setState({ hud: { ...off('hud'), run: joined * RUNS }, gimbal: { ...off('gimbal'), run: joined * RUNS } })
}
export function leaveLaptopVideo(): void {
  if (!fromLaptop()) return
  lostLaptopVideo()
  useFromLaptop.setState({ on: false })
}
/** What this window's player found. Of the laptop's video it is this device's own affair: the laptop's goes on. */
export function reportVideo(channel: VideoChannel, run: number, r: { width?: number; height?: number; error?: string }): void {
  if (!fromLaptop()) return void services.call('video.report', { channel, run, ...r }).catch(console.error)
  const s = useVideo.getState()[channel]
  if (s.run === run) useVideo.setState({ [channel]: { ...s, ...r, state: r.error ? 'error' : 'playing' } })
}
const own = (): void => { if (fromLaptop()) throw new Error('This is done on the laptop.') }

export const useVideo = create<Record<VideoChannel, VideoStatus>>(() => {
  const take = (s: VideoStatus): void => { if (!fromLaptop()) useVideo.setState({ [s.channel]: s }) }
  services.on('videoStatus', take)
  const ask = (): void => void services.call('video.status', {}).then((all) => { all.forEach(take) }, console.error)
  services.onAttach(ask)
  useFromLaptop.subscribe(({ on }) => { if (!on) ask() })
  laptopVideo.on('videoStatus', takeLaptop)
  laptopVideo.onAttach(() => {
    lostLaptopVideo()
    useFromLaptop.setState({ on: true })
    void laptopVideo.call('video.status', {}).then((all) => { all.forEach(takeLaptop) }, () => undefined)
  })
  return { hud: off('hud'), gimbal: off('gimbal') }
})
export const startVideo = async (channel: VideoChannel, source: VideoSource, name?: string): Promise<VideoStatus> => (own(), services.call('video.start', { channel, source, ...(name && { name }) }))
export const stopVideo = async (channel: VideoChannel): Promise<void> => (own(), services.call('video.stop', { channel }))
/** There is a picture to look at. */
export const isShown = (s: VideoStatus): boolean => s.state === 'playing' && s.width > 0

export const OVERLAY = 'CHK_hudshow'
export const toggleOverlay = (): void => { writeSetting(OVERLAY, !readSetting(OVERLAY, true)) }

/** The main window: streams that begin by themselves, from TP's AutoConnect setting. */
export function followVideo(): void {
  let sent = ''
  const send = (): void => {
    const auto = autoSources(autoVideo(readSetting('AutoConnect', ''))), key = JSON.stringify(auto)
    if (key === sent) return
    sent = key
    services.call('video.auto', auto).catch((e: unknown) => { console.error('No video begins by itself', e) })
  }
  services.onAttach(() => { sent = ''; send() })
  let timer: number | undefined
  onSettings(() => { clearTimeout(timer); timer = window.setTimeout(send, 800) })
}
