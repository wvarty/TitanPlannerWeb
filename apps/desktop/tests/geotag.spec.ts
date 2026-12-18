/** Geotag Photos on real files: a made-up flight, from its log to the photos' copies. */
import { readdirSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readPhoto } from '../../../packages/core/src/geotag/exif.ts'
import { expect, resize, shot, test } from './app.ts'

const LAT = -35.36
const log = [
  'FMT, 128, 89, FMT, BBnNZ, Type,Length,Name,Format,Columns', 'FMT, 129, 50, GPS, QBIHBcLLef, TimeUS,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd',
  'FMT, 131, 50, CAM, QIHLLeeeccC, TimeUS,GPSTime,GPSWeek,Lat,Lng,Alt,RelAlt,GPSAlt,Roll,Pitch,Yaw',
  ...Array.from({ length: 12 }, (_, i) => `GPS, ${(i + 1) * 1e6}, 4, ${1e8 + i * 1000}, 2300, 12, 0.8, ${(LAT + i * 2e-4).toFixed(7)}, 149.1, 600, 10`),
  ...[2, 5, 8].map((i) => `CAM, ${(i + 1) * 1e6 + 100}, ${1e8 + i * 1000}, 2300, ${(LAT + i * 2e-4).toFixed(7)}, 149.1, 600, 80, 601, 0, 0, 20`),
].join('\n') + '\n'

test('photos are matched with a log, looked at and tagged', async ({ started: { app, page, userData } }) => {
  const folder = join(userData, 'photos')
  await mkdir(folder)
  await writeFile(join(folder, 'flight.log'), log)
  const jpeg = Buffer.from(await app.evaluate(({ nativeImage }) => nativeImage.createFromBitmap(Buffer.alloc(400 * 300 * 4, 150), { width: 400, height: 300 }).toJPEG(80).toString('base64')), 'base64')
  for (const n of [1, 2, 3]) await writeFile(join(folder, `IMG_${n}.JPG`), jpeg)
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = ((_w: unknown, o: Electron.OpenDialogOptions) => Promise.resolve({ canceled: false, filePaths: [o.properties?.includes('openDirectory') ? f : `${f}/flight.log`] })) as never
  }, folder)

  await page.getByRole('button', { name: 'TOOLS', exact: true }).click()
  await page.getByRole('listitem').filter({ hasText: 'Geotag Photos' }).or(page.locator('.row, .kv, .tool').filter({ hasText: 'Geotag Photos' })).first().getByRole('button').click()
  const window = page.getByRole('dialog', { name: 'Geotag Photos' })
  const output = window.getByRole('log', { name: 'Output' })
  await window.getByRole('button', { name: 'Match Photos' }).click()
  await expect(output).toContainText('Choose the flight’s log and the folder its photos are in first.')
  await expect(window.getByRole('button', { name: 'Tag Photos' })).toBeDisabled()

  await window.getByRole('button', { name: 'Browse for Flight log' }).click()
  await window.getByRole('button', { name: 'Browse for Photos' }).click()
  await expect(output).toContainText('3 photos in ')
  await window.getByRole('button', { name: 'Match Photos' }).click()
  await expect(output).toContainText('3 of 3 photos matched')
  await window.getByRole('button', { name: 'Next photo' }).click()
  await expect(window.getByRole('img', { name: 'IMG_1.JPG' })).toBeVisible()
  await shot(page, 'geotag')
  await window.getByRole('button', { name: 'Tag Photos' }).click()
  await expect(output).toContainText('The photos are tagged: they are in ')
  expect(readdirSync(join(folder, 'geotagged')).sort()).toEqual(['IMG_1.JPG', 'IMG_2.JPG', 'IMG_3.JPG'])
  const gps = readPhoto(readFileSync(join(folder, 'geotagged', 'IMG_2.JPG'))).gps!
  expect(gps.lat).toBeCloseTo(LAT + 5 * 2e-4, 6)
  expect(gps.alt).toBeCloseTo(600, 1)

  // another way to match: what was found no longer holds
  await window.getByRole('combobox', { name: 'By' }).click()
  await page.getByRole('option', { name: 'Time of day' }).click()
  await expect(window.getByRole('button', { name: 'Tag Photos' })).toBeDisabled()
  await expect(window.getByRole('spinbutton', { name: 'Time offset' })).toBeVisible()
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await resize(page, 900, 700)
  await shot(page, 'geotag-light-narrow')
})
