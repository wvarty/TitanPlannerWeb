/** Copies a vehicle's connection to other programs, as many as wanted. TP Controls/SerialOutputPass.cs, MAVLinkInterface.cs ProcessMirrorStream. */
import type { Endpoint, MirrorLink, MirrorState, outputsMethods } from '@tgcs/core/api/outputs.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { LinkError, type Link } from '@tgcs/core/link/index.ts'
import { Endless, nameOf, TcpHost } from './endpoint.ts'

const LOG = 200
/** What an end is for a person: TP's columns */
const describe = (to: Endpoint): Pick<MirrorLink, 'type' | 'direction'> =>
  to.kind === 'serial' ? { type: 'Serial', direction: '' } : { type: to.kind.startsWith('tcp') ? 'TCP' : 'UDP', direction: to.kind === 'tcplisten' || to.kind === 'udp' ? 'Inbound' : 'Outbound' }

/** Feeds an end with everything a link receives; what comes back goes to the vehicle if it may. The returned function ends it. */
export function copyLink(link: Link, end: Endless, write: boolean): () => void {
  const offs = [link.onRaw((b) => { end.write(b) })]
  if (write) offs.push(end.transport.onData((d) => { link.sendRaw(d) }))
  return () => { for (const off of offs) off() }
}

interface Mirror { id: string; to: Endpoint; write: boolean; link: Link; end: Endless; off: () => void }

export const mirror: FeatureFactory<Pick<typeof outputsMethods, 'mirror.add' | 'mirror.remove' | 'mirror.state' | 'mirror.clearLog'>> = (ctx) => {
  const mirrors = new Map<string, Mirror>()
  let log: string[] = [], next = 1
  const state = (): MirrorState => ({
    log,
    links: [...mirrors.values()].map(({ id, to, write, end }) => {
      const { type, direction } = describe(to), { tone } = end.status, s = end.state
      const waits = direction === 'Inbound'
      const status = typeof s === 'object' ? s.error : s === 'closed' ? 'Closed' : s === 'open' ? (to.kind === 'serial' ? 'Open' : 'Connected') : waits ? 'Waiting' : 'Connecting'
      return { id, type, direction, address: nameOf(to), status, tone, write, bytesIn: end.transport.stats.bytesIn, bytesOut: end.transport.stats.bytesOut }
    }),
  })
  const tell = () => { ctx.emit('mirror', state()) }
  const say = (text: string) => {
    log = [...log, `[${new Date().toTimeString().slice(0, 8)}] ${text}`].slice(-LOG)
    tell()
  }
  const remove = async (m: Mirror, why = '') => {
    if (!mirrors.delete(m.id)) return
    m.off()
    say(`Stopped ${describe(m.to).type} connection to ${nameOf(m.to)}${why}`)
    await m.end.close()
  }
  ctx.onLink((link) => () => { for (const m of mirrors.values()) if (m.link === link) void remove(m, ', as the vehicle’s connection was closed') })
  const timer = setInterval(() => { if (mirrors.size) tell() }, 1000)

  return {
    handlers: {
      'mirror.add': async ({ to, write }) => {
        const link = ctx.selected()?.[0]
        if (!link?.isOpen) throw new LinkError('Connect a vehicle first')
        if ([...mirrors.values()].some((m) => nameOf(m.to) === nameOf(to))) throw new LinkError(`There is a link to ${nameOf(to)} already`)
        if (write && link.readOnly) throw new LinkError('This connection is read only, so nobody can control the vehicle through it')
        const name = nameOf(to)
        let before = ''
        // it says how it is before it is there
        const opened: { end?: Endless } = {}
        const end = opened.end = await Endless.open(to, () => {
          const now = opened.end?.state, s = typeof now === 'object' ? now.error : now
          if (s === undefined || s === before) return
          before = s
          if (s === 'open' && to.kind !== 'tcplisten') say(`${describe(to).type} connection to ${name} is up`)
          else if (s !== 'open' && s !== 'opening' && s !== 'closed') say(s)
          else tell()
        }).catch((e: unknown): never => {
          const why = e instanceof Error ? e.message : String(e)
          say(`Failed to create connection: ${why}`)
          throw new LinkError(why)
        })
        if (!link.isOpen) return void end.close()
        if (end.transport instanceof TcpHost) end.transport.onClient = (a) => { say(`TCP client connected from ${a}`) }
        const id = String(next++)
        mirrors.set(id, { id, to, write, link, end, off: copyLink(link, end, write) })
        say(to.kind === 'tcplisten' ? `TCP listener started on port ${to.port}` : to.kind === 'udp' ? `UDP listener started on port ${to.port}`
          : to.kind === 'serial' ? `Serial port ${to.path}@${to.baud} opened` : `${describe(to).type} connection established to ${name}`)
      },
      'mirror.remove': async ({ id }) => {
        const m = mirrors.get(id)
        if (m) await remove(m)
      },
      'mirror.state': () => state(),
      'mirror.clearLog': () => {
        log = []
        tell()
      },
    },
    stop: async () => {
      clearInterval(timer)
      await Promise.all([...mirrors.values()].map((m) => {
        m.off()
        return m.end.close()
      }))
    },
  }
}
