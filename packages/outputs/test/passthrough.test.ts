import { connect, createServer } from 'node:net'
import { describe, expect, it } from 'vitest'
import type { HostContext } from '@tgcs/core/host/feature.ts'
import { passthrough } from '../src/passthrough.ts'

/** A link whose vehicle's GPS answers what it is sent, in capitals. */
function vehicle() {
  let got: ((d: Record<string, unknown>) => void) | undefined
  const sent: Record<string, unknown>[] = []
  const link = {
    isOpen: true, playback: false, readOnly: false,
    subscribe: (_: string, __: unknown, cb: (d: Record<string, unknown>) => void) => {
      got = cb
      return () => { got = undefined }
    },
    onClosed: () => () => undefined,
    send(_: string, d: Record<string, unknown>) {
      sent.push(d)
      const n = d['count'] as number
      if (!n) return
      const text = Buffer.from((d['data'] as number[]).slice(0, n)).toString().toUpperCase()
      setTimeout(() => got?.({ device: d['device'], flags: 1, count: n, data: [...Buffer.from(text)] }), 1)
    },
  }
  return { sent, ctx: { at: () => [link, {}] } as unknown as HostContext }
}
const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number }
    s.close(() => done(port))
  })
})
const run = (ctx: HostContext, port: number, signal: AbortSignal, progress: (p: { clients: number }) => void = () => undefined) =>
  passthrough(ctx).handlers['passthrough.run']({ vehicle: 'a', port, everywhere: false }, { signal, progress } as never)

describe('GPS Serial Passthrough', () => {
  it('passes bytes both ways until it is stopped', async () => {
    const { ctx, sent } = vehicle()
    const port = await freePort()
    const stop = new AbortController()
    let ready: () => void
    const listening = new Promise<void>((r) => (ready = r))
    const done = run(ctx, port, stop.signal, () => ready())
    await listening
    const client = connect(port, '127.0.0.1')
    const answer = await new Promise<string>((r) => {
      client.on('data', (d) => r(d.toString()))
      client.write('hello gps')
    })
    expect(answer).toBe('HELLO GPS')
    const closed = new Promise((r) => client.on('close', r))
    stop.abort()
    await done
    await closed
    const asked = sent.length
    await new Promise((r) => setTimeout(r, 60))
    expect(sent.length).toBe(asked)
  })
  it('says which port is taken, and asks the GPS nothing', async () => {
    const { ctx, sent } = vehicle()
    const other = createServer()
    const port = await new Promise<number>((r) => other.listen(0, '127.0.0.1', () => r((other.address() as { port: number }).port)))
    await expect(run(ctx, port, new AbortController().signal)).rejects.toThrow(`Another program has TCP port ${port}.`)
    expect(sent.filter((d) => (d['flags'] as number) !== 0)).toEqual([])
    other.close()
  })
})
