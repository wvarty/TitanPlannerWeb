/** The plugins in the main window: which run, what they may do, what they added. TP PluginLoader.cs, MainV2.cs LoadPlugins. */
import { create } from 'zustand'
import type { PluginFolder } from '@tgcs/core/api/plugins.ts'
import type { CommandResult, VehicleInfo, WatchedMessage } from '@tgcs/core/api/link.ts'
import { fieldInfo } from '@tgcs/core/state/field-info.ts'
import { unitMultiplier } from '@tgcs/core/util/units.ts'
import { manifest, type HudPart, type Manifest, type Permission, type VehicleRef } from '@tgcs/plugins'
import { bundled } from '@tgcs/plugins/bundled/index.ts'
import { PluginManager, type Contribution, type PluginFile, type PluginStatus, type PluginWorker } from '@tgcs/plugins/host.ts'
import type { Callback, FromPlugin } from '@tgcs/plugins/protocol.ts'
import { confirm, prompt, showMessage } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { say } from '../speech/speaker.ts'
import { link, services } from '../stores/clients.ts'
import { onSettings, readSetting, writeSetting } from '../stores/settings.ts'
import { readUnits } from '../stores/units.ts'
import { onFields, readFields, readParam, useVehicles } from '../stores/vehicles.ts'

/** A callback as the store holds it: `{ $cb }` in place of each function of api.ts. */
export type Held<T> = T extends (...a: never[]) => unknown ? Callback : T extends readonly (infer X)[] ? Held<X>[] : T extends object ? { [K in keyof T]: Held<T[K]> } : T
interface Plugins { path: string; plugins: PluginStatus[]; broken: PluginFolder[]; contributions: Contribution[] }
export const usePlugins = create<Plugins>(() => ({ path: '', plugins: [], broken: [], contributions: [] }))
const NONE: Contribution[] = []
let byKind = new Map<string, Contribution[]>()
/** What the plugins added of one kind, as it is now. */
export const added = (kind: Contribution['kind']): Contribution[] => byKind.get(kind) ?? NONE
export const useAdded = (kind: Contribution['kind']): Contribution[] => usePlugins(() => added(kind))

// ---- which run. TP's DisabledPlugins; what a plugin may do is agreed to when it is first turned on

const DISABLED = 'DisabledPlugins', ALLOWED = 'PluginsAllowed'
const list = (key: string) => readSetting(key, '').split(';').filter(Boolean)
const optIn = new Set(bundled.filter((b) => b.optIn).map((b) => b.id))
export const isBundled = (f: PluginFile): boolean => f.main.startsWith('bundled:')
/** With what it may do: a plugin that asks for more later is asked about again. */
const agreed = (f: PluginFile): string => [f.id, ...[...f.manifest.permissions].sort(), ...[...f.manifest.settings].sort()].join(',')
export const isOn = (f: PluginFile): boolean => !list(DISABLED).includes(f.id.toLowerCase()) && ((isBundled(f) && !optIn.has(f.id)) || list(ALLOWED).includes(agreed(f)))
export function turn(f: PluginFile, on: boolean): void {
  const id = f.id.toLowerCase()
  const disabled = list(DISABLED).filter((d) => d !== id)
  if (!on) disabled.push(id)
  writeSetting(DISABLED, disabled.length ? disabled.join(';') : null)
  if (on && (!isBundled(f) || optIn.has(f.id))) writeSetting(ALLOWED, [...list(ALLOWED).filter((a) => a.split(',')[0] !== f.id), agreed(f)].join(';'))
}

// ---- what they ask for

const keyOf = (key: unknown): string => {
  const k = typeof key === 'string' ? key : useVehicles.getState().selected
  if (k === undefined) throw new Error('No vehicle is connected')
  return k
}
const owned = (f: PluginFile, key: unknown): string => {
  const k = String(key)
  return f.manifest.settings.includes(k) ? k : `plugin_${f.id}_${k}`
}
async function onPlan() {
  const { editor } = await import('../plan/context.ts')
  if (editor.type !== 0) throw new Error('The PLAN screen shows the fence or the rally points, not the mission')
  return editor
}
// any: the arguments a plugin sent, which the link host's own schemas check
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calls: Record<string, (c: { file: PluginFile; signal: AbortSignal }, ...a: any[]) => unknown> = {
  send: (_, name: string, fields: Record<string, unknown>, v) => link.call('vehicle.sendMessage', { vehicle: keyOf(v), name, fields }),
  command: ({ signal }, command: number, params: number[], v): Promise<CommandResult> => link.call('vehicle.command', { vehicle: keyOf(v), command, params, requireAck: true }, { signal }),
  setMode: (_, mode: string, v) => link.call('vehicle.setMode', { vehicle: keyOf(v), mode }),
  arm: ({ signal }, arm: boolean, force: boolean, v) => link.call('vehicle.arm', { vehicle: keyOf(v), arm, force }, { signal }),
  flyTo: ({ signal }, at: { lat: number; lng: number }, alt: number, v) => link.call('vehicle.guided', { vehicle: keyOf(v), lat: at.lat, lng: at.lng, alt, frame: 3 }, { signal }),
  getParam: (_, name: string) => readParam(name)?.value,
  setParam: async ({ signal }, name: string, value: number) => {
    const [r] = await link.call('params.write', { vehicle: keyOf(undefined), values: [{ name, value }] }, { signal })
    if (!r?.ok) throw new Error(r?.error ?? `${name} was not written`)
  },
  planItems: async () => (await onPlan()).items(0),
  planAdd: async (_, items: never[], at?: number) => void (await onPlan()).addItems(items, at),
  getSetting: ({ file: f }, key) => {
    const v = readSetting(owned(f, key), '\u0000')
    return v === '\u0000' ? undefined : v
  },
  setSetting: ({ file: f }, key, value: string | null) => { writeSetting(owned(f, key), value) },
  message: (_, title: string, text: string) => showMessage(title, text),
  confirm: (_, title: string, text: string, action: string) => confirm({ title, text, action }),
  prompt: (_, title: string, label: string, value = '') => prompt({ title, label, value }),
  toast: (_, title: string, text?: string, tone?: 'good' | 'caution' | 'bad') => { toast({ title, ...(text && { text }), ...(tone && { tone: tone === 'good' ? 'success' as const : tone === 'bad' ? 'error' as const : 'caution' as const }) }) },
  speak: (_, text: string) => { say(text, 'plugin') },
}

// ---- running them

function createWorker(f: PluginFile): PluginWorker {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: `plugin ${f.id}` })
  return {
    post: (m) => { worker.postMessage(m) },
    onMessage: (cb) => { worker.onmessage = (e: MessageEvent<FromPlugin>) => { cb(e.data) } },
    onError: (cb) => { worker.onerror = (e) => { cb(e.message || 'It could not be started') } },
    terminate: () => { worker.terminate() },
  }
}
const ref = (v: VehicleInfo): VehicleRef => ({ key: v.key, sysid: v.sysid, compid: v.compid, firmware: v.firmware })
let manager: PluginManager | undefined
const watches = new Map<string, { names: Set<string>; vehicles: string[] }>()
function watch(id: string, names: readonly string[]): void {
  const vehicles = names.length ? Object.keys(useVehicles.getState().vehicles) : []
  for (const v of watches.get(id)?.vehicles ?? []) if (!vehicles.includes(v)) void link.call('inspector.watch', { vehicle: v, names: [], watcher: `plugin:${id}:${v}`, hz: 1 }).catch(() => undefined)
  for (const v of vehicles) void link.call('inspector.watch', { vehicle: v, names: [...names], watcher: `plugin:${id}:${v}`, hz: 50 }).catch(console.error)
  if (names.length) watches.set(id, { names: new Set(names), vehicles })
  else watches.delete(id)
}
export const press = (c: Pick<Contribution, 'plugin'>, cb: Callback | undefined, ...args: unknown[]): void => { manager?.press(c.plugin, cb, ...args) }

let found: PluginFile[] = bundled.map((b) => ({ id: b.id, main: `bundled:${b.id}`, manifest: b.manifest }))
/** Reads the folder again, and starts what is new. */
export async function findPlugins(): Promise<void> {
  const { path, folders } = await services.call('plugins.list', {})
  const broken: PluginFolder[] = []
  const own: PluginFile[] = []
  for (const f of folders) {
    const read = manifest.safeParse(f.manifest)
    if (f.error !== undefined) broken.push(f)
    else if (!read.success) broken.push({ ...f, error: `plugin.json: ${read.error.issues.map((i) => `${i.path.join('.')} ${i.message}`.trim()).join('; ')}` })
    else if (found.some((b) => isBundled(b) && b.id === f.folder) || /[;,]/.test(f.folder)) broken.push({ ...f, error: 'Another name is needed for its folder' })
    else own.push({ id: f.folder, main: new URL(`/plugins/${encodeURIComponent(f.folder)}/${read.data.main.split('/').map(encodeURIComponent).join('/')}`, location.href).href, manifest: read.data })
  }
  found = [...found.filter(isBundled), ...own]
  usePlugins.setState({ path, broken })
  manager?.set(found, isOn)
}

/** Once, by the main window. */
export function startPlugins(): void {
  if (manager) return
  const changed = () => {
    const contributions = [...(manager?.contributions.values() ?? [])]
    const next = new Map<string, Contribution[]>()
    for (const c of contributions) next.set(c.kind, [...(next.get(c.kind) ?? []), c])
    // a kind nobody touched keeps its list, so what shows it does not render again
    for (const [k, l] of next) {
      const old = byKind.get(k)
      if (old?.length === l.length && old.every((c, i) => c === l[i])) next.set(k, old)
    }
    byKind = next
    usePlugins.setState({ plugins: [...(manager?.status.values() ?? [])], contributions })
  }
  manager = new PluginManager({
    createWorker, changed, watch, call: (file, method, args, signal) => calls[method]!({ file, signal }, ...(args as never[])),
    log: (id, text) => { console.info(`plugin ${id}:`, text) },
  })
  link.on('watched', (m: WatchedMessage) => {
    const v = useVehicles.getState().vehicles[m.key]
    if (v) for (const [id, w] of watches) if (w.names.has(m.name)) manager!.message(id, { t: 'message', name: m.name, vehicle: ref(v), time: m.time, data: m.data })
  })
  const toUnits = (values: Record<string, unknown>) => {
    const units = readUnits()
    return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'number' ? v * unitMultiplier(units, fieldInfo[k]?.unit ?? '') : v]).filter(([, v]) => typeof v !== 'function'))
  }
  let selected: string | undefined
  let keys = ''
  let sent: Readonly<Record<string, unknown>> = {}
  const vehicles = (again = false) => {
    const s = useVehicles.getState()
    const all = Object.values(s.vehicles)
    const now = s.selected === undefined ? undefined : s.vehicles[s.selected]
    manager!.setVehicles(now && ref(now), all.map(ref))
    if (now?.key !== selected) {
      selected = now?.key
      sent = selected === undefined ? {} : readFields(selected)
      manager!.setState(toUnits(sent), true)
    }
    const next = Object.keys(s.vehicles).join()
    if (next !== keys || again) for (const [id, w] of [...watches]) watch(id, [...w.names])
    keys = next
  }
  useVehicles.subscribe((s, old) => { if (s.vehicles !== old.vehicles || s.selected !== old.selected) vehicles() })
  // the store, not the link host's events: the first values of a vehicle come as an answer
  onFields(() => {
    const now = selected === undefined ? sent : readFields(selected)
    if (now === sent) return
    const changed = Object.fromEntries(Object.entries(now).filter(([k, v]) => sent[k] !== v))
    sent = now
    manager!.setState(toUnits(changed), false)
  })
  link.onAttach((restarted) => { if (restarted) vehicles(true) })
  let kept = readSetting(DISABLED, '') + '\n' + readSetting(ALLOWED, '')
  onSettings(() => {
    const now = readSetting(DISABLED, '') + '\n' + readSetting(ALLOWED, '')
    if (now !== kept) manager!.set(found, isOn)
    kept = now
  })
  manager.set(found, isOn)
  vehicles()
  findPlugins().catch((e: unknown) => { console.error('The plugins folder could not be read', e) })
}
export type { HudPart, Manifest, Permission, PluginStatus, Contribution }

// ---- the HUD

/** Laid over the HUD's own, in the order the plugins drew. */
export function paintPlugins(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  if (!manager?.pictures.size) return
  for (const p of manager.pictures.values()) ctx.drawImage(p, 0, 0, width, height)
}
export const askToPaint = (width: number, height: number): void => { manager?.paint(width, height, window.devicePixelRatio || 1) }
