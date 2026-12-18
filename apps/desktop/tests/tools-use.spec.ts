/** The tools of the groups Vehicle, Firmware & Hardware and Swarm, each used on a made-up vehicle: what it asks, sends and says. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { readDefaults } from '../../../packages/core/src/firmware/apj.ts'
import { apj, arduImage } from '../../../packages/core/test/firmware/image.ts'
import { expect, test } from './app.ts'

test.setTimeout(90_000)
const sent = (page: Page, name: string) => page.evaluate((n) => (globalThis as unknown as { fakeSent: [string, Record<string, unknown>][] }).fakeSent.filter(([c]) => c === n).map(([, p]) => p), name)
/** Sent last, as the command and its numbers. */
const command = async (page: Page) => {
  const p = (await sent(page, 'vehicle.command')).at(-1) as { command: number; params: number[] } | undefined
  return p && [p.command, ...p.params]
}
const openTools = async (page: Page) => {
  await page.getByRole('main', { name: 'FLY' }).waitFor()
  await page.keyboard.press('ControlOrMeta+f')
  const tools = page.getByRole('dialog', { name: 'Tools' })
  await expect(tools).toBeVisible()
  return (name: string) => tools.getByRole('button', { name: new RegExp(`: ${name}$`) }).click()
}
const answer = async (page: Page, title: string, button: string) => {
  await page.getByRole('alertdialog', { name: title }).getByRole('button', { name: button, exact: true }).click()
}
const told = async (page: Page, text: string | RegExp) => {
  await expect(page.getByRole('alertdialog')).toContainText(text)
  await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click()
}

test.describe('one quad', () => {
  test.use({ query: 'fake=1' })
  test('those of the vehicle ask first, then send what they say', async ({ started: { app, page, userData } }) => {
    const run = await openTools(page)
    // each is told no first: nothing is sent
    for (const [name, no] of [['Reboot Vehicle', 'Cancel'], ['Toggle Safety Switch', 'Cancel'], ['Force Accel Calibration', 'Cancel'], ['Force Compass Calibration', 'Cancel']] as const) {
      await run(name)
      await answer(page, name, no)
    }
    expect([await sent(page, 'vehicle.reboot'), await sent(page, 'vehicle.command')]).toEqual([[], []])
    await run('Reboot Vehicle')
    await answer(page, 'Reboot Vehicle', 'Reboot')
    await told(page, 'The autopilot restarts.')
    expect(await sent(page, 'vehicle.reboot')).toMatchObject([{ bootloader: false }])
    for (const [name, yes, params] of [
      ['Force Accel Calibration', 'Mark', [241, 0, 0, 0, 0, 76, 0, 0]], ['Force Compass Calibration', 'Mark', [241, 0, 76, 0, 0, 0, 0, 0]],
    ] as const) {
      await run(name)
      await answer(page, name, yes)
      await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click()
      expect(await command(page)).toEqual(params)
    }
    await run('Toggle Safety Switch')
    await page.getByRole('alertdialog').getByRole('button', { name: /^Turn it/ }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click()
    expect((await command(page))?.slice(0, 2)).toEqual([176, 128])

    await run('Set QNH')
    const qnh = page.getByRole('dialog', { name: 'Set QNH' })
    await qnh.getByRole('textbox').fill('1')
    await expect(qnh.getByText('A ground pressure is from 30000 to 120000 pascals.')).toBeVisible()
    await qnh.getByRole('textbox').fill('101325')
    await qnh.getByRole('button', { name: 'Set' }).click()
    await told(page, /_PRESS is 101325/)
    expect(await sent(page, 'params.write')).toMatchObject([{ values: [{ value: 101325 }] }])

    await run('Adjust Baro Height')
    const baro = page.getByRole('dialog', { name: 'Adjust Baro Height' })
    const shift = baro.getByRole('spinbutton', { name: 'Shift' }).or(baro.getByRole('textbox', { name: 'Shift' }))
    await shift.fill('10')
    await shift.press('Enter')
    await expect(baro.getByRole('status')).toHaveText('Shifted by 10 m')
    await baro.getByRole('button', { name: 'Put back' }).click()
    await expect(baro.getByRole('status')).toHaveText('As it was')
    expect((await sent(page, 'params.write')).slice(1).map((p) => (p as { values: { value: number }[] }).values[0]!.value)).toEqual([101436, 101325])
    await baro.getByRole('button', { name: 'Close' }).click()

    await run('Message Intervals')
    const rates = page.getByRole('dialog', { name: 'Message Intervals' })
    await expect(rates.getByTestId('rate')).toHaveText('It comes 10.0 times a second now')
    const hz = rates.getByRole('spinbutton', { name: 'Times a second' }).or(rates.getByRole('textbox', { name: 'Times a second' }))
    await hz.fill('5')
    await hz.press('Tab')
    await rates.getByRole('button', { name: 'Set', exact: true }).click()
    await expect.poll(() => command(page)).toEqual([511, 30, 200_000, 0, 0, 0, 0, 0])
    await rates.getByRole('button', { name: 'Close' }).click()

    const file = join(userData, 'back.param')
    await writeFile(file, 'BATT_CAPACITY,4321\nNOT_HERE,1\n')
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] }) }, file)
    await run('Restore Parameters')
    await expect(page.getByRole('alertdialog')).toContainText('Write the 2 parameters of back.param')
    await answer(page, 'Restore Parameters', 'Write Params')
    await told(page, /Set 1 params[\s\S]*Failed to set 1:[\s\S]*NOT_HERE/)
    expect((await sent(page, 'params.write')).flatMap((p) => (p as { values: object[] }).values)).toContainEqual({ name: 'BATT_CAPACITY', value: 4321 })
  })

  test('those of the firmware', async ({ started: { app, page, userData } }) => {
    const run = await openTools(page)
    await run('Bootloader Upgrade')
    await answer(page, 'Bootloader Upgrade', 'Upgrade')
    await answer(page, 'Bootloader Upgrade', 'Cancel')
    await run('DFU Mode')
    await answer(page, 'DFU Mode', 'Cancel')
    expect(await sent(page, 'vehicle.command')).toEqual([])
    await run('DFU Mode')
    await answer(page, 'DFU Mode', 'Restart in DFU mode')
    await told(page, 'The command was sent')
    expect(await command(page)).toEqual([246, 42, 24, 71, 99])
    await run('Bootloader Upgrade')
    await answer(page, 'Bootloader Upgrade', 'Upgrade')
    await answer(page, 'Bootloader Upgrade', 'Upgrade the bootloader')
    await expect.poll(() => command(page)).toEqual([42650, 0, 0, 0, 0, 290876])
    await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click()

    const firmware = join(userData, 'copter.apj'), params = join(userData, 'defaults.param')
    await writeFile(firmware, apj(arduImage(false)))
    await writeFile(params, 'RTL_ALT,3000\n')
    await app.evaluate(({ dialog }, paths) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [paths.shift()!] }) }, [firmware, params])
    await run('APJ Tool')
    const said = page.getByRole('alertdialog', { name: 'APJ Tool' })
    await expect(said).toContainText('The new APJ has been saved with the source APJ, as ')
    const made = /as (\S+\.apj)/.exec(await said.innerText())![1]!
    expect(made).not.toBe('copter.apj')
    expect(readDefaults(await readFile(join(userData, made), 'utf8'))).toContain('RTL_ALT,3000')
    await said.getByRole('button', { name: 'OK' }).click()

    await run('Decode Device IDs')
    const ids = page.getByRole('dialog', { name: 'Decode Device IDs' })
    // an IST8310 compass on the first I2C bus, at 0x0E, as docs of ArduPilot's AP_HAL Device.h make it up: bus type, bus, address, device type
    await ids.getByRole('textbox').fill(`${1 | (0 << 3) | (0x0e << 8) | (0x0a << 16)}\nnothing`)
    await expect(ids.getByRole('region').first()).toContainText(/I2C/)
    await expect(ids.getByRole('region').first()).toContainText('IST8310')
    await expect(ids.getByText('nothing is not a device ID.')).toBeVisible()
  })
})

test.describe('three vehicles', () => {
  test.use({ query: 'fake=3&quads' })
  test('Follow the Leader and Follow Swarm start by their button, and stop by it', async ({ started: { page } }) => {
    const run = await openTools(page)
    for (const [name, kind] of [['Follow the Leader', 'path'], ['Follow Swarm', 'waypoint']] as const) {
      await run(name)
      const w = page.getByRole('dialog', { name })
      const start = w.getByRole('button', { name: /^Start/ })
      await expect(start).toBeVisible()
      expect((await sent(page, 'swarm.run')).filter((p) => p['kind'] === kind)).toEqual([])
      if (kind === 'waypoint') {
        const choose = async (label: string, n: number) => {
          if (await start.isEnabled()) return
          await w.getByRole('combobox', { name: label }).click()
          await page.getByRole('option').nth(n).click()
        }
        await choose('Ground master', 0)
        await choose('Air master', 0)
      }
      await start.click()
      if (kind === 'waypoint') {
        // one of them flies; and it arms and takes off by itself
        await answer(page, name, 'Continue')
        await expect(page.getByRole('alertdialog')).toContainText('will be put in Guided, armed, and take off by themselves')
        await answer(page, name, 'Start')
      }
      await expect.poll(async () => (await sent(page, 'swarm.run')).filter((p) => p['kind'] === kind).length).toBe(1)
      await expect(w.getByText('Following the leader').first()).toBeVisible()
      await w.getByRole('button', { name: 'Stop', exact: true }).click()
      await expect(w.getByText('Stopped. Nothing more is sent.')).toBeVisible()
      await w.getByRole('button', { name: 'Close', exact: true }).click()
    }
  })
})
