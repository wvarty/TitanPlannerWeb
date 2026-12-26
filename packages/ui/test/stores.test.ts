import { describe, expect, it } from 'vitest'
import { desktopMethods, type DesktopEvents } from '@tgcs/core/api/desktop.ts'
import { serve, type Handlers } from '@tgcs/core/rpc/index.ts'
import { channel, portOf } from '../src/stores/clients.ts'
import { linkQuality } from '../src/stores/connect.ts'
import { formatSetting, parseSetting } from '../src/stores/settings.ts'

type Methods = typeof desktopMethods
const desktop = () => channel<Methods, DesktopEvents>()
function host(name: string) {
  const { port1, port2 } = new MessageChannel()
  const handlers = { 'settings.all': () => ({ name }), 'file.open': () => new Promise<null>(() => {}) } satisfies Partial<Handlers<Methods>>
  const server = serve<Methods, DesktopEvents>(portOf(port2 as never), desktopMethods, handlers as unknown as Handlers<Methods>)
  return { port: portOf(port1 as never), server, close: () => port1.close() }
}
const ask = { title: '', filters: [] }

describe('channel', () => {
  it('keeps calls until there is a port', async () => {
    const c = desktop()
    const answer = c.call('settings.all', {})
    const h = host('a')
    c.attach(h.port)
    expect(await answer).toEqual({ name: 'a' })
    h.close()
  })
  it('fails what was asked of a process that died, and goes on with the next', async () => {
    const c = desktop()
    const [a, b] = [host('a'), host('b')]
    const seen: unknown[] = []
    const attached: boolean[] = []
    c.on('settings', (v) => seen.push(v))
    c.onAttach((restarted) => attached.push(restarted))
    c.attach(a.port)
    const failed = expect(c.call('file.open', ask)).rejects.toThrow()
    await c.call('settings.all', {})
    c.detach()
    await failed
    const next = c.call('settings.all', {})
    c.attach(b.port, true)
    expect(await next).toEqual({ name: 'b' })
    b.server.emit('settings', { x: '1' })
    await expect.poll(() => seen).toEqual([{ x: '1' }])
    expect(attached).toEqual([false, true])
    a.close()
    b.close()
  })
  it('gives up a waiting call that is canceled', async () => {
    const abort = new AbortController()
    const call = desktop().call('settings.all', {}, { signal: abort.signal })
    abort.abort()
    await expect(call).rejects.toThrow('Canceled')
  })
})

describe('settings', () => {
  it('reads what TP writes', () => {
    expect(parseSetting('True', false)).toBe(true)
    expect(parseSetting('False', true)).toBe(false)
    expect(parseSetting('rubbish', true)).toBe(true)
    expect(parseSetting('14551', 14550)).toBe(14551)
    expect(parseSetting('', 14550)).toBe(14550)
    expect(parseSetting(undefined, 'a')).toBe('a')
    expect(formatSetting(true)).toBe('True')
  })
})

it('has no link quality before any packet', () => {
  const l = { packetsIn: 0, packetsLost: 0 } as Parameters<typeof linkQuality>[0]
  expect(linkQuality(l)).toBeUndefined()
  expect(linkQuality({ ...l, packetsIn: 98, packetsLost: 2 })).toBe(98)
})
