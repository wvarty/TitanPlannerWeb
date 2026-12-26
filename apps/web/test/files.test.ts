import { beforeEach, expect, test } from 'vitest'
import { mount, setRoot } from '../src/files.ts'
import { createWriteStream, existsSync } from '../src/shims/fs.ts'
import { appendFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from '../src/shims/fs-promises.ts'
import { once } from '../src/shims/events.ts'
import { asFolder, FakeFile, FakeFolder } from './storage.ts'

beforeEach(() => setRoot(asFolder(new FakeFolder())))

test('files are written, read, added to, moved and removed by path', async () => {
  await mkdir('/TitanPlanner/logs', { recursive: true })
  await writeFile('/TitanPlanner/logs/a.txt', 'one')
  await appendFile('/TitanPlanner/logs/a.txt', ' two')
  expect(await readFile('/TitanPlanner/logs/a.txt', 'utf8')).toBe('one two')
  expect((await stat('/TitanPlanner/logs/a.txt')).size).toBe(7)
  await rename('/TitanPlanner/logs/a.txt', '/TitanPlanner/b.txt')
  expect(await readdir('/TitanPlanner')).toEqual(['b.txt', 'logs'])
  await rm('/TitanPlanner', { recursive: true })
  await expect(stat('/TitanPlanner')).rejects.toMatchObject({ code: 'ENOENT' })
})

test('what is missing, or there already, is told as Node tells it', async () => {
  await expect(readFile('/none.txt')).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(writeFile('/no/such/folder.txt', '')).rejects.toMatchObject({ code: 'ENOENT' })
  await writeFile('/a', 'x')
  await expect(writeFile('/a', 'y', { flag: 'wx' })).rejects.toMatchObject({ code: 'EEXIST' })
  await rm('/none.txt', { force: true })
  await expect(rm('/none.txt')).rejects.toMatchObject({ code: 'ENOENT' })
})

test('a stream is readable once it has ended, and its name is taken from the start', async () => {
  const out = createWriteStream('/a.tlog')
  expect(existsSync('/a.tlog')).toBe(true)
  out.write(Uint8Array.of(1, 2))
  out.write(Uint8Array.of(3))
  out.end()
  // no wait for 'close': reading waits by itself
  expect([...(await readFile('/a.tlog') as Uint8Array)]).toEqual([1, 2, 3])
})

test('a stream that can not be written says so, also to who waits for it to drain', async () => {
  const out = createWriteStream('/no/such/folder/a.tlog')
  const errors: unknown[] = []
  out.on('error', (e: unknown) => errors.push(e))
  await expect(once(out, 'drain')).rejects.toMatchObject({ code: 'ENOENT' })
  out.write('x')
  await expect(once(out, 'drain')).rejects.toBeDefined()
  expect(errors.length).toBeGreaterThan(0)
})

test('a picked file has a path while the page is open; what is written beside it goes to the storage', async () => {
  const log = new FakeFile('flight.bin', Uint8Array.of(5, 6, 7))
  mount('p1', [['flight.bin', log as unknown as FileSystemFileHandle], ['dropped.bin', new File(['abc'], 'dropped.bin')]])
  expect([...(await readFile('/picked/p1/flight.bin') as Uint8Array)]).toEqual([5, 6, 7])
  expect(await readFile('/picked/p1/dropped.bin', 'utf8')).toBe('abc')
  await expect(writeFile('/picked/p1/dropped.bin', 'x')).rejects.toMatchObject({ code: 'EROFS' })
  await writeFile('/picked/p1/flight.kml', 'kml')
  expect(await readFile('/picked/p1/flight.kml', 'utf8')).toBe('kml')
  expect(await readdir('/picked/p1')).toEqual(['dropped.bin', 'flight.bin', 'flight.kml'])
  await expect(readFile('/picked/p2/flight.bin')).rejects.toMatchObject({ code: 'ENOENT' })
})

test('a picked folder is written to itself', async () => {
  const folder = new FakeFolder('photos')
  mount('p3', [['photos', asFolder(folder)]])
  await mkdir('/picked/p3/photos/geotagged')
  await writeFile('/picked/p3/photos/geotagged/1.jpg', 'x')
  expect((folder.all.get('geotagged') as FakeFolder).all.has('1.jpg')).toBe(true)
})

test('a file is read and written here and there', async () => {
  await writeFile('/a', '0123456789')
  const r = await open('/a')
  const into = new Uint8Array(3)
  expect((await (r as { read(b: Uint8Array, o: number, n: number, at: number): Promise<{ bytesRead: number }> }).read(into, 0, 3, 8)).bytesRead).toBe(2)
  expect(String.fromCharCode(...into.subarray(0, 2))).toBe('89')
  await r.close()
  const w = await open('/a', 'r+') as { write(b: string, o: number, n: undefined, at: number): Promise<unknown>; close(): Promise<void> }
  await w.write('xx', 0, undefined, 4)
  await w.close()
  expect(await readFile('/a', 'utf8')).toBe('0123xx6789')
})

test('a file in memory is not copied for each look at it, and keeps what was read of it before a change', async () => {
  const f = new FakeFile('a.bin', Uint8Array.of(1, 2))
  const before = await f.getFile()
  expect(await f.getFile()).toBe(before)
  const out = await f.createWritable({ keepExistingData: true })
  for (const b of [3, 4, 5, 6, 7]) await out.write({ position: b - 1, data: Uint8Array.of(b) })
  await out.write({ position: 0, data: Uint8Array.of(9) })
  await out.close()
  expect([...new Uint8Array(await (await f.getFile()).arrayBuffer())]).toEqual([9, 2, 3, 4, 5, 6, 7])
  expect([...new Uint8Array(await before.arrayBuffer())]).toEqual([1, 2])
})
