import type { VideoStatus } from '@tgcs/core/api/services-video.ts'

/**
 * How the video is, for the line across the top. TP UpdateStatus and PlayingState: nothing started, why nothing plays, what is
 * waited for, or the picture's size. Only a stream with pictures coming is `good`: one that went quiet, or is being tried again,
 * waits, whatever it was before.
 */
export function statusText(s: VideoStatus): { text: string; tone?: 'good' | 'caution' | 'bad' } {
  if (s.state === 'off') return { text: 'No video started' }
  if (s.state === 'error') return { text: s.error || 'The video stopped', tone: 'bad' }
  // there is a picture to look at: video/store.ts isShown
  if (s.state !== 'playing' || s.width <= 0) return { text: s.error ? `${s.name} · ${s.error} · trying again` : `${s.name} · connecting…`, tone: 'caution' }
  if (s.quiet) return { text: `${s.name} · no video for ${s.quiet} s`, tone: 'caution' }
  return { text: `${s.name} · ${s.width} × ${s.height}`, tone: 'good' }
}
