/** Joined to a laptop: its vehicles take the place of this device's own link host. spec/docs/13-mobile.md, "With the laptop" */
import { create } from 'zustand'
import type { Port } from '@tgcs/core/rpc/index.ts'
import { hex, readJoinLink, unhex, words, type JoinCode, type Role } from '@tgcs/core/share/session.ts'
import { toast } from '../components/toasts.ts'
import { link } from '../stores/clients.ts'
import { useForm } from '../stores/form.ts'
import { useLinks } from '../stores/vehicles.ts'
import { laptopVideo } from '../video/feed.ts'
import { leaveLaptopVideo, lostLaptopVideo } from '../video/store.ts'
import { dial, LaptopPort, Refused, type Laptop, type Session } from './laptop-link.ts'

interface State {
  /** `lost`: it was joined, and is tried again by itself */
  status: 'none' | 'joining' | 'joined' | 'lost'
  name: string
  role: Role
  /** the other device that has control; without one the laptop has it, when this one doesn't */
  controller: string | undefined
  asked: boolean
  /** when it was last there */
  since: number
  /** it will not have this device any more */
  refused: string | undefined
  /** one it was joined to before */
  known: string | undefined
  /** a code this page was opened with: it is asked about */
  offer: JoinCode | undefined
  /** its dashboard's tiles, as its setting has them */
  dashboard: string | undefined
}
const KEPT = 'tgcs:laptop', SELF = 'tgcs:device', AGAIN_MS = 2000
const nobody = { status: 'none', name: '', role: 'view', controller: undefined, asked: false, since: 0, refused: undefined, dashboard: undefined } as const
export const useLaptop = create<State>(() => ({ ...nobody, known: kept()?.name, offer: undefined }))
export const joinedToLaptop = (): boolean => useLaptop.getState().status === 'joined' || useLaptop.getState().status === 'lost'

function kept(): Laptop | undefined {
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) ?? '') as { hosts: string[]; port: number; name: string; key: string }
    return { ...k, key: unhex(k.key) }
  } catch { return undefined }
}
const keep = (l: Laptop) => {
  localStorage.setItem(KEPT, JSON.stringify({ ...l, key: hex(l.key) }))
  useLaptop.setState({ known: l.name })
}
export function deviceName(): string {
  return localStorage.getItem(`${SELF}:name`) ?? (useForm.getState().form === 'tablet' ? 'Tablet' : 'Phone')
}
export const setDeviceName = (name: string): void => localStorage.setItem(`${SELF}:name`, name.trim().slice(0, 60) || 'Phone')
function self() {
  let id = localStorage.getItem(SELF)
  if (!id) localStorage.setItem(SELF, (id = hex(crypto.getRandomValues(new Uint8Array(16)))))
  return { id, name: deviceName() }
}

let own: Port | undefined, session: Session | undefined, run = 0, timer: ReturnType<typeof setTimeout> | undefined
/** This device's own link host, to go back to. */
export const ownLinkHost = (port: Port): void => { own = port }
const port = new LaptopPort(() => `${useLaptop.getState().name || 'The laptop'} can't be reached.`), videoPort = new LaptopPort(() => 'The laptop can’t be reached.', (v) => ({ v }))

async function connect(to: JoinCode | Laptop, want: Role): Promise<void> {
  const mine = ++run
  const s = await dial(to, self(), want, {
    note(n) {
      if (mine !== run) return
      if ('r' in n) port.take(n.r)
      else if ('v' in n) videoPort.take(n.v)
      else if ('dashboard' in n) useLaptop.setState({ dashboard: n.dashboard })
      else if ('role' in n) {
        const before = useLaptop.getState()
        useLaptop.setState({ role: n.role, controller: n.controller, asked: n.asked })
        if (before.status === 'joined' && before.role !== n.role) toast({ tone: n.role === 'control' ? 'success' : 'caution', title: n.role === 'control' ? 'You have control' : `${n.controller ?? before.name} has control` })
      }
    },
    gone() {
      if (mine !== run) return
      session = port.session = videoPort.session = undefined
      useLaptop.setState({ status: 'lost', role: 'view', asked: false, since: Date.now() })
      lostLaptopVideo()
      again()
    },
  })
  if (mine !== run) return s.close()
  session = port.session = videoPort.session = s
  keep(s.laptop)
  useLaptop.setState({ status: 'joined', name: s.laptop.name, since: Date.now(), refused: undefined })
  // what it shows may be long past: all of it is read again
  link.attach(port, true)
  laptopVideo.attach(videoPort, true)
}
function again(): void {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const to = kept()
    if (!to || useLaptop.getState().status !== 'lost') return
    connect(to, 'view').catch((e: unknown) => {
      if (useLaptop.getState().status !== 'lost') return
      if (e instanceof Refused) useLaptop.setState({ refused: e.message })
      else again()
    })
  }, AGAIN_MS)
}

async function start(to: JoinCode | Laptop, want: Role): Promise<void> {
  if (!joinedToLaptop() && Object.values(useLinks.getState().links).some((l) => l.state !== 'closed')) throw new Error('This device has a link of its own. Disconnect it first.')
  const before = useLaptop.getState()
  clearTimeout(timer)
  session?.close()
  session = port.session = videoPort.session = undefined
  useLaptop.setState({ status: 'joining', name: to.name, refused: undefined })
  try {
    await connect(to, want)
  } catch (e) {
    // the vehicles on the screen are still the laptop's it was joined to
    if (before.status === 'joined' || before.status === 'lost') {
      useLaptop.setState({ ...before, status: 'lost', role: 'view' })
      again()
    } else useLaptop.setState({ ...nobody })
    throw e
  }
}
export const joinLaptop = (code: JoinCode, want: Role): Promise<void> => start(code, want)
export const wordsOf = (code: JoinCode): string => words(code.token)
export async function joinKnown(): Promise<void> {
  const to = kept()
  if (to) await start(to, 'view')
}
/** The page was opened by the laptop's code, or it came from a laptop this device was joined to: then it joins again, to view. */
export function followJoinLink(): void {
  const look = () => {
    const offer = readJoinLink(location.href)
    if (!offer) return false
    // it works once: a reload must not ask again
    history.replaceState(null, '', location.pathname + location.search)
    // the address it was opened by is one that reaches the laptop
    useLaptop.setState({ offer: { ...offer, hosts: [location.hostname, ...offer.hosts.filter((h) => h !== location.hostname)] } })
    return true
  }
  addEventListener('hashchange', look)
  if (!look() && kept()?.hosts.includes(location.hostname)) joinKnown().catch((e: unknown) => console.warn('Not joined again', e))
}
/** Back to this device's own links. */
export function leaveLaptop(): void {
  run++
  clearTimeout(timer)
  session?.close()
  session = port.session = videoPort.session = undefined
  useLaptop.setState({ ...nobody })
  leaveLaptopVideo()
  if (own) link.attach(own, true)
}
export const askControl = (): void => void session?.send({ ask: true })
export const giveControl = (): void => void session?.send({ give: true })
