/** Each command of the Actions tab's list and of the map's menu, pressed in the app; a second ground station on the vehicle sees what came of it. */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { actions, actionLabel } from '../../../packages/ui/src/fly/actions/actions.ts'
import { MAV_CMD } from '../../../packages/core/src/mavlink/generated/enums.ts'
import { distanceOf } from '../../../packages/core/src/mission/geodesy.ts'
import { Bench } from '../test/bench.ts'
import { arm, chooseMode, connect, expect, test } from './sitl.ts'

// a camera and a gimbal worked by servos; it stays armed on the ground
test.use({ vehicle: { vehicle: 'copter', speedup: 5, params: { DISARM_DELAY: 0, CAM1_TYPE: 1, MNT1_TYPE: 1, SERVO9_FUNCTION: 10, SERVO10_FUNCTION: 7, SERVO11_FUNCTION: 6 } } })
const home = { lat: -35.363261, lng: 149.16523 }
const item = (command: number, north: number, alt: number, p1 = 0) => ({ command, frame: 3, p1, p2: 0, p3: 0, p4: 0, lat: north ? home.lat + north : 0, lng: north ? home.lng : 0, alt })
const mission = [{ ...item(MAV_CMD.WAYPOINT, 0, 584), frame: 0, ...home }, item(MAV_CMD.TAKEOFF, 0, 20), item(MAV_CMD.WAYPOINT, 0.0006, 20), item(MAV_CMD.JUMP_TAG, 0, 0, 7), item(MAV_CMD.WAYPOINT, 0.0012, 20), item(MAV_CMD.WAYPOINT, 0.0018, 20)]

test('each command of the list, and each of the map\'s menu', async ({ page, sitl, started }) => {
  test.setTimeout(400_000)
  // the ground's height, as of a downloaded SRTM cell: 1201 by 1201 points at 584 m
  const srtm = join(started.userData, 'TitanPlanner', 'srtm')
  await mkdir(srtm, { recursive: true })
  await writeFile(join(srtm, 'S36E149.hgt'), Buffer.alloc(1201 * 1201 * 2, Buffer.from([584 >> 8, 584 & 0xff])))
  const b = new Bench()
  try {
    await connect(page, sitl)
    await expect(page.getByRole('button', { name: /above home/ })).toBeVisible({ timeout: 60_000 })
    await b.connect(sitl.port + 2)
    const here = () => ({ lat: Number(b.state.lat), lng: Number(b.state.lng), alt: 0 })
    const said = (text: RegExp) => b.until(String(text), async () => (await b.messages()).some((m) => text.test(m)), 15_000)
    const map = page.getByRole('application', { name: 'Map' })
    const menu = async (at: [number, number], ...names: string[]) => {
      const box = (await map.boundingBox())!
      await map.click({ button: 'right', position: { x: box.width * at[0], y: box.height * at[1] } })
      for (const name of names) await page.getByRole('menuitem', { name, exact: name !== 'Fly To Here' }).first().click()
    }
    const type = async (text: string) => {
      const d = page.getByRole('dialog').or(page.getByRole('alertdialog')).last()
      await d.getByRole('textbox').first().fill(text)
      await page.keyboard.press('Enter')
      await expect(d).toHaveCount(0)
    }

    await chooseMode(page, 'Guided')
    await arm(page)
    await menu([0.5, 0.5], 'Takeoff')
    await type('20')
    await b.until('it is up', () => Number(b.state.alt) > 18, 60_000)

    await page.getByRole('button', { name: 'Follow', exact: true }).click()
    await menu([0.5, 0.5], 'Fly To Coords')
    await type(`${home.lat + 0.0003};${home.lng};25`)
    await b.until('it is at the coordinates', () => distanceOf(here(), { lat: home.lat + 0.0003, lng: home.lng }) < 3 && Math.abs(Number(b.state.alt) - 25) < 1)
    await menu([0.5, 0.5], 'Fly To Here Alt')
    await type('32')
    await b.until('it has the new height, in the same place', () => Math.abs(Number(b.state.alt) - 32) < 1 && distanceOf(here(), { lat: home.lat + 0.0003, lng: home.lng }) < 3)
    const was = here()
    await menu([0.6, 0.45], 'Fly To Here')
    await b.until('it flew there', () => distanceOf(here(), was) > 3)

    await menu([0.7, 0.5], 'Camera/Gimbal', 'Point Here')
    await type('0')
    await b.until('the gimbal looks down at it', () => Number(b.state.ch10out) !== 0 && Number(b.state.ch10out) !== 1500)
    const tilt = Number(b.state.ch10out)
    await menu([0.5, 0.5], 'Camera/Gimbal', 'Point At Coords')
    await type(`${home.lat + 0.002};${home.lng};600`)
    await b.until('it looks elsewhere', () => Math.abs(Number(b.state.ch10out) - tilt) > 10)
    await b.client.call('inspector.watch', { vehicle: b.key, names: ['CAMERA_FEEDBACK'], hz: 10, watcher: 'test' })
    let pictures = 0
    b.client.on('watched', (m) => { if (m.name === 'CAMERA_FEEDBACK') pictures++ })
    await menu([0.5, 0.5], 'Camera/Gimbal', 'Trigger Now')
    await b.until('a picture was taken', () => pictures > 0, 10_000)

    // a mission from the other station: this one reads it on its own screen
    await b.client.call('mission.write', { vehicle: b.key, type: 0, items: mission })
    await page.getByRole('button', { name: 'PLAN', exact: true }).click()
    await page.getByRole('button', { name: 'Read', exact: true }).click()
    await page.waitForTimeout(3000)
    await page.getByRole('button', { name: 'FLY', exact: true }).click()
    await menu([0.55, 0.5], 'Home', 'Set Home Here')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Set Home Here' }).click()
    await b.until('home moved', async () => distanceOf(await b.client.call('vehicle.getHome', { vehicle: b.key }), home) > 3)
    await menu([0.55, 0.5], 'Home', 'Set EKF Origin Here')

    await page.getByRole('button', { name: 'Waypoint 5', exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Go to Waypoint' }).click()
    await b.until('it flies to it in Auto', () => b.state.mode === 'Auto' && b.state.wpno === 5)
    await menu([0.5, 0.5], 'Jump To Tag')
    await type('7')
    await b.until('it goes on from the tag', () => b.state.wpno === 4)
    await said(/tag/i)

    await chooseMode(page, 'Land')
    await expect(page.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible({ timeout: 120_000 })
    await page.getByRole('tab', { name: 'Actions', exact: true }).click()
    const panel = page.getByRole('tabpanel', { name: 'Actions' })
    const told: Record<string, string> = {}
    // a restart ends the connection: last
    for (const a of [...actions.filter((a) => a.id !== 'Preflight_Reboot_Shutdown'), ...actions.filter((a) => a.id === 'Preflight_Reboot_Shutdown')]) {
      const name = actionLabel(a.id)
      await panel.getByRole('combobox', { name: 'Action', exact: true }).click()
      await page.getByRole('option', { name, exact: true }).click()
      await panel.getByRole('button', { name: 'Do Action' }).click()
      if (a.asks) await page.getByRole('alertdialog').getByRole('button', { name, exact: true }).click()
      const toast = page.locator('.toast').filter({ has: page.getByText(name, { exact: true }) }), refused = page.getByRole('dialog').or(page.getByRole('alertdialog')).filter({ hasText: /The vehicle/ })
      await expect(toast.or(refused).first()).toBeVisible({ timeout: 30_000 })
      told[a.id] = (await toast.or(refused).first().innerText()).replaceAll('\n', ' ')
      if (await refused.count()) await page.keyboard.press('Escape')
      if (a.id === 'Toggle_Safety_Switch') await b.until('its outputs are off', () => (b.state.sensors_enabled as { motor_control: boolean }).motor_control === false)
    }
    // it has no transponder, no engine, no card and no bootloader with mass storage, and says so; each other one it took
    const refusals: Record<string, string> = { ADSB_Out_Ident: 'FAILED', Engine_Start: 'UNSUPPORTED', Engine_Stop: 'UNSUPPORTED', Format_SD_Card: 'FAILED', Reboot_Mass_Storage: 'UNSUPPORTED' }
    for (const { id } of actions) expect(told[id], id).toContain(id in refusals ? `The vehicle refused it: ${refusals[id]}` : id === 'System_Time' ? 'Sent' : 'The vehicle accepted it')
    await said(/^High Latency disabled$/)
  } finally {
    await b.stop()
  }
})
