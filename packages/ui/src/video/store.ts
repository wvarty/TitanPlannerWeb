/** What plays where, as the services tell it, and the settings of the video. TP Controls/FlightPlannerVideoOptions.cs */
import { create } from 'zustand'
import type { VideoChannel, VideoStatus } from '@tpn/core/api/services-video.ts'
import { autoSources, autoVideo } from '@tpn/core/camera/auto.ts'
import type { VideoSource } from '@tpn/core/camera/stream.ts'
import { services } from '../stores/clients.ts'
import { onSettings, readSetting, writeSetting } from '../stores/settings.ts'

const off = (channel: VideoChannel): VideoStatus => ({ channel, run: 0, state: 'off', name: '', source: null, width: 0, height: 0, quiet: 0, error: '' })
export const useVideo = create<Record<VideoChannel, VideoStatus>>(() => {
  const take = (s: VideoStatus): void => { useVideo.setState({ [s.channel]: s }) }
  services.on('videoStatus', take)
  services.onAttach(() => void services.call('video.status', {}).then((all) => { all.forEach(take) }, console.error))
  return { hud: off('hud'), gimbal: off('gimbal') }
})
export const startVideo = (channel: VideoChannel, source: VideoSource, name?: string): Promise<VideoStatus> => services.call('video.start', { channel, source, ...(name && { name }) })
export const stopVideo = (channel: VideoChannel): Promise<void> => services.call('video.stop', { channel })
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
