/** The mass plugin (TP Plugins/example14-mass.cs) on two simulated vehicles: its command reaches each, and nothing goes without a press. */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { TlogFile } from '../../../packages/core/src/link/tlog.ts'
import { startSitl } from '../../../packages/transports/test/sitl.ts'
import { connect, expect, test } from './sitl.ts'
import { addLink } from './app.ts'

test.setTimeout(300_000)
// the ports of upstream's example plugins are off until they are turned on: this one was, with what it may do
test.use({ settings: { PluginsAllowed: 'mass,vehicle.send' } })

// what the mass plugin can send: MAV_CMD DO_SET_MODE 176, COMPONENT_ARM_DISARM 400, NAV_TAKEOFF 22; SET_MODE; a guided item
const MASS = new Set([176, 400, 22])
async function sentLikeMass(dir: string): Promise<{ name: string; to: number; time: number }[]> {
  const out: { name: string; to: number; time: number }[] = []
  for (const f of (await readdir(dir, { recursive: true })).filter((n) => n.endsWith('.tlog'))) {
    const log = new TlogFile(new Uint8Array(await readFile(join(dir, f))))
    for (let at = 0, time = 0; ;) {
      const r = log.read(at, time)
      if (!r) break
      at = r.next
      time = r.time
      const fr = r.frame
      if (!fr || fr.sysid !== 255) continue
      const d = fr.data
      if (fr.name === 'SET_MODE' || ((fr.name === 'COMMAND_LONG' || fr.name === 'COMMAND_INT') && MASS.has(d.command as number)) || (fr.name.startsWith('MISSION_ITEM') && d.current === 2))
        out.push({ name: fr.name, to: d.target_system as number, time })
    }
  }
  return out
}

test('Mass > GUIDED: asked first, then each vehicle is told and answers; nothing before the press', async ({ page, sitl, started: { userData } }) => {
  const plane = await startSitl({ vehicle: 'plane', speedup: 5, params: { SYSID_THISMAV: 2, MAV_SYSID: 2 } })
  try {
    await connect(page, sitl)
    await page.getByRole('button', { name: /^Connection: / }).click()
    const panel = page.getByRole('complementary', { name: 'Connection' })
    await addLink(page, 'TCP', `127.0.0.1:${plane.port}`)
    await expect(page.locator('.chip.conn')).toContainText('of 2', { timeout: 60_000 })
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 120_000 })
    await page.getByRole('button', { name: /^Connection: / }).click()
    // the plugins run all along; give them time to do anything they would do on their own
    await page.waitForTimeout(15_000)
    const map = page.locator('.map canvas').first()
    await map.click({ button: 'right', position: { x: 200, y: 160 } })
    await page.getByRole('menuitem', { name: 'Mass', exact: true }).click()
    await page.getByRole('menuitem', { name: 'GUIDED', exact: true }).click()
    const ask = page.getByRole('alertdialog', { name: 'GUIDED' })
    await expect(ask).toContainText('GUIDED on all 2 vehicles that are connected?')
    // the question alone sends nothing
    await page.waitForTimeout(2000)
    const pressed = Date.now()
    await ask.getByRole('button', { name: 'GUIDED' }).click()
    // each vehicle's own answer, in a toast when both took it, in a message when one did not
    const answer = page.getByText(/1\/1: .*\s+2\/1: /)
    await expect(answer).toBeVisible({ timeout: 30_000 })
    const said = await answer.innerText()
    await page.screenshot({ path: test.info().outputPath('mass-guided.png') })
    // the app's own tlogs: what left before the press, and what after
    await expect.poll(async () => new Set((await sentLikeMass(userData)).filter((s) => s.time >= pressed - 1000).map((s) => s.to)).size, { timeout: 15_000 }).toBe(2)
    const sent = await sentLikeMass(userData)
    expect(sent.filter((s) => s.time < pressed - 1000)).toEqual([])
    expect(said).toMatch(/1\/1: .+/)
    expect(said).toMatch(/2\/1: .+/)
    await page.getByRole('button', { name: /^Connection: / }).click()
    for (const name of ['Fixed wing', 'Quadrotor']) {
      await panel.getByRole('region', { name }).getByRole('button', { name: 'Switch To' }).click()
      await expect(page.getByRole('button', { name: `Connection: ${name}` })).toBeVisible()
      await expect(page.getByRole('button', { name: /^Flight mode: Guided/i })).toBeVisible({ timeout: 15_000 })
    }
  } finally {
    await plane.stop()
  }
})
