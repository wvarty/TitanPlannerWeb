import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { readWithSidecars } from '../src/main/files.ts'

let dir: string
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tgcs-files-'))
  for (const name of ['Field.shp', 'Field.DBF', 'field.prj', 'Field.shx', 'other.prj', 'a.waypoints']) await writeFile(join(dir, name), name)
})
afterAll(() => rm(dir, { recursive: true, force: true }))

it('brings what belongs to a shape file, whatever the case of its name', async () => {
  const names = async (...files: string[]) => (await readWithSidecars(files.map((f) => join(dir, f)))).map((f) => f.name)
  expect(await names('Field.shp')).toEqual(['Field.shp', expect.stringMatching(/Field.DBF|field.prj/), expect.stringMatching(/Field.DBF|field.prj/)])
  expect(await names('a.waypoints')).toEqual(['a.waypoints'])
  // one that was chosen too isn't there twice
  expect(await names('Field.shp', 'field.prj', 'Field.DBF')).toHaveLength(3)
  expect(new TextDecoder().decode((await readWithSidecars([join(dir, 'a.waypoints')]))[0]!.data)).toBe('a.waypoints')
})
