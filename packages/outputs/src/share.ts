/** The laptop's side of a joined phone or tablet. Who may do what is decided here, never by the device: core/src/share/access.ts */
import { randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { hostname, networkInterfaces, type NetworkInterfaceInfo } from 'node:os'
import { dirname } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import { z } from 'zod'
import type { SharedDevice, ShareState, shareMethods } from '@tgcs/core/api/share.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import type { Port } from '@tgcs/core/rpc/index.ts'
import { fromWire, toWire } from '@tgcs/core/rpc/wire.ts'
import { forDevice, forLaptop, watchRuns, type Running } from '@tgcs/core/share/access.ts'
import { deviceKey, helloProof, hex, joinLink, same, Sealer, SILENT_MS, tokenId, unhex, welcomeProof, words, type Note, type Role } from '@tgcs/core/share/session.ts'

export const SHARE_PORT = 14590
/** Video waits while more than this does: about a third of a second of a good Wi-Fi. */
const BEHIND = 1024 * 1024
const CODE_MS = 10 * 60_000, HELLO_MS = 5000, MOST = 16
/** The adapters that VirtualBox, VMware, Hyper-V, Parallels and Docker make for their machines, and a VPN's, which has no address of its own. */
const VIRTUAL = /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:15:5d|00:1c:42|02:42|00:ff|00:00:00:00:00:00)/i
/** This computer's addresses for a phone, the ones on a real network first: a browser's link can name only the first. */
export function reachable(all: readonly Pick<NetworkInterfaceInfo, 'address' | 'family' | 'internal' | 'mac'>[]): string[] {
  const own = all.filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
  return [...own.filter((a) => !VIRTUAL.test(a.mac)), ...own.filter((a) => VIRTUAL.test(a.mac))].map((a) => a.address)
}
const hello = z.object({ device: z.string().min(8).max(64), name: z.string().min(1).max(60), token: z.string().max(32).optional(), nonce: z.string().min(32).max(64), want: z.enum(['view', 'control']), proof: z.string() })

interface Known { id: string; name: string; key: string }
interface Joined { known: Known; role: Role; asks: boolean; heard: number; tell(note: Note): void; end(why: string): void }
export interface ShareOptions {
  /** makes a device one more window of the link host */
  attach(port: Port): () => void
  /** the laptop's video, on a port of its own; `busy`: the network is behind */
  video?: (port: Port, busy: () => boolean) => () => void
  /** where the devices' keys are kept; without it they last until the app is closed */
  file?: string | undefined
  port?: number
  /** the app's page for a phone's browser, at the same port as the link: asked for each time this is turned on */
  page?: () => RequestListener | undefined
  silent?: number
}

export function shareWith(o: ShareOptions): { feature: FeatureFactory<typeof shareMethods>; local(port: Port): Port } {
  const silent = o.silent ?? SILENT_MS
  let known: Known[] | undefined
  const joined = new Map<string, Joined>(), running: Running = new Map()
  let web: Server | undefined, page: RequestListener | undefined
  let server: WebSocketServer | undefined, name = 'Laptop', code: { token: Uint8Array; until: number } | undefined, controller: string | undefined, dashboard: string | undefined
  let changed = (): void => undefined
  let timer: ReturnType<typeof setInterval> | undefined

  const load = async (): Promise<Known[]> => (known ??= o.file ? await readFile(o.file, 'utf8').then((t) => z.array(z.object({ id: z.string(), name: z.string(), key: z.string() })).parse(JSON.parse(t)), () => []) : [])
  const save = async () => {
    if (!o.file) return
    await mkdir(dirname(o.file), { recursive: true })
    await writeFile(o.file, JSON.stringify(known ?? []), { mode: 0o600 })
    await chmod(o.file, 0o600)
  }
  const nameOf = (id: string | undefined) => (id === undefined ? undefined : joined.get(id)?.known.name)
  const say = () => {
    for (const [id, j] of joined) j.tell({ role: j.role, controller: controller === id ? undefined : nameOf(controller), asked: j.asks })
    changed()
  }
  /** One at a time; undefined gives it back to the laptop. */
  const control = (id: string | undefined) => {
    controller = id
    for (const [k, j] of joined) {
      j.role = k === id ? 'control' : 'view'
      if (k === id) j.asks = false
    }
    say()
  }
  const drop = (id: string, why: string) => {
    const j = joined.get(id)
    if (!j) return
    joined.delete(id)
    j.end(why)
    if (controller === id) control(undefined)
    else say()
  }
  const fresh = () => { code = { token: Uint8Array.from(randomBytes(16)), until: Date.now() + CODE_MS } }
  const hosts = () => reachable(Object.values(networkInterfaces()).flat().filter((a) => a !== undefined))
    // a module's own network leads to nobody else
    .sort((a, b) => Number(a.startsWith('10.73.')) - Number(b.startsWith('10.73.')))
  const state = (): ShareState => {
    const at = web?.address() as AddressInfo | null | undefined
    const devices = (known ?? []).map((k): SharedDevice => ({ id: k.id, name: k.name, connected: joined.has(k.id), role: joined.get(k.id)?.role ?? 'view', asks: joined.get(k.id)?.asks ?? false }))
    return { on: server !== undefined, devices, ...(at && code && { link: joinLink({ hosts: hosts(), port: at.port, token: code.token, name }, page !== undefined), words: words(code.token) }), ...(controller !== undefined && { controller }) }
  }

  const welcome = (ws: WebSocket) => {
    const nonce = hex(randomBytes(16))
    const refuse = (text: string) => {
      ws.send(JSON.stringify({ refused: text }))
      ws.close()
    }
    const late = setTimeout(() => ws.terminate(), HELLO_MS)
    ws.on('error', () => ws.terminate())
    ws.once('close', () => clearTimeout(late))
    ws.once('message', (raw: Buffer) => void (async () => {
      clearTimeout(late)
      const h = hello.parse(JSON.parse(raw.toString('utf8')))
      const list = await load(), before = list.find((k) => k.id === h.device)
      const token = h.token !== undefined && code && code.until > Date.now() && same(h.token, tokenId(code.token)) ? code.token : undefined
      const key = h.token !== undefined ? token && deviceKey(token, h.device) : before && unhex(before.key)
      if (!key || !same(h.proof, helloProof(key, nonce, h))) return refuse(h.token !== undefined ? 'That code is used up or too old. Scan the one on the laptop now.' : 'The laptop doesn’t know this device any more. Scan its code.')
      const device: Known = { id: h.device, name: h.name, key: hex(key) }
      if (token) fresh() // it works once
      known = [...list.filter((k) => k.id !== h.device), device]
      if (token || before?.name !== h.name) await save()
      if (ws.readyState !== ws.OPEN) return
      drop(h.device, 'It joined again')
      ws.send(JSON.stringify({ welcome: { name, proof: welcomeProof(key, h.nonce, nonce, name) } }))
      join(ws, device, new Sealer(key, 'up', nonce, h.nonce), new Sealer(key, 'down', nonce, h.nonce), token !== undefined && h.want === 'control')
    })().catch(() => ws.terminate()))
    ws.send(JSON.stringify({ nonce }))
  }
  const join = (ws: WebSocket, device: Known, up: Sealer, down: Sealer, asks: boolean) => {
    const listeners = new Set<(m: unknown) => void>(), videos = new Set<(m: unknown) => void>()
    const heard = (set: Set<(m: unknown) => void>) => (cb: (m: unknown) => void) => {
      set.add(cb)
      return () => set.delete(cb)
    }
    const tell = (note: Note) => {
      // one that takes nothing for long is not owed minutes of old telemetry
      if (ws.readyState !== ws.OPEN) return
      if (ws.bufferedAmount > 8 * 1024 * 1024) return ws.terminate()
      ws.send(down.seal(toWire(note)))
    }
    const me: Joined = { known: device, role: 'view', asks, heard: Date.now(), tell, end: () => undefined }
    const close = o.attach(forDevice({
      postMessage: (r) => tell({ r }),
      onMessage: heard(listeners),
    }, () => ({ role: me.role, controller: nameOf(controller) ?? 'The laptop' })))
    const closeVideo = o.video?.({ postMessage: (v) => tell({ v }), onMessage: heard(videos) }, () => ws.bufferedAmount > BEHIND)
    me.end = () => {
      close()
      closeVideo?.()
      ws.close()
    }
    joined.set(device.id, me)
    ws.on('message', (raw: Buffer) => {
      // one that was taken away has nothing more to say
      if (joined.get(device.id) !== me) return
      let note: Note
      try {
        note = fromWire(up.open(raw.toString('utf8'))) as Note
      } catch {
        return drop(device.id, 'Not signed')
      }
      me.heard = Date.now()
      if ('r' in note) for (const cb of listeners) cb(note.r)
      else if ('v' in note) for (const cb of videos) cb(note.v)
      else if ('ping' in note) tell(note)
      else if ('ask' in note) {
        me.asks = me.role !== 'control'
        say()
      } else if ('give' in note && controller === device.id) control(undefined)
    })
    ws.on('close', () => { if (joined.get(device.id) === me) drop(device.id, 'Gone') })
    say()
    if (dashboard !== undefined) tell({ dashboard })
  }

  const start = async (as: string) => {
    name = as.trim() || hostname().replace(/\.(local|lan|home)$/i, '').slice(0, 60) || 'Laptop'
    await load()
    if (!server) {
      page = o.page?.()
      const h = createServer(page ?? ((_, r) => void r.writeHead(404).end()))
      await new Promise<void>((resolve, reject) => h.once('listening', resolve).once('error', reject).listen(o.port ?? SHARE_PORT))
      const s = new WebSocketServer({ server: h, maxPayload: 4 * 1024 * 1024 })
      web = h
      s.on('error', (e) => console.error('Joined devices', e))
      s.on('connection', (ws) => (s.clients.size > MOST ? ws.terminate() : welcome(ws)))
      server = s
      timer = setInterval(() => {
        const now = Date.now()
        for (const [id, j] of joined) {
          if (now - j.heard > silent && controller === id) control(undefined)
          if (now - j.heard > silent * 3) drop(id, 'Not heard')
        }
        if (code && code.until < now) {
          fresh()
          changed()
        }
      }, Math.min(500, silent / 4))
      fresh()
    }
    changed()
    return state()
  }
  const stop = async () => {
    clearInterval(timer)
    for (const id of [...joined.keys()]) drop(id, 'The laptop stopped')
    const s = server, h = web
    server = web = code = undefined
    if (s) {
      for (const c of s.clients) c.terminate()
      s.close()
      h?.closeAllConnections()
      await new Promise((resolve) => (h ? h.close(resolve) : resolve(undefined)))
    }
    changed()
  }
  return {
    // the gate is nearest the window: what it refuses never ran
    local: (port) => watchRuns(forLaptop(port, () => nameOf(controller)), running),
    feature: (ctx) => {
      changed = () => ctx.emit('share', state())
      return {
        handlers: {
          'share.state': async () => {
            await load()
            return state()
          },
          'share.start': ({ name }) => start(name),
          'share.stop': stop,
          'share.remove': async ({ device }) => {
            known = (await load()).filter((k) => k.id !== device)
            await save()
            drop(device, 'Removed')
            changed()
          },
          'share.handOver': ({ device }) => {
            if (!joined.has(device)) throw new Error('That device is not connected.')
            const [own] = running.values()
            if (own !== undefined) throw new Error(`Stop ${own} first: it is still flying the aircraft from this laptop.`)
            control(device)
          },
          'share.refuse': ({ device }) => {
            const j = joined.get(device)
            if (j) j.asks = false
            say()
          },
          'share.dashboard': ({ tiles }) => {
            dashboard = tiles
            for (const j of joined.values()) j.tell({ dashboard })
          },
          'share.takeBack': () => control(undefined),
        },
        stop,
      }
    },
  }
}
