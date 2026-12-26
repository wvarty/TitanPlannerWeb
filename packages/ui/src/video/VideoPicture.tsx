import { useEffect, useRef, type CSSProperties } from 'react'
import type { VideoChannel } from '@tgcs/core/api/services-video.ts'
import { player, type Picture } from './player.ts'
import { token } from '../theme/tokens.ts'

export type Fit = 'fill' | 'cover' | 'contain'
/** Where a picture of this size goes in a box, so that presses can be found on it as well. */
export function place(fit: Fit, boxWidth: number, boxHeight: number, width: number, height: number): { x: number; y: number; w: number; h: number } {
  if (fit === 'fill' || !width || !height) return { x: 0, y: 0, w: boxWidth, h: boxHeight }
  const k = (fit === 'cover' ? Math.max : Math.min)(boxWidth / width, boxHeight / height), w = width * k, h = height * k
  return { x: (boxWidth - w) / 2, y: (boxHeight - h) / 2, w, h }
}
/** The video of a channel, drawn as it comes: nothing is kept back, so that it shows what is now. */
export function VideoPicture({ channel, fit, style }: { channel: VideoChannel; fit: Fit; style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!, ctx = el.getContext('2d', { alpha: false, desynchronized: true })!, p = player(channel)
    const draw = (picture: Picture | null): void => {
      const dpr = window.devicePixelRatio || 1, w = Math.round(el.clientWidth * dpr), h = Math.round(el.clientHeight * dpr)
      if (!w || !h) return
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h }
      if (!picture) { ctx.clearRect(0, 0, w, h); return }
      const at = place(fit, w, h, picture.width, picture.height)
      if (fit === 'contain') { ctx.fillStyle = token('video.background'); ctx.fillRect(0, 0, w, h) }
      ctx.drawImage(picture.image, at.x, at.y, at.w, at.h)
      el.dataset['shown'] = String(p.shown)
      el.dataset['latency'] = String(p.latency)
    }
    const stop = p.listen(draw), sizes = new ResizeObserver(() => { draw(p.picture) })
    sizes.observe(el)
    return () => { stop(); sizes.disconnect() }
  }, [channel, fit])
  return <canvas ref={ref} data-video={channel} aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%', ...style }} />
}
