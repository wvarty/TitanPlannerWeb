import { expect, it } from 'vitest'
import { updateAtStart, type Splash } from '../src/main/start-update.ts'

type U = Parameters<typeof updateAtStart>[0]
function start(o: Partial<U> = {}, kept: Record<string, string> = {}, onSay?: (text: string, skip: () => void) => void, devBuild = false) {
  const did: string[] = [], skip = new AbortController()
  const updater: U = {
    replaceable: () => Promise.resolve(true),
    check: (dev) => {
      did.push(`check${dev ? ' dev' : ''}`)
      return Promise.resolve({ running: '', offered: { version: '0.6.0', dev, changes: [], page: '' } })
    },
    download: (signal, progress) => {
      progress({ text: '5 of 10 MB', percent: 50 })
      return signal.aborted ? Promise.reject(new Error('aborted')) : Promise.resolve({ install: true, file: '' })
    },
    install: () => Promise.resolve(void did.push('install')), ...o,
  }
  const splash: Splash = { skipped: skip.signal, say: ({ text, detail, percent, skip: can }) => {
    did.push(`${text}${detail ? ` ${detail}` : ''} ${percent}${can ? '' : ' no skip'}`)
    onSay?.(text, () => skip.abort())
  } }
  const settings = { get: (k: string) => kept[k], bool: (k: string, or: boolean) => (kept[k] === undefined ? or : kept[k] === 'True'), set: (v: Record<string, string | null>) => void Object.assign(kept, v) }
  return { did, kept, done: updateAtStart(updater, settings, () => {
    did.push('open')
    return splash
  }, devBuild, 30) }
}

it('checks, downloads and installs before the app opens', async () => {
  const s = start({}, { beta_updates: 'True' })
  expect(await s.done).toBe(true)
  expect(s.did).toEqual(['open', 'Checking for updates -1', 'check dev', 'Downloading 0.6.0 -1', 'Downloading 0.6.0 5 of 10 MB 50', 'Installing 0.6.0 -1 no skip', 'install'])
})
it('goes on with the kind of build it is, unless the person chose', async () => {
  for (const [devBuild, chosen, asks] of [[true, undefined, 'check dev'], [false, undefined, 'check'], [true, 'False', 'check'], [false, 'True', 'check dev']] as const) {
    const s = start({}, chosen ? { beta_updates: chosen } : {}, undefined, devBuild)
    await s.done
    expect(s.did[2]).toBe(asks)
  }
})
it('shows nothing offline, when it is turned off, and in a copy that cannot replace itself', async () => {
  for (const s of [start({}, { offline: 'True' }), start({}, { update_at_start: 'False' }), start({ replaceable: () => Promise.resolve(false) })]) {
    expect(await s.done).toBe(false)
    expect(s.did).toEqual([])
  }
})
it('opens the app without an answer, without a new version, and when anything fails', async () => {
  const fail = () => Promise.reject(new Error('no'))
  for (const o of [{ check: () => new Promise<never>(() => undefined) }, { check: fail }, { check: () => Promise.resolve({ running: '' }) }, { download: fail }, { install: fail }]) expect(await start(o).done).toBe(false)
})
it('opens the app when it is skipped, while it checks and while it downloads', async () => {
  for (const at of ['Checking', 'Downloading']) {
    const s = start({}, {}, (text, skip) => text.startsWith(at) && skip())
    expect(await s.done).toBe(false)
    expect(s.did).not.toContain('install')
    expect(s.kept['update_tried']).toBeUndefined() // it is offered again at the next start
  }
})
it('does not install the same version at every start when that one never comes to run', async () => {
  const s = start()
  await s.done
  const again = start({}, s.kept)
  expect(await again.done).toBe(false)
  expect(again.did).not.toContain('install')
})
