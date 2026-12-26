/**
 * Makes every picture of the app's icon from resources/icon.svg: `node apps/desktop/scripts/icon.ts`. The programs' (Windows, macOS,
 * Linux), the README's, the browser app's and Android's. Drawn by this computer's Chrome, hidden; TGCS_CHROME as for the browser
 * app's tests.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const root = join(import.meta.dirname, '../../..'), resources = join(root, 'apps/desktop/resources')
const svg = readFileSync(join(resources, 'icon.svg'), 'utf8')
const executablePath = process.env['TGCS_CHROME']
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
const page = await browser.newPage()

/** The icon with a style of its own for its parts, in a page of that size; `box` is the svg's place there. */
async function draw(width: number, height: number, style = '', box = { x: 0, y: 0, size: width }, picture = svg): Promise<Buffer> {
  await page.setViewportSize({ width, height })
  await page.setContent(`<style>body{margin:0;overflow:hidden}svg{position:absolute;overflow:visible;left:${box.x}px;top:${box.y}px;width:${box.size}px;height:${box.size}px}${style}</style>${picture}`)
  return page.screenshot({ omitBackground: true })
}
/** Where a taskbar or a title bar has 32 px or less for it, the aircraft alone, larger and in the middle. */
const small = '#rings,#trail{display:none}#craft{transform:translate(512px,512px) scale(1.2) translate(-576px,-448px)}#edge stop{stop-opacity:.3}'
const square = (size: number) => draw(size, size, size <= 32 ? small : '')
/** As macOS has its own: 824 of 1024 px, with a shadow round it. */
const mac = (size: number) => draw(size, size, `${size <= 32 ? small : ''}svg{filter:drop-shadow(0 ${size * 0.012}px ${size * 0.012}px #0006)}`, { x: size * 0.0977, y: size * 0.0977, size: size * 0.8047 })

/** ICO: a folder of PNGs, which Windows reads at every size since Vista. */
function ico(pictures: { size: number; png: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * pictures.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pictures.length, 4)
  let at = head.length
  pictures.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i
    head.writeUInt8(size % 256, entry) // 0 is 256
    head.writeUInt8(size % 256, entry + 1)
    head.writeUInt16LE(1, entry + 4)
    head.writeUInt16LE(32, entry + 6)
    head.writeUInt32LE(png.length, entry + 8)
    head.writeUInt32LE(at, entry + 12)
    at += png.length
  })
  return Buffer.concat([head, ...pictures.map((p) => p.png)])
}
/** ICNS: PNGs, each after its type and length. The types are Apple's for a size, and for one at twice the pixels. */
function icns(pictures: { type: string; png: Buffer }[]): Buffer {
  const parts = pictures.map(({ type, png }) => {
    const head = Buffer.alloc(8)
    head.write(type, 'latin1')
    head.writeUInt32BE(png.length + 8, 4)
    return Buffer.concat([head, png])
  })
  const body = Buffer.concat(parts), head = Buffer.alloc(8)
  head.write('icns', 'latin1')
  head.writeUInt32BE(body.length + 8, 4)
  return Buffer.concat([head, body])
}


writeFileSync(join(resources, 'icon.png'), await square(1024))
// the README shows it 128 px wide: twice that, for a screen of two pixels to one
writeFileSync(join(root, '.github/icon.png'), await square(256))
writeFileSync(join(root, 'apps/web/public/icon.png'), await square(256))
const sizes: { size: number; png: Buffer }[] = []
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) sizes.push({ size, png: await square(size) })
writeFileSync(join(resources, 'icon.ico'), ico(sizes))
const apple: { type: string; png: Buffer }[] = []
for (const [type, size] of [['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]] as const) apple.push({ type, png: await mac(size) })
writeFileSync(join(resources, 'icon.icns'), icns(apple))

// Android: its launcher cuts the shape itself, out of the middle two thirds, and has the ground from drawable/ic_launcher_background.xml
const res = join(root, 'apps/mobile/android/app/src/main/res')
const bare = '#tile,#rim{display:none}#all{clip-path:none}'
/** smaller, for its nose and tail to be inside a circle */
const inCircle = '#craft,#trail,#rings{transform:translate(512px,512px) scale(.82) translate(-548px,-476px)}'
const dp = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
for (const [density, by] of Object.entries(dp)) {
  const to = (name: string) => join(res, `mipmap-${density}`, name), size = 48 * by, layer = 108 * by
  writeFileSync(to('ic_launcher.png'), await square(size))
  writeFileSync(to('ic_launcher_round.png'), await draw(size, size, `#shape rect{rx:512px}#rim{rx:507px}${inCircle}`))
  writeFileSync(to('ic_launcher_foreground.png'), await draw(layer, layer, bare + inCircle, { x: layer / 6, y: layer / 6, size: (layer * 2) / 3 }))
}
for (const folder of readdirSync(res).filter((d) => d.startsWith('drawable'))) {
  const file = join(res, folder, 'splash.png')
  let was: Buffer
  try { was = readFileSync(file) } catch { continue }
  // the size it has: a PNG's is at 16
  const width = was.readUInt32BE(16), height = was.readUInt32BE(20), size = Math.min(width, height) * 0.62
  writeFileSync(file, await draw(width, height, `${bare}body{background:#161617}`, { x: (width - size) / 2, y: (height - size) / 2, size }))
}
await browser.close()
