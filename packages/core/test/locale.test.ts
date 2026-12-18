/** What is the same on every computer: a Turkish one makes "file" of "FILE" with a dotless i, which broke log detection, KMZ files and modes by name. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { BinLog, bytesSource, openLog } from '../src/logs/index.ts'

const root = join(import.meta.dirname, '../../..')
it('no source changes the case of a name by the language of the computer', () => {
  const folders = [...readdirSync(join(root, 'packages')).map((p) => join(root, 'packages', p, 'src')), join(root, 'apps/desktop/src')]
  const wrong = folders.flatMap((f) => readdirSync(f, { recursive: true, encoding: 'utf8' }).filter((n) => /\.tsx?$/.test(n)).map((n) => join(f, n)))
    .filter((n) => /\.toLocale(Lower|Upper)Case\(/.test(readFileSync(n, 'utf8')))
  expect(wrong).toEqual([])
})
it('a .BIN is the binary log a .bin is', async () => {
  // the start of it was lost, so its name alone tells
  for (const name of ['FILE0001.BIN', 'file0001.bin']) expect(await openLog(bytesSource(new Uint8Array(64)), name)).toBeInstanceOf(BinLog)
})
