/** What the maps show of the ground's airspace: TFRs, no-fly zones and airports. */
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { airportsNear } from '@tgcs/core/outputs/airports.ts'
import { HK_KEEP, HK_URL, nearHongKong, NoFlyZones, readHongKong, readKmz } from '@tgcs/core/outputs/nofly.ts'
import { AREAS_URL, covers, KEEP_FOR, noticeUrl, parseAreas, parseNotice, REFRESH_EVERY, RETRY_AFTER, tfrStatus, type TfrNotice } from '@tgcs/core/outputs/tfr.ts'
import type { trafficMethods } from '@tgcs/core/api/traffic.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'

const TIMEOUT = 30_000
/** notices' files failing one after another: the rest wait for the next refresh */
const GIVE_UP_AFTER = 3
type Get = (url: string) => Promise<string>
const get: Get = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) })
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`)
  return r.text()
}
async function save(file: string, text: string): Promise<void> {
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(`${file}.part`, text)
  await rename(`${file}.part`, file)
}

interface HeldTfrs { updated: number; notices: TfrNotice[] }
/** The FAA's notices, kept on disk so that the last ones are there for a day without internet. */
export class Tfrs {
  #held: HeldTfrs | undefined
  #read = false
  #failed = false
  #next = 0
  #running: Promise<void> | undefined
  readonly #get: Get
  readonly #now: () => number
  constructor(fetchText: Get = get, now: () => number = Date.now) {
    this.#get = fetchText
    this.#now = now
  }
  // one from the future isn't fresh: the clock was set back
  #fresh(age: number): HeldTfrs | undefined {
    const h = this.#held, now = this.#now()
    return h && h.updated <= now && now - h.updated < age ? h : undefined
  }
  /** Those held; the FAA is asked meanwhile, so the first answer may be empty. */
  async notices(lat: number, lng: number, dataDir: string): Promise<{ notices: TfrNotice[]; status: string }> {
    const file = join(dataDir, 'ustfr.json')
    if (!this.#read) {
      this.#read = true
      this.#held = await readFile(file, 'utf8').then((t) => JSON.parse(t) as HeldTfrs).catch(() => undefined)
      if (!Array.isArray(this.#held?.notices)) this.#held = undefined
      if (this.#held && this.#fresh(REFRESH_EVERY)) this.#next = this.#held.updated + REFRESH_EVERY
    }
    if (covers(lat, lng) && this.#now() >= this.#next && !this.#running) this.#running = this.refresh(file).finally(() => { this.#running = undefined })
    const held = this.#fresh(KEEP_FOR)
    return { notices: held?.notices ?? [], status: tfrStatus(held?.updated, this.#failed) }
  }
  async refresh(file: string): Promise<void> {
    const now = this.#now()
    try {
      const notices = parseAreas(await this.#get(AREAS_URL))
      const known = new Map((this.#held?.notices ?? []).filter((n) => n.detailed).map((n) => [`${n.id} ${n.modified}`, n]))
      let failures = 0
      for (const [i, n] of notices.entries()) {
        const same = known.get(`${n.id} ${n.modified}`)
        if (same) notices[i] = same
        else if (failures < GIVE_UP_AFTER) {
          try {
            const areas = parseNotice(await this.#get(noticeUrl(n.id)))
            failures = 0
            // else the map server's outlines stay, as in effect
            if (areas.length) notices[i] = { ...n, areas, detailed: true }
          } catch { failures++ }
        }
      }
      this.#held = { updated: now, notices }
      this.#failed = false
      this.#next = now + REFRESH_EVERY
      await save(file, JSON.stringify(this.#held)).catch((e: unknown) => console.warn('TFRs', e))
    } catch (e) {
      this.#failed = true
      this.#next = this.#now() + RETRY_AFTER
      console.warn('TFRs', e)
    }
  }
}

/** The zones of the files, read once, when they are first wanted; and Hong Kong's. */
class Zones {
  #files: Promise<NoFlyZones> | undefined
  #hk: { zones: NoFlyZones; until: number } | undefined

  async near(p: { lat: number; lng: number }, dataDir: string, hongKong: boolean) {
    const files = await (this.#files ??= this.#read(join(dataDir, 'NoFly')))
    const own = files.near(p)
    if (!hongKong || !nearHongKong(p)) return own
    if (!this.#hk || Date.now() > this.#hk.until) this.#hk = await this.#hongKong(join(dataDir, 'hknfz.json'))
    return [...own, ...this.#hk.zones.near(p)]
  }
  async #read(folder: string): Promise<NoFlyZones> {
    const zones = new NoFlyZones()
    const { default: packed } = await import('./data/nofly.json', { with: { type: 'json' } })
    const add = (name: string, bytes: Uint8Array) => {
      try {
        zones.add(readKmz(bytes))
      } catch (e) { console.warn('No-fly zones', name, e) }
    }
    for (const [name, data] of Object.entries(packed)) add(name, Buffer.from(data, 'base64'))
    // the user's own, beside TP's
    for (const name of await readdir(folder).catch(() => [])) if (/\.km[lz]$/i.test(name)) add(name, await readFile(join(folder, name)))
    return zones
  }
  async #hongKong(file: string): Promise<{ zones: NoFlyZones; until: number }> {
    const zones = new NoFlyZones()
    const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity)
    try {
      const text = age < HK_KEEP ? await readFile(file, 'utf8') : await get(HK_URL)
      zones.add(readHongKong(text))
      if (age >= HK_KEEP) await save(file, text)
      return { zones, until: Date.now() + HK_KEEP - (age < HK_KEEP ? age : 0) }
    } catch (e) {
      console.warn('Hong Kong no-fly zones', e)
      // the last ones, rather than none
      await readFile(file, 'utf8').then((t) => { zones.add(readHongKong(t)) }).catch(() => {})
      return { zones, until: Date.now() + RETRY_AFTER }
    }
  }
}

type Place = [lat: number, lng: number, name: string]
const readAirports = async () => {
  const { default: { packed } } = await import('./data/airports.json', { with: { type: 'json' } })
  return (JSON.parse(inflateRawSync(Buffer.from(packed, 'base64')).toString()) as Place[]).map(([lat, lng, name]) => ({ lat, lng, name }))
}

export const places: FeatureFactory<Pick<typeof trafficMethods, 'tfr.notices' | 'nofly.zones' | 'airports.near'>> = () => {
  const tfrs = new Tfrs(), zones = new Zones()
  let airports: ReturnType<typeof readAirports> | undefined
  return {
    handlers: {
      'tfr.notices': ({ lat, lng, dataDir }) => tfrs.notices(lat, lng, dataDir),
      'nofly.zones': ({ lat, lng, dataDir, hongKong }) => zones.near({ lat, lng }, dataDir, hongKong),
      'airports.near': async (p) => airportsNear(await (airports ??= readAirports()), p),
    },
  }
}
