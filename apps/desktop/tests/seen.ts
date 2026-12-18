import type { Locator, Page } from '@playwright/test'

/** How many pixels of what is seen there have about this color. */
export async function pixels(page: Page, at: Locator, color: readonly [number, number, number], near = 24): Promise<number> {
  const picture = (await at.screenshot({ animations: 'disabled' })).toString('base64')
  return page.evaluate(async ([data, [r, g, b], off]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }))
    const c = new OffscreenCanvas(image.width, image.height).getContext('2d')!
    c.drawImage(image, 0, 0)
    const d = c.getImageData(0, 0, image.width, image.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - r) < off && Math.abs(d[i + 1]! - g) < off && Math.abs(d[i + 2]! - b) < off) n++
    return n
  }, [picture, color, near] as const)
}
/** A part's middle on each frame for so long (ms). */
export const path = (at: Locator, ms: number): Promise<{ x: number; y: number }[]> => at.evaluate((el, time) => new Promise<{ x: number; y: number }[]>((done) => {
  const seen: { x: number; y: number }[] = [], end = performance.now() + time
  requestAnimationFrame(function look(now) {
    const r = el.getBoundingClientRect()
    seen.push({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
    if (now < end) requestAnimationFrame(look)
    else done(seen)
  })
}), ms)
/** In the other theme, without a setting. */
export const theme = (page: Page, name: 'dark' | 'light') => page.evaluate((t) => { document.documentElement.dataset['theme'] = t }, name)
