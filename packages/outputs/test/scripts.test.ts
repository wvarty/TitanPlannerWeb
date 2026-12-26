/** Scripts in real Python, without a vehicle: their thread, their output, their end. */
import { createSocket } from 'node:dgram'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { ScriptRun } from '@tgcs/core/api/scripts.ts'
import type { HostContext } from '@tgcs/core/host/feature.ts'
import { scripts } from '../src/scripts.ts'

const dir = mkdtempSync(join(tmpdir(), 'tgcs scripts '))
afterAll(() => { rmSync(dir, { recursive: true, force: true }) })
const events: [string, unknown][] = []
const feature = scripts({ emit: (name: string, data: unknown) => { events.push([name, data]) }, links: () => [] } as unknown as HostContext)
// what each method needs of the call is nothing
const h = feature.handlers as unknown as Record<string, (p: object) => Promise<unknown>>
const state = async () => await h['scripts.state']!({}) as { run: ScriptRun; output: string }
const until = async (ok: () => Promise<boolean> | boolean, ms = 20_000) => {
  for (const end = Date.now() + ms; !(await ok());) {
    if (Date.now() > end) throw new Error(`Timed out: ${JSON.stringify(await state())}`)
    await new Promise((r) => setTimeout(r, 20))
  }
}
let n = 0
async function start(text: string): Promise<void> {
  const path = join(dir, `script ${n++}.py`)
  writeFileSync(path, text)
  await h['scripts.run']!({ path, units: {} })
}
async function run(text: string) {
  await start(text)
  await until(async () => (await state()).run.outcome !== 'running')
  return state()
}
// one that failed must not take the next ones with it
beforeEach(async () => {
  await h['scripts.abort']!({})
  events.length = 0
})

// each starts a Python, which takes its time while every other test runs too
describe('scripts', { timeout: 30_000 }, () => {
  it('abort is a no-op when nothing runs', async () => {
    expect(await h['scripts.abort']!({})).toBe(false)
    expect(events).toEqual([])
  })
  it('prints, sleeps for as long as it says, and ends', async () => {
    const r = await run('import time\nt = time.time()\nScript.Sleep(300)\ntime.sleep(0.2)\nprint("slept", 450 < (time.time() - t) * 1000 < 1500)\nprint(cs.roll, cs.mode == "", cs.armed)')
    expect(r.output).toBe('slept True\n0 True False\n')
    expect(r.run.outcome).toBe('finished')
    expect(events.filter(([e]) => e === 'script').map(([, d]) => (d as ScriptRun).outcome)).toEqual(['running', 'finished'])
  })
  it('gives the traceback of an error with the line of the script', async () => {
    const r = await run('def f():\n    MAV.setWPCurrent(1)\nf()\n')
    expect(r.run.outcome).toBe('error')
    expect(r.run.error).toMatch(/line 3, in <module>\n {4}f\(\)[\s\S]*line 2, in f\n {4}MAV.setWPCurrent\(1\)/)
    expect(r.run.error).toContain('No vehicle is connected')
    expect(r.output).toContain('Traceback')
  })
  it('sys.exit ends it without an error', async () => {
    expect((await run('import sys\nprint(1)\nsys.exit()')).run.outcome).toBe('finished')
  })
  it.each([['a busy loop', 'print("in")\nwhile True: pass'], ['a sleep', 'print("in")\nScript.Sleep(1000000)'], ['endless printing', 'while True: print("in")'],
    ['one that catches everything', 'print("in")\nwhile True:\n  try: Script.Sleep(10)\n  except BaseException: pass']])('abort stops %s, and another can run', async (_, text) => {
    await start(text)
    await expect(h['scripts.run']!({ path: join(dir, 'x.py'), units: {} })).rejects.toThrow('running already')
    await until(async () => (await state()).output.includes('in'))
    const t = Date.now()
    expect(await h['scripts.abort']!({})).toBe(true)
    expect(Date.now() - t).toBeLessThan(2000)
    expect((await state()).run.outcome).toBe('aborted')
    expect((await state()).output.length).toBeLessThanOrEqual(200_000)
    expect((await run('print("again")')).output).toBe('again\n')
  })
  it('reads Python 2 prints, and files beside it', async () => {
    writeFileSync(join(dir, 'beside.py'), 'x = 5\n')
    const r = await run('import beside\nprint "a", beside.x\nif beside.x: print "b" # why\nopen("out.txt", "w").write("ok")')
    expect(r.output).toBe('a 5\nb\n')
    expect(readFileSync(join(dir, 'out.txt'), 'utf8')).toBe('ok')
  })
  it('asks the windows to speak and to read the mission', async () => {
    await run(readFileSync(join(import.meta.dirname, '../../../testdata/scripts/example7.py'), 'utf8'))
    await run('import MissionPlanner\nMissionPlanner.MainV2.speechEngine.SpeakAsync("test " + cs.roll.ToString())')
    expect(events.filter(([e]) => e === 'scriptAsks').map(([, d]) => d)).toEqual([{ readMission: true }, { speak: 'test 0' }])
  })
  it('receives UDP while it waits', async () => {
    await start('import socket\ns = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)\ns.bind(("localhost", 47113))\nprint("bound")\nd, a = s.recvfrom(100)\nprint(d.split(" "), bytes(d), a[0])\ns.sendto("back", a)')
    await until(async () => (await state()).output.includes('bound'))
    const u = createSocket('udp4')
    const back = new Promise<string>((r) => { u.on('message', (m) => { r(m.toString()) }) })
    u.send('1 2', 47113, '127.0.0.1')
    expect(await back).toBe('back')
    u.close()
    await until(async () => (await state()).run.outcome === 'finished')
    expect((await state()).output).toContain("['1', '2'] b'1 2' 127.0.0.1")
  })
  it('.NET that is not here says so', async () => {
    expect((await run('import System\nSystem.Diagnostics.Process()')).run.error).toContain('System.Diagnostics is part of .NET')
  })
  it.each(['debugenv.py'])('runs %s', async (name) => {
    const r = await run(readFileSync(join(import.meta.dirname, '../../../testdata/scripts', name), 'utf8'))
    expect(r.run.error).toBeUndefined()
    expect(r.output).toMatch(/end\n$/)
  })
})
