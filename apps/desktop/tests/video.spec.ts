import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer, type Socket } from 'node:net'
import type { Page } from '@playwright/test'
import { encodeV2, FrameParser } from '@tpn/core/mavlink/frame.ts'
import type { MavMessageName, MavMessages } from '@tpn/core/mavlink/generated/messages.ts'
import { addLink, closedPort, expect, resize, shot, test } from './app.ts'

const has = (program: string): boolean => { try { execFileSync(program, ['-version'], { stdio: 'ignore' }); return true } catch { return false } }
test.skip(!has('ffmpeg'), 'ffmpeg sends the test streams')

let page: Page
const senders: ChildProcess[] = []
const freePort = (): Promise<number> => new Promise((resolve) => { const s = createSocket('udp4'); s.bind(0, () => { const { port } = s.address(); s.close(() => { resolve(port) }) }) })
const send = (size: string, ...out: string[]): ChildProcess => {
  // its upper half is red on the left and blue on the right
  const f = spawn('ffmpeg', ['-v', 'error', '-re', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30,drawbox=w=iw/2:h=ih/2:color=red:t=fill,drawbox=x=iw/2:w=iw/2:h=ih/2:color=blue:t=fill`, ...out], { stdio: 'ignore' })
  senders.push(f)
  return f
}
const h264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-g', '30', '-pix_fmt', 'yuv420p']
const canvas = () => page.locator('canvas[data-video="hud"]')
/** the color at a place of the video's canvas, 0 to 1 */
const colorAt = (x: number, y: number) => canvas().evaluate((el, [x, y]) => {
  const c = el as HTMLCanvasElement
  const copy = new OffscreenCanvas(c.width, c.height), ctx = copy.getContext('2d')!
  ctx.drawImage(c, 0, 0)
  const [r = 0, , b = 0] = ctx.getImageData(Math.floor(c.width * x!), Math.floor(c.height * y!), 1, 1).data
  return r > 180 && b < 80 ? 'red' : b > 180 && r < 80 ? 'blue' : `${r} ${b}`
}, [x, y] as const)

// nothing on this computer's own ports begins by itself
test.use({ query: '', settings: { AutoConnect: '[]' } })
test.beforeEach(async ({ started }) => {
  page = started.page
  await page.getByRole('tab', { name: 'Video', exact: true }).click()
})
test.afterEach(() => { senders.splice(0).forEach((s) => s.kill('SIGKILL')) })

test('plays a UDP stream behind the HUD, with and without marks, records it and stops', async ({ started: { app, userData } }) => {
  const port = await freePort()
  const sender = send('1280x720', ...h264, '-f', 'rtp', `rtp://127.0.0.1:${port}`)
  await page.getByRole('radio', { name: 'RTSP stream' }).click()
  const status = page.locator('.vtab [role=status]').first()
  await expect(status).toHaveText('No video started')
  await page.getByLabel('The stream’s URL').fill(`udp://:${port}`)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(status).toContainText('Playing, 1280 by 720', { timeout: 15_000 })
  await expect.poll(() => colorAt(0.25, 0.3)).toBe('red')
  expect(await colorAt(0.75, 0.3)).toBe('blue')
  await shot(page, 'video')

  // the marks go and come back
  const marks = page.locator('.hud canvas').first()
  await page.keyboard.press('Alt+h')
  await expect(marks).toHaveCSS('opacity', '0')
  await page.getByRole('checkbox', { name: 'HUD overlay' }).check({ force: true })
  await expect(marks).not.toHaveCSS('opacity', '0')

  // a recording and a picture
  await page.getByRole('checkbox', { name: 'Record the HUD' }).check({ force: true })
  await expect(page.getByText('Recording to the log folder')).toBeVisible()
  await page.waitForTimeout(3000)
  await page.getByRole('checkbox', { name: 'Record the HUD' }).click({ force: true })
  await expect(page.getByText('The HUD was recorded')).toBeVisible()
  await app.evaluate(({ shell }) => { shell.showItemInFolder = (path) => { (globalThis as { shown?: string }).shown = path } })
  await page.getByRole('button', { name: 'Open Folder' }).last().click()
  await page.getByRole('button', { name: 'Save Picture' }).click()
  await expect(page.getByText('The picture was saved')).toBeVisible()
  const logs = (readdirSync(userData, { recursive: true }) as string[]).filter((f) => /\d{4}-\d\d-\d\d \d\d-\d\d-\d\d.*\.(mp4|webm|png)$/.test(f))
  expect(logs).toHaveLength(2)
  const film = join(userData, logs.find((f) => !f.endsWith('png'))!)
  expect(statSync(film).size).toBeGreaterThan(10_000)
  expect(await app.evaluate(() => (globalThis as { shown?: string }).shown)).toMatch(new RegExp(`${film.slice(-24).replaceAll('.', '[.]')}$`))
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames', '-of', 'csv=p=0', film]).toString().trim()
  console.log('recorded', film.slice(-24), probe)
  expect(probe).toMatch(/,1280,720,/)
  expect(Number(probe.split(',').at(-1))).toBeGreaterThan(50)

  // the sender goes away: said, with the last picture kept
  sender.kill('SIGKILL')
  await expect(status).toContainText(/no video for \d+ s/, { timeout: 10_000 })
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(status).toHaveText('No video started')
  await expect(canvas()).toHaveCount(0)
})

test('says what is wrong with an address, and plays MJPEG', async ({ started: _ }) => {
  await page.getByRole('radio', { name: 'MJPEG stream' }).click()
  const port = await freePort(), status = page.locator('.vtab [role=status]').first()
  await page.getByLabel('The stream’s URL').fill(`127.0.0.1:${port}/x`)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(status).toContainText('refuses the connection')
  await expect(page.getByLabel('The stream’s URL')).toHaveValue(`http://127.0.0.1:${port}/x`)
  send('640x360', '-c:v', 'mjpeg', '-f', 'mpjpeg', '-listen', '1', '-content_type', 'multipart/x-mixed-replace;boundary=ffmpeg', `http://127.0.0.1:${port}/x`)
  await expect(status).toContainText('Playing, 640 by 360', { timeout: 15_000 })
  await expect.poll(() => colorAt(0.25, 0.3)).toBe('red')
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(status).toHaveText('No video started')

  // the Tools window's VLC Stream, by an address typed there
  const other = await freePort()
  send('640x480', ...h264, '-f', 'rtp', `rtp://127.0.0.1:${other}`)
  await page.keyboard.press('ControlOrMeta+f')
  await page.getByRole('dialog', { name: 'Tools' }).getByRole('button', { name: /: VLC Stream$/ }).click()
  const ask = page.getByRole('dialog', { name: 'VLC Stream' })
  await ask.getByRole('textbox').fill(`udp://:${other}`)
  await ask.getByRole('button', { name: 'Play' }).click()
  await expect(ask).toHaveCount(0)
  await page.getByRole('dialog', { name: 'Tools' }).getByRole('button', { name: 'Close' }).click()
  await expect(status).toContainText('Playing, 640 by 480', { timeout: 15_000 })
  await expect.poll(() => colorAt(0.25, 0.3)).toBe('red')
})

// each picture has the time it was made in its top left corner, as 24 squares, black for 0 and white for 1
for (const [name, ...encoder] of [['baseline', ...h264], ['high', '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-bf', '0', '-g', '30', '-x264-params', 'rc-lookahead=0:sync-lookahead=0:sliced-threads=1', '-pix_fmt', 'yuv420p'],
  // this one leaves out whether its pictures are in order
  ...(process.platform === 'darwin' ? [['VideoToolbox', '-c:v', 'h264_videotoolbox', '-profile:v', 'high', '-bf', '0', '-realtime', '1', '-g', '30']] : [])] as [string, ...string[]][]) {
  test(`shows 1080p30 without delay: ${name}`, async ({ started: { app } }) => {
    const port = await freePort(), W = 1920, H = 1080
    const f = spawn('ffmpeg', ['-v', 'error', '-fflags', 'nobuffer', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', '30', '-i', '-', ...encoder, '-b:v', '8M', '-f', 'rtp', `rtp://127.0.0.1:${port}`], { stdio: ['pipe', 'ignore', 'ignore'] })
    senders.push(f)
    f.stdin.on('error', () => {})
    const picture = Buffer.alloc(W * H * 1.5, 128)
    for (let y = 40; y < H; y++) for (let x = 0; x < W; x++) picture[y * W + x] = (x * 7 + y * 13) & 255
    const feeding = setInterval(() => {
      const now = Date.now() % 2 ** 24
      for (let bit = 0; bit < 24; bit++) for (let y = 0; y < 40; y++) picture.fill((now >> bit) & 1 ? 235 : 16, y * W + bit * 80, y * W + bit * 80 + 80)
      if (f.stdin.writableLength === 0) f.stdin.write(Buffer.from(picture))
    }, 1000 / 30)
    try {
      await page.getByRole('radio', { name: 'RTSP stream' }).click()
      await page.getByLabel('The stream’s URL').fill(`udp://:${port}`)
      await page.getByRole('button', { name: 'Start', exact: true }).click()
      await expect(page.locator('.vtab [role=status]').first()).toContainText('1920 by 1080', { timeout: 15_000 })
      await page.waitForTimeout(1000)
      const used = () => app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ name: m.name ?? m.type, seconds: m.cpu.cumulativeCPUUsage ?? 0 })))
      const before = await used(), from = Date.now()
      const result = await canvas().evaluate(async (el) => {
        const c = el as HTMLCanvasElement, whole: number[] = [], own: number[] = [], reads: number[] = [], rest = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
        const middle = (a: number[]): number => a.sort((x, y) => x - y)[a.length >> 1]!
        const first = Number(c.dataset['shown']), from = performance.now()
        while (performance.now() - from < 4000) { await rest(40); own.push(Number(c.dataset['latency'])) }
        const fps = Math.round((Number(c.dataset['shown']) - first) / ((performance.now() - from) / 10000)) / 10
        const copy = new OffscreenCanvas(24, 1), ctx = copy.getContext('2d', { willReadFrequently: true })!
        for (let i = 0; i < 12; i++) {
          const last = c.dataset['shown']
          while (c.dataset['shown'] === last) await rest(1)
          const now = Date.now() % 2 ** 24
          ctx.drawImage(c, 0, c.height * 0.01, c.width, c.height * 0.01, 0, 0, 24, 1)
          const d = ctx.getImageData(0, 0, 24, 1).data
          reads.push(Date.now() % 2 ** 24 - now)
          let made = 0
          for (let bit = 0; bit < 24; bit++) if (d[bit * 4]! > 128) made += 2 ** bit
          whole.push(now - made)
          await rest(100)
        }
        return { fps, encodedAndShown: middle(whole), all: whole, received: middle(own), worst: own.at(-1)!, read: middle(reads) }
      })
      const seconds = (Date.now() - from) / 1000, cpu = (await used()).map((m, i) => `${m.name} ${((m.seconds - (before[i]?.seconds ?? 0)) / seconds * 100).toFixed(0)} %`)
      console.log(`1080p30 ${name}:`, JSON.stringify(result), 'of one core:', cpu.join(', '))
      expect(result.fps).toBeGreaterThan(24)
      // ours: from a picture's last packet to the screen. 138 ms before the decoder was told of the order
      expect(result.received).toBeLessThan(50)
      // VideoToolbox's encoder keeps pictures back itself
      if (name !== 'VideoToolbox') expect(result.encodedAndShown).toBeLessThan(150)
    } finally { clearInterval(feeding) }
  })
}

/** A copter with a camera (component 100) and a gimbal, over TCP: it accepts every command and keeps it. */
async function cameraVehicle(uri: string): Promise<{ port: number; commands: Record<string, number>[]; stop(): void }> {
  const sockets = new Set<Socket>(), commands: Record<string, number>[] = []
  let seq = 0
  const say = <N extends MavMessageName>(name: N, d: Partial<MavMessages[N]>, compid = 1): void => { const b = encodeV2(name, d, { sysid: 1, compid, seq: seq++ & 255 }); sockets.forEach((s) => s.write(b)) }
  const server = createServer((s) => {
    sockets.add(s)
    const parser = new FrameParser()
    s.on('error', () => undefined).on('close', () => sockets.delete(s)).on('data', (d: Buffer) => {
      for (const f of parser.push(d)) if (f.is('COMMAND_LONG') || f.is('COMMAND_INT')) {
        const c = f.data as unknown as Record<string, number>
        commands.push(c)
        say('COMMAND_ACK', { command: c['command']!, result: 0, target_system: f.sysid, target_component: f.compid }, c['target_component'] || 1)
      }
    })
  })
  const timer = setInterval(() => {
    say('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, mavlink_version: 3 })
    say('HEARTBEAT', { type: 30, autopilot: 8, mavlink_version: 3 }, 100)
    say('CAMERA_INFORMATION', { flags: 2 | 1 | 1024 | 2048 | 64, model_name: [...'Test Cam'].map((c) => c.charCodeAt(0)) as never }, 100)
    say('VIDEO_STREAM_INFORMATION', { stream_id: 1, count: 1, type: 1, encoding: 1, name: 'Nose', uri }, 100)
    say('CAMERA_FOV_STATUS', { lat_camera: 47e7, lon_camera: 8e7, alt_camera: 200_000, lat_image: 47.0009e7, lon_image: 8e7, alt_image: 100_000, q: [1, 0, 0, 0], hfov: 60, vfov: 40 }, 100)
    say('GIMBAL_MANAGER_INFORMATION', { gimbal_device_id: 1, cap_flags: 0x3ffff })
    say('GIMBAL_DEVICE_ATTITUDE_STATUS', { gimbal_device_id: 1, q: [1, 0, 0, 0] })
  }, 250)
  const port = await closedPort()
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
  return { port, commands, stop: () => { clearInterval(timer); sockets.forEach((s) => s.destroy()); server.close() } }
}

test('the gimbal’s video plays the camera’s stream and commands by key, mouse and menu', async ({ started: _ }) => {
  const udp = await freePort(), v = await cameraVehicle(String(udp))
  const of = (command: number) => v.commands.filter((c) => c['command'] === command)
  try {
    send('640x360', ...h264, '-f', 'rtp', `rtp://127.0.0.1:${udp}`)
    await page.locator('.top .chip.conn').click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await addLink(page, 'TCP', `127.0.0.1:${v.port}`)
    await expect(page.locator('.lcard').getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('progressbar', { name: /^Connecting to/ })).toHaveCount(0, { timeout: 20_000 })
    await page.locator('.top .chip.conn').click()

    const map = page.locator('.mapstage')
    await map.click({ button: 'right', position: { x: 300, y: 200 } })
    await page.getByRole('menuitem', { name: 'Camera/Gimbal' }).click()
    await page.getByRole('menuitem', { name: 'Video Full Sized' }).click()
    const video = page.getByRole('application', { name: 'Gimbal video' })
    await expect(video.locator('canvas')).toHaveAttribute('data-shown', /\d/, { timeout: 15_000 })
    // opening it moved nothing
    expect(of(1000)).toHaveLength(0)

    await video.focus()
    await page.keyboard.down('w')
    await expect.poll(() => of(1000).at(-1)).toMatchObject({ param3: 5, param4: 0 })
    await page.keyboard.up('w')
    await expect.poll(() => of(1000).at(-1)).toMatchObject({ param3: 0, param4: 0 })
    await page.keyboard.press('Alt+f')
    await expect.poll(() => of(2000)).toHaveLength(1)
    expect(of(2000)[0]).toMatchObject({ target_component: 100, param3: 1 })
    await expect(video.getByRole('status')).toHaveText('Take Picture: ACCEPTED')

    const box = (await video.boundingBox())!, middle = { x: box.width / 2, y: box.height / 2 }
    const before = of(1000).length
    await video.click({ position: { x: middle.x + box.width / 8, y: middle.y } })
    await expect.poll(() => of(1000).length).toBe(before + 1)
    expect(of(1000).at(-1)!['param2']).toBeGreaterThan(3)
    await video.click({ position: middle, modifiers: ['ControlOrMeta'] })
    await expect.poll(() => of(195)).toHaveLength(1)
    expect(Math.abs(of(195)[0]!['x']! - 470009000)).toBeLessThan(3)
    await page.keyboard.down('Alt')
    await page.mouse.move(box.x + middle.x - 60, box.y + middle.y - 40)
    await page.mouse.down()
    await page.mouse.move(box.x + middle.x + 60, box.y + middle.y + 40, { steps: 4 })
    await page.mouse.up()
    await page.keyboard.up('Alt')
    await expect.poll(() => of(2005)).toHaveLength(1)
    await shot(page, 'gimbal')

    await video.click({ button: 'right', position: middle })
    await page.getByRole('menuitem', { name: 'Point Down' }).click()
    await expect.poll(() => of(1000).at(-1)).toMatchObject({ param1: -90, param2: 0 })
    await video.click({ button: 'right', position: middle })
    await page.getByRole('menuitem', { name: 'Shortcuts' }).click()
    const keys = page.getByRole('dialog', { name: 'Gimbal Shortcuts' })
    await keys.getByRole('button', { name: /^Retract: / }).click()
    await page.keyboard.press('r')
    await expect(keys.getByRole('button', { name: 'Retract: R' })).toBeVisible()
    await shot(page, 'gimbal-shortcuts')
    await keys.getByRole('button', { name: 'Save' }).click()
    await video.focus()
    await page.keyboard.press('r')
    await expect.poll(() => of(1000).at(-1)!['param5']).toBe(1)

    await video.click({ button: 'right', position: middle })
    await page.getByRole('menuitem', { name: 'Swap with map' }).click()
    await expect(page.locator('.mapstage.mini')).toBeVisible()
    await shot(page, 'gimbal-mini')
    // Ctrl+Z: TP's six questions to component 100
    await page.locator('.top').click({ position: { x: 500, y: 10 } })
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => of(2502)).toHaveLength(1)
  } finally { v.stop() }
})

test('H.265 plays, and a pipeline runs in GStreamer', async ({ started: _ }) => {
  const port = await freePort(), status = page.locator('.vtab [role=status]').first()
  send('640x360', '-c:v', 'libx265', '-preset', 'ultrafast', '-tune', 'zerolatency', '-x265-params', 'keyint=30:log-level=none', '-pix_fmt', 'yuv420p', '-f', 'rtp', `rtp://127.0.0.1:${port}`)
  await page.getByRole('radio', { name: 'RTSP stream' }).click()
  await page.getByLabel('The stream’s URL').fill(`udp://:${port}`)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(status).toContainText('Playing, 640 by 360', { timeout: 15_000 })
  await expect.poll(() => colorAt(0.25, 0.3)).toBe('red')
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await page.getByRole('radio', { name: 'GStreamer pipeline' }).click()
  await expect(page.getByText(/^GStreamer (\d|isn’t installed)/)).toBeVisible({ timeout: 20_000 })
  test.skip(await page.getByText('isn’t installed').isVisible(), 'GStreamer isn’t installed')
  await page.getByRole('textbox', { name: 'GStreamer pipeline' }).fill('videotestsrc is-live=true pattern=red ! video/x-raw,width=320,height=240 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(status).toContainText('Playing, 320 by 240', { timeout: 15_000 })
  await expect.poll(() => colorAt(0.25, 0.3)).toBe('red')
})

test('draws a log’s HUD over a film', async ({ started: { userData } }) => {
  const film = join(userData, 'flight.mp4'), log = join(userData, 'flight.tlog')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:size=640x360:rate=30', '-t', '2', '-pix_fmt', 'yuv420p', film])
  const records: Buffer[] = [], start = Date.now() - 60_000
  for (let i = 0; i < 100; i++) {
    const stamp = Buffer.alloc(8)
    stamp.writeBigUInt64BE(BigInt(start + i * 100) * 1000n)
    records.push(stamp, Buffer.from(encodeV2(i % 5 ? 'ATTITUDE' : 'HEARTBEAT', i % 5 ? { roll: 0.5, pitch: 0, yaw: 1 } : { type: 2, autopilot: 3, base_mode: 209, mavlink_version: 3 }, { sysid: 1, compid: 1, seq: i })))
  }
  writeFileSync(log, Buffer.concat(records))
  await page.keyboard.press('ControlOrMeta+f')
  await page.getByRole('button', { name: /OSD Video/ }).first().click()
  const dialog = page.getByRole('dialog', { name: 'OSD Video' })
  await dialog.getByLabel('Browse Video').setInputFiles(film)
  await dialog.getByLabel('Browse Tlog').setInputFiles(log)
  await expect(dialog).toContainText('0:02')
  await dialog.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByText('The HUD is on the film')).toBeVisible({ timeout: 15_000 })
  await shot(page, 'osd-video')
  const made = (readdirSync(userData, { recursive: true }) as string[]).find((f) => f.includes('flight-overlay'))!
  expect(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-count_frames', '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'csv=p=0', join(userData, made)]).toString()).toMatch(/^640,360,[4-7]\d/)
})

test.describe('a capture device', () => {
  test.use({ args: ['--use-fake-device-for-media-stream'] })
  test('is listed with its formats, plays, and is remembered; light and narrow look right', async ({ started: _ }) => {
    const status = page.locator('.vtab [role=status]').first()
    await page.getByRole('radio', { name: 'Capture device' }).click()
    await expect(page.locator('.vtab')).toContainText(/fake_device_0/, { timeout: 15_000 })
    await expect(page.locator('.vtab')).toContainText(/\d+ x \d+ {1,2}\d+\.\d\d fps/)
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(status).toContainText(/fake_device_0.*Playing, \d+ by \d+/, { timeout: 15_000 })
    await expect.poll(async () => Number(await canvas().getAttribute('data-shown'))).toBeGreaterThan(20)
    await page.getByRole('button', { name: 'Use the light theme' }).click()
    await resize(page, 1000, 700)
    await shot(page, 'video-light-narrow')
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(status).toHaveText('No video started')
    await page.reload()
    await page.getByRole('tab', { name: 'Video', exact: true }).click()
    await expect(page.getByRole('radio', { name: 'Capture device' })).toBeChecked()
  })
})

test.describe('with Recon’s HUD', () => {
  test.use({ query: 'fake=1', settings: { AutoConnect: '[]', ui_theme_id: 'recon' } })
  test('the picture is behind its marks, and its horizon and ladder stay', async () => {
    const drawn = () => page.locator('.hud canvas').first().evaluate((el) => {
      const c = el as HTMLCanvasElement, { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      // how much of it is drawn on, all over and between the ladder's edges at the height of the horizon
      const share = (left: number, right: number, top: number, bottom: number) => {
        let on = 0, all = 0
        for (let y = Math.floor(top * c.height); y < bottom * c.height; y++) for (let x = Math.floor(left * c.width); x < right * c.width; x++, all++) if (data[(y * c.width + x) * 4 + 3]! > 200) on++
        return on / all
      }
      return { all: share(0, 1, 0, 1), attitude: share(0.2, 0.42, 0.2, 0.75) }
    })
    // but for half a pixel at an edge
    expect((await drawn()).all).toBeGreaterThan(0.99)
    const port = await freePort()
    send('1280x720', ...h264, '-f', 'rtp', `rtp://127.0.0.1:${port}`)
    await page.getByRole('radio', { name: 'RTSP stream' }).click()
    await page.getByLabel('The stream’s URL').fill(`udp://:${port}`)
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await expect.poll(() => colorAt(0.25, 0.3), { timeout: 15_000 }).toBe('red')
    await expect.poll(async () => (await drawn()).all).toBeLessThan(0.1)
    expect((await drawn()).attitude).toBeGreaterThan(0.002)
    await shot(page, 'video-recon')
  })
})
