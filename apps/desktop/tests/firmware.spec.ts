/** Install Firmware, Security and the firmware tools. Without a board: uploads are tested against simulated ones in packages/services/test/firmware.test.ts. */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { listSerialPorts } from '@tpn/transports'
import type { ElectronApplication, Page } from '@playwright/test'
import { apj, arduImage, noise } from '../../../packages/core/test/firmware/image.ts'
import { expect, openSetup, resize, shot, test, SMOKE } from './app.ts'

const entry = (type: string, release: string, version: string, platform = 'CubeOrangePlus', board_id = 1063) => ({
  'mav-type': type, 'mav-firmware-version-type': release, 'mav-firmware-version': version, platform, board_id, format: 'apj', USBID: ['0x2dae/0x1058'], bootloader_str: [`${platform}-BL`],
  url: `https://firmware.ardupilot.org/${type}/${release}/${platform}/${type.toLowerCase()}.apj`,
})
const types = ['Copter', 'FIXED_WING', 'HELICOPTER', 'GROUND_ROVER', 'SUBMARINE', 'ANTENNA_TRACKER']
const firmware = [...types.flatMap((t) => ['CubeOrangePlus', 'Pixhawk1'].map((p, i) => entry(t, 'OFFICIAL', '4.7.3', p, i ? 9 : 1063))), entry('Copter', 'BETA', '4.8.0'), ...types.map((t) => entry(t, 'DEV', '4.9.0'))]

/** The list as it is kept on disk: the tests are offline. */
async function seed(app: ElectronApplication): Promise<string> {
  const dir = join(await app.evaluate(({ app }) => app.getPath('documents')), 'TitanPlanner')
  await mkdir(join(dir, 'firmware'), { recursive: true })
  await writeFile(join(dir, 'firmware', 'manifest.json.gz'), gzipSync(JSON.stringify({ firmware })))
  return dir
}
const choose = (app: ElectronApplication, path: string) => app.evaluate(({ dialog }, path) => {
  dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
}, path)
async function setup(page: Page, title?: string) {
  await openSetup(page)
  if (title) await page.getByRole('button', { name: title, exact: true }).click()
}

test('shows the newest firmware of each release, and picks any build', async ({ started: { app, page } }) => {
  await seed(app)
  await setup(page)
  const copter = page.getByRole('button', { name: /^Copter,/ })
  await expect(copter).toHaveAccessibleName('Copter, V4.7.3 Official')
  await expect(page.getByRole('status')).toHaveText('Ready. A flight controller plugged in while this page is open shows here.')
  await shot(page, 'firmware-dark')
  await page.getByRole('radio', { name: 'Beta' }).click()
  await expect(copter).toHaveAccessibleName('Copter, V4.8.0 Beta')
  await expect(page.getByRole('button', { name: 'Plane, No beta version' })).toBeDisabled()
  await page.getByRole('radio', { name: 'Dev' }).click()
  await expect(page.getByText('Install at your own risk.')).toBeVisible()

  await page.getByRole('button', { name: 'Browse' }).click()
  const picker = page.getByRole('dialog', { name: 'Select Firmware' })
  await expect(picker.getByRole('row', { name: /Pixhawk1/ })).toHaveCount(6)
  const platform = picker.getByRole('combobox', { name: 'Platform' })
  await platform.fill('Pixhawk1')
  await platform.press('Enter')
  await expect(picker.getByRole('row', { name: /CubeOrangePlus/ })).toHaveCount(0)
  await expect(picker.getByRole('button', { name: 'Upload Firmware' })).toBeDisabled()
  await shot(page, 'firmware-picker')
  const type = picker.getByRole('combobox', { name: 'Vehicle Type' })
  await type.fill('SUBMARINE')
  await type.press('Enter')
  await expect(picker.getByRole('button', { name: 'Upload Firmware' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await shot(page, 'firmware-light')
  await resize(page, 820, 700)
  await shot(page, 'firmware-narrow')
})

test('asks before it uploads a file, waits for a board, and can be stopped', SMOKE, async ({ started: { app, page } }) => {
  // it would ask a device that is plugged into this computer whether it is a bootloader
  test.skip((await listSerialPorts()).some((p) => p.vendorId), 'a serial device is plugged in')
  const dir = await seed(app)
  const file = join(dir, 'arducopter.apj')
  await writeFile(file, apj(noise(4000)))
  await choose(app, file)
  await setup(page)
  await page.getByRole('button', { name: 'Load File' }).click()
  const question = page.getByRole('alertdialog')
  await expect(question).toContainText('upload arducopter.apj to the next board you plug in?')
  await expect(question).toContainText('It is for CubeOrangePlus, board type 1063, 4 KB.')
  await question.getByRole('button', { name: 'Upload' }).click()
  const job = page.getByRole('region', { name: 'Upload' })
  await expect(job).toContainText(/Plug the board in now\. \d+ s/)
  // another can't be started meanwhile
  await expect(page.getByRole('button', { name: 'Load File' })).toBeDisabled()
  await shot(page, 'firmware-waiting')
  await job.getByRole('button', { name: 'Cancel' }).click()
  await expect(job).toContainText('Canceled. Nothing on the board was changed.')
  await job.getByRole('button', { name: 'Close' }).click()

  await writeFile(file, '{"board_id":9,"image":"AAAA","image_size":100}')
  await page.getByRole('button', { name: 'Load File' }).click()
  await expect(page.getByRole('dialog').or(page.getByRole('alertdialog'))).toContainText('The firmware file is damaged')
})

test('creates a key and signs a firmware with it', async ({ started: { app, page } }) => {
  const dir = await seed(app)
  await setup(page, 'Security')
  await expect(page.getByRole('button', { name: 'Sign Firmware' })).toBeDisabled()
  await choose(app, dir)
  await page.getByRole('button', { name: 'Create Key' }).click()
  const name = page.getByRole('textbox', { name: 'Name of the key' })
  await name.fill('mine')
  await page.getByRole('dialog').getByRole('button', { name: 'Create Key' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('Protect your private key, if lost there is no method to get it back.')
  await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click()
  await expect(page.getByText(/^Using mine\.pem\. Its public key is /)).toBeVisible()
  const file = join(dir, 'arducopter.apj')
  await writeFile(file, apj(arduImage(true)))
  await choose(app, file)
  await page.getByRole('button', { name: 'Sign Firmware' }).click()
  await expect(page.getByText('Saved as arducopter-signed.apj, beside the file you picked.')).toBeVisible()
  expect(JSON.parse(await readFile(join(dir, 'arducopter-signed.apj'), 'utf8'))).toMatchObject({ signed_firmware: true, board_id: 1063 })
  await writeFile(file, apj(noise(500)))
  await page.getByRole('button', { name: 'Sign Firmware' }).click()
  await expect(page.getByText(/That file can't be used: It wasn't built with ArduPilot's secure boot options/)).toBeVisible()
  await shot(page, 'security')
})

test("has SETUP's hardware pages in TP's order, and Download All Firmware in Tools", async ({ started: { page } }) => {
  await setup(page)
  const of = ['RTK/GPS Inject', 'CubeID Update', 'Sik Radio', 'CAN GPS Order', 'DroneCAN/UAVCAN', 'Joystick', 'Camera Gimbal', 'Bluetooth Setup', 'Parachute', 'ESP8266 Setup', 'FFT Setup']
  const pages = page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button')
  await expect.poll(async () => (await pages.allTextContents()).filter((t) => of.includes(t))).toEqual(of)
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'TOOLS' }).click()
  await page.getByRole('button', { name: 'Download: Download All Firmware' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('The app is set to work offline.')
})
test('decodes device IDs from Tools', async ({ started: { page } }) => {
  await page.getByRole('button', { name: 'TOOLS' }).click()
  await page.getByRole('button', { name: 'Open: Decode Device IDs' }).click()
  await page.getByRole('textbox', { name: 'The ID, or several one to a line' }).fill('658953\n97539 what')
  const first = page.getByRole('region', { name: '658953' })
  await expect(first).toContainText('I2C 1, address 0x0E')
  await expect(first).toContainText('IST8310')
  await expect(page.getByRole('region', { name: '97539' })).toContainText('CAN 1, address Node 125')
  await expect(page.getByText('what is not a device ID.')).toBeVisible()
  await shot(page, 'device-ids')
})
