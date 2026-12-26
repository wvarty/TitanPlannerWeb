import { existsSync, readdirSync, readFileSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { ParamMetadata, unpackMetadata } from '@tgcs/core/params/metadata.ts'
import { describe, expect, it, vi } from 'vitest'
import { fakeFetch, hostWith, noFetch, put, tempDir } from './helpers.ts'

const pdef = (vehicle: string, says: string) => `<?xml version="1.0" encoding="utf-8"?>
<paramfile><vehicles><parameters name="${vehicle}"><param humanName="P" name="${vehicle}:P" documentation="${says}" user="Standard"/></parameters></vehicles></paramfile>`
const vehicleOf = (url: string) => /Parameters\/(\w+)\/apm/.exec(url)?.[1]
const server = (released: Record<string, string> = {}, says = 'latest') => fakeFetch((url) => {
  const versioned = /versioned\/(\w+\/stable-[\d.]+)\//.exec(url)?.[1]
  if (versioned) return released[versioned] ? new Response(pdef('ArduCopter', released[versioned])) : new Response('', { status: 404 })
  const v = vehicleOf(url)!
  return new Response(new Uint8Array(gzipSync(pdef(v, `${v} ${says}`))))
})
const old = new Date(Date.now() - 8 * 24 * 3600_000)
const file = (dir: string, name: string) => join(dir, 'params', `${name}.apm.pdef.xml`)
const says = (docs: Awaited<ReturnType<ReturnType<typeof hostWith>['client']['call']>> | null) => {
  if (!docs) return null
  const m = new ParamMetadata()
  for (const [v, f] of unpackMetadata((docs as { pack: Parameters<typeof unpackMetadata>[0] }).pack)) m.setPdef(v, f)
  return m.get('P', 'ArduCopter2')?.description
}

describe('parameter descriptions', () => {
  it('answers with what is there, fetches what is missing after it, and says so', async () => {
    const { fetch, urls } = server({ 'Copter/stable-4.6.0': 'as of 4.6.0' })
    const { client, dataDir } = hostWith(fetch)
    const told: string[] = []
    client.on('paramDocs', ({ vehicles }) => told.push(...vehicles))
    expect(await client.call('paramDocs.get', { firmware: 'ArduCopter2', version: '4.6.0' })).toBeNull()
    await vi.waitFor(() => expect(told).toHaveLength(10))
    const now = await client.call('paramDocs.get', { firmware: 'ArduCopter2', version: '4.6.0' })
    expect(now).toMatchObject({ versioned: true })
    expect(Object.keys(now!.pack.files)).toEqual(['ArduCopter', 'SITL', 'AP_Periph'])
    expect(says(now)).toBe('as of 4.6.0')
    expect(says(await client.call('paramDocs.get', { firmware: 'ArduCopter2' }))).toBe('ArduCopter latest')
    // a week is a week: nothing is asked for twice
    expect(urls).toHaveLength(10)
    expect(urls).toContain('https://autotest.ardupilot.org/Parameters/versioned/Copter/stable-4.6.0/apm.pdef.xml')
    expect(readdirSync(join(dataDir, 'params')).sort()).toContain('Copter4.6.0.apm.pdef.xml')
  })
  it('has the latest for a version without its own, and asks for that once', async () => {
    const { fetch, urls } = server()
    const { client, dataDir } = hostWith(fetch)
    put(file(dataDir, 'ArduCopter'), pdef('ArduCopter', 'on disk'))
    const ask = () => client.call('paramDocs.get', { firmware: 'ArduCopter2', version: '4.8.0' })
    const first = await ask()
    expect(first).toMatchObject({ versioned: false })
    expect(says(first)).toBe('on disk')
    await vi.waitFor(() => expect(urls).toHaveLength(9))
    await ask()
    expect(urls.filter((u) => u.includes('4.8.0'))).toHaveLength(1)
    expect(urls.some((u) => u.endsWith('/ArduCopter/apm.pdef.xml.gz'))).toBe(false)
  })
  it('fetches a file anew after a week, and keeps the old one when it can\'t', async () => {
    const dir = tempDir()
    put(file(dir, 'ArduCopter'), pdef('ArduCopter', 'old'))
    utimesSync(file(dir, 'ArduCopter'), old, old)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client } = hostWith(noFetch, dir)
    expect(says(await client.call('paramDocs.get', { firmware: 'ArduCopter2' }))).toBe('old')
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(9))
    expect(says(await client.call('paramDocs.get', { firmware: 'ArduCopter2' }))).toBe('old')
    warn.mockRestore()

    const again = hostWith(server().fetch, dir).client
    const told = new Promise<void>((r) => again.on('paramDocs', ({ vehicles }) => vehicles.includes('ArduCopter') && r()))
    await again.call('paramDocs.get', { firmware: 'ArduCopter2' })
    await told
    expect(says(await again.call('paramDocs.get', { firmware: 'ArduCopter2' }))).toBe('ArduCopter latest')
  })
  it('fetches nothing offline', async () => {
    const { fetch, urls } = server()
    const { client } = hostWith(fetch)
    await client.call('services.configure', { offline: true })
    expect(await client.call('paramDocs.get', { firmware: 'ArduCopter2', version: '4.6.0' })).toBeNull()
    await expect(client.call('paramDocs.refresh', {})).rejects.toThrow('Offline')
    expect(urls).toEqual([])
  })
  it('does not keep what is no such file', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client, dataDir } = hostWith(fakeFetch(() => new Response('<html>Sign in to this network</html>')).fetch)
    put(file(dataDir, 'ArduPlane'), '<paramfile><vehicles><parameters')
    expect(await client.call('paramDocs.get', { firmware: 'ArduPlane' })).toBeNull()
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(9))
    expect(existsSync(file(dataDir, 'ArduPlane'))).toBe(false)
    expect(existsSync(file(dataDir, 'ArduCopter'))).toBe(false)
    warn.mockRestore()
  })
  it('fetches all of them again when it is told to', async () => {
    const dir = tempDir()
    put(file(dir, 'ArduCopter'), pdef('ArduCopter', 'new enough'))
    const { client } = hostWith(server({}, 'again').fetch, dir)
    const steps: string[] = []
    const r = await client.call('paramDocs.refresh', {}, { onProgress: (p) => steps.push(p.text) })
    expect(r.updated).toHaveLength(9)
    expect(r.failed).toEqual([])
    expect(steps.length).toBeGreaterThan(0)
    expect(readFileSync(file(dir, 'ArduCopter'), 'utf8')).toContain('ArduCopter again')
  })
  it('has none for PX4', async () => {
    const { fetch, urls } = server()
    expect(await hostWith(fetch).client.call('paramDocs.get', { firmware: 'PX4' })).toBeNull()
    expect(urls).toEqual([])
  })
})
