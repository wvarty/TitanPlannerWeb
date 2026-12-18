/** However the window goes while a motor test runs, the motors stop: seen over a second connection to the simulator. docs/parity/safety.md */
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication } from '@playwright/test'
import { encodeV2, FrameParser } from '../../../packages/core/src/mavlink/frame.ts'
import { launch } from './app.ts'
import { connect, expect, test } from './sitl.ts'

// as fast as the app's clock, or the test would end by itself
test.use({ vehicle: { vehicle: 'copter', speedup: 1 } })

/** The motors' outputs as the vehicle tells another ground station. */
async function watch(port: number) {
  const socket = createConnection(port, '127.0.0.1'), parser = new FrameParser(), out: number[] = []
  let seq = 0
  const send = (name: 'HEARTBEAT' | 'COMMAND_LONG', data: object) => socket.write(encodeV2(name, data as never, { seq: seq++ & 255, sysid: 250, compid: 190 }))
  socket.on('error', () => undefined)
  socket.on('data', (d) => {
    for (const f of parser.push(new Uint8Array(d))) {
      if (f.name !== 'SERVO_OUTPUT_RAW') continue
      const r = f.data as unknown as Record<string, number>
      out.splice(0, 4, ...[1, 2, 3, 4].map((n) => r[`servo${n}_raw`]!))
    }
  })
  await once(socket, 'connect')
  const ask = () => {
    send('HEARTBEAT', { type: 6, autopilot: 8, base_mode: 0, custom_mode: 0, system_status: 4, mavlink_version: 3 })
    send('COMMAND_LONG', { target_system: 1, target_component: 1, command: 511, confirmation: 0, param1: 36, param2: 100_000, param3: 0, param4: 0, param5: 0, param6: 0, param7: 0 })
  }
  ask()
  const timer = setInterval(ask, 1000)
  return { highest: () => (out.length ? Math.max(...out) : -1), close: () => {
    clearInterval(timer)
    socket.destroy()
  } }
}
const win = (app: ElectronApplication, how: 'close' | 'quit' | 'reload' | 'kill') => app.evaluate(({ app: a, BrowserWindow }, what) => {
  const w = BrowserWindow.getAllWindows()[0]!
  // after this answer is out
  setTimeout(() => {
    if (what === 'close') w.close()
    else if (what === 'quit') a.quit()
    else if (what === 'reload') w.webContents.reload()
    else process.kill(w.webContents.getOSProcessId(), 'SIGKILL')
  }, 50)
}, how)

for (const [what, how] of [['its window is closed', 'close'], ['the app is quit', 'quit'], ['the page is reloaded', 'reload'], ["the window's process is killed", 'kill']] as const) {
  test(`a motor test stops when ${what}`, async ({ sitl }) => {
    test.setTimeout(180_000)
    const userData = await mkdtemp(join(tmpdir(), 'tpn-e2e-'))
    await writeFile(join(userData, 'settings.json'), JSON.stringify({ offline: 'True', always_fullscreen: 'False', MainMaximised: 'Normal', MainWidth: '1440', MainHeight: '900' }))
    const { app, page, stop } = await launch(userData, '')
    const main = app.process()
    let seen: Awaited<ReturnType<typeof watch>> | undefined
    try {
      await connect(page, sitl)
      seen = await watch(sitl.port + 2)
      await expect.poll(() => seen!.highest(), { timeout: 30_000 }).toBeGreaterThan(0)
      await page.getByRole('button', { name: 'SETUP', exact: true }).click()
      await page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: 'Motor Setup', exact: true }).click()
      const view = page.getByRole('region', { name: 'Motor Setup', exact: true })
      await page.waitForTimeout(3000)
      const idle = seen.highest()
      await view.getByRole('switch').click()
      for (const [name, value] of [['Throttle', '15'], ['Duration', '120']] as const) {
        await view.getByRole('spinbutton', { name, exact: true }).fill(value)
        await view.getByRole('spinbutton', { name, exact: true }).press('Tab')
      }
      await view.getByRole('button', { name: 'Spin All' }).click()
      await expect.poll(() => seen!.highest(), { timeout: 15_000 }).toBeGreaterThan(idle + 50)
      // it would go on for two minutes
      await page.waitForTimeout(3000)
      expect(seen.highest()).toBeGreaterThan(idle + 50)
      const gone = Date.now()
      await win(app, how)
      await expect.poll(() => seen!.highest(), { timeout: 15_000, intervals: [100] }).toBeLessThanOrEqual(idle + 5)
      console.log(`${what}: stopped within ${Date.now() - gone} ms`)
      // and they stay so
      await new Promise((r) => setTimeout(r, 3000))
      expect(seen.highest()).toBeLessThanOrEqual(idle + 5)
      if (how === 'close' || how === 'quit') await expect.poll(() => main.exitCode, { timeout: 10_000 }).toBe(0)
    } finally {
      seen?.close()
      if (main.exitCode === null) await stop().catch(() => undefined)
      await rm(userData, { recursive: true, force: true })
    }
  })
}
