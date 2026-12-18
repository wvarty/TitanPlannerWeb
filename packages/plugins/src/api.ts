/**
 * What a plugin is written against. TP Plugin/Plugin.cs: Init, Loaded, Loop and Exit, and PluginHost. docs/plugins.md is the guide.
 *
 * A plugin runs in a worker of its own. It has no window, no files and no network: everything goes through its host, and what
 * moves a vehicle, writes a parameter or changes the plan needs a permission that its plugin.json names and the person gave.
 */
import { z } from 'zod'

export const permissions = {
  'vehicle.read': 'Read the messages of every vehicle',
  'vehicle.send': 'Send commands, modes and messages to vehicles',
  'params.write': 'Write parameters',
  plan: 'Read and change the plan on the PLAN screen',
} as const
export type Permission = keyof typeof permissions

/** plugin.json, beside the plugin's main file. */
export const manifest = z.strictObject({
  name: z.string().min(1),
  version: z.string().default('1.0'),
  author: z.string().default(''),
  /** an ES module whose default export is a Plugin; it may import files beside it */
  main: z.string().regex(/^(?!\/)(?!.*\.\.)[\w./ -]+\.m?js$/, 'a .js or .mjs file in the plugin’s folder').default('index.js'),
  permissions: z.array(z.enum(Object.keys(permissions) as [Permission, ...Permission[]])).default([]),
  /** settings of the app it reads and writes under their own names; its own need no mention */
  settings: z.array(z.string()).default([]),
})
export type Manifest = z.infer<typeof manifest>

export interface Plugin {
  /** Before anything else. false: it does not want to run, as in TP. */
  init?(host: PluginHost): boolean | void | Promise<boolean | void>
  /** The place to add to the interface. false takes it out again. */
  loaded?(host: PluginHost): boolean | void | Promise<boolean | void>
  /** `loopRateHz` times a second, 100 at most; the next one waits until this one is done. 0 or nothing: never. */
  loop?(host: PluginHost): void | Promise<void>
  loopRateHz?: number
  /** When it is turned off. What it added to the interface goes by itself. */
  exit?(host: PluginHost): void | Promise<void>
}

export interface LatLng { lat: number; lng: number }
export interface CommandAnswer { outcome: 'accepted' | 'rejected' | 'timeout' | 'sent'; result?: number | undefined; text: string }
export interface VehicleRef { key: string; sysid: number; compid: number; firmware: string }
export interface Message<T = Record<string, unknown>> { name: string; vehicle: VehicleRef; time: number; data: T }
/** MISSION_ITEM's fields; degrees and meters */
export interface MissionItem { command: number; frame: number; p1: number; p2: number; p3: number; p4: number; lat: number; lng: number; alt: number }
export type Off = () => void

export type Tone = 'good' | 'caution' | 'bad'
/** What a tab or a page shows, from the top down. */
export type Control =
  | { type: 'text'; text: string; tone?: Tone | undefined }
  | { type: 'value'; label: string; value: string | number; tone?: Tone | undefined }
  | { type: 'gauge'; label: string; value: number; min: number; max: number; unit?: string }
  | { type: 'button'; label: string; onPress: () => void; look?: 'primary' | 'danger'; disabled?: boolean }
  | { type: 'check'; label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }
  | { type: 'field'; label: string; value: string; onChange: (value: string) => void }
  | { type: 'select'; label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }
  | { type: 'table'; columns: string[]; rows: (string | number)[][] }
  | { type: 'row'; items: Control[] }
  | { type: 'card'; title: string; items: Control[] }
export interface Panel { set(controls: Control[]): void; remove: Off }
export interface MenuItem { label: string; onSelect?: () => void; checked?: boolean; items?: MenuItem[] }
/** A right-click menu's item, told where the map was pressed (TP FDMenuMapPosition). */
export interface MapMenuItem { label: string; onSelect?: (at: LatLng) => void; checked?: boolean; items?: MapMenuItem[] }
export type HudPart = 'heading' | 'speed' | 'altitude' | 'attitude' | 'xtrack' | 'link' | 'aoa' | 'battery' | 'gps' | 'vibe' | 'ekf' | 'prearm' | 'wp' | 'wind'
export interface Marker { id: string; at: LatLng; label?: string; color?: string; onClick?: () => void }

export interface PluginHost {
  /**
   * The selected vehicle's state under TP's names, in the units the settings choose: `host.cs['roll']`. A value that is not
   * known is undefined. Nothing is asked of the vehicle by reading it.
   */
  readonly cs: Readonly<Record<string, unknown>>
  /** TP Host.comPort.MAV; undefined with nothing connected */
  readonly vehicle: VehicleRef | undefined
  readonly vehicles: readonly VehicleRef[]
  onVehicle(cb: (vehicle: VehicleRef | undefined) => void): Off

  readonly mavlink: {
    /** TP SubscribeToPacketType: every message of these names, at most 50 of each a second from each vehicle. vehicle.read */
    subscribe(names: readonly string[], cb: (m: Message) => void): Off
    /** One message as the fields of its definition. Nobody waits for an answer. vehicle.send */
    send(name: string, fields: Record<string, unknown>, vehicle?: VehicleRef): Promise<void>
    /** TP doCommand: COMMAND_LONG, with the vehicle's answer. vehicle.send */
    command(command: number, params?: readonly number[], vehicle?: VehicleRef): Promise<CommandAnswer>
    setMode(mode: string, vehicle?: VehicleRef): Promise<CommandAnswer>
    arm(arm: boolean, o?: { force?: boolean; vehicle?: VehicleRef }): Promise<CommandAnswer>
    /** Guided mode to a place, meters above home. vehicle.send */
    flyTo(at: LatLng, alt: number, vehicle?: VehicleRef): Promise<void>
  }
  readonly params: {
    /** as the planner has it, without asking the vehicle */
    get(name: string): Promise<number | undefined>
    /** params.write */
    set(name: string, value: number): Promise<void>
  }
  /** The mission on the PLAN screen, home left out. It is not written to the vehicle. Permission: plan */
  readonly plan: {
    items(): Promise<MissionItem[]>
    /** one step to undo; at the end, or before the item `at` */
    add(items: readonly MissionItem[], at?: number): Promise<void>
  }
  readonly settings: {
    get(key: string): Promise<string | undefined>
    set(key: string, value: string | null): Promise<void>
  }

  readonly ui: {
    /** TP AddAction: an entry of the Actions tab's list */
    addAction(label: string, run: () => void): Off
    /** TP FDMenuMap, FDMenuHud and FPMenuMap. Adding one with the same label replaces it. */
    addMapMenu(item: MapMenuItem): Off
    addHudMenu(item: MenuItem): Off
    addPlanMenu(item: MapMenuItem): Off
    /** A tab of the FLY screen, kept in the person's arrangement under `id` */
    addTab(id: string, title: string): Panel
    /** TP AddPluginViewPage: a page of SETUP or CONFIG. `needs`: greyed until there is one */
    addPage(screen: 'setup' | 'config', id: string, title: string, needs?: 'vehicle' | 'link' | 'none'): Panel
    /** "Alt+G". The app's own keys come first. */
    addShortcut(keys: string, description: string, run: () => void): Off
    message(title: string, text: string): Promise<void>
    confirm(title: string, text: string, action: string): Promise<boolean>
    prompt(title: string, label: string, value?: string): Promise<string | null>
    toast(title: string, text?: string, tone?: Tone): void
    speak(text: string): void
  }
  /** Drawn on the FLY map. Features take `color`, `width`, `fill` and `opacity` from their properties. */
  readonly map: {
    setLayer(id: string, data: GeoJSON.FeatureCollection | undefined): void
    setMarkers(id: string, markers: readonly Marker[]): void
  }
  readonly hud: {
    /** TP OnCustomPaint: called about ten times a second while the HUD is in view, on an empty picture its size that is laid over it. */
    onPaint(draw: (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number) => void): Off
    /** What the HUD leaves out */
    hide(parts: readonly HudPart[]): void
    /** TP CustomEkfRenderer and CustomVibeRenderer: another word in the place of EKF or VIBE, and what pressing it does. undefined: the HUD's own. */
    setIcon(slot: 'ekf' | 'vibe', icon: { text: string; color: string; onPress?: () => void } | undefined): void
  }
  log(...what: unknown[]): void
}
