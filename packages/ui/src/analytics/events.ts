/**
 * The app's own events, each with what is said of it: words of the app's own, not a position, a file, an address or a vehicle's id. TP ExtLibs/Utilities/Tracking.cs, Utilities/FlightTracking.cs; docs/adr/0019-statistics.md
 */
import { compareVersions } from '@tgcs/core/updates/release.ts'
export type Props = Readonly<Record<string, string | number | boolean | undefined>>
export interface Event { name: string; props?: Props }
type Any = Readonly<Record<string, unknown>>
const of = (v: unknown): Any => (typeof v === 'object' && v !== null ? (v as Any) : {})
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const count = (v: unknown): number | undefined => (Array.isArray(v) ? v.length : typeof v === 'number' ? v : undefined)

/** "ArduCopter V4.6.1 (3fc7011a)" is 4.6.1: a build of somebody's own has more in its name */
export const versionOf = (s: unknown): string | undefined => /\d+\.\d+(?:\.\d+)?/.exec(text(s) ?? '')?.[0]
/**
 * What an event is of is in its name (plan_opened), not only in what is said of it: PostHog's lists show the name alone. Only what is one
 * of a short list of the app's own is put there.
 */
export const named = (...parts: (string | undefined)[]): string => parts.filter(Boolean).join('_').toLowerCase().replace(/[^a-z\d]+/g, '_').replace(/^_|_$/g, '')
/** a plugin's name is its writer's */
export const idOf = (id: string): string => (/^[\w-]{1,40}$/.test(id) && !id.startsWith('plugin') ? id : 'plugin')
/** `last`: the version that ran before, '' when none did. `tried`: the one that was installed as the app was opened, else it was by hand. */
export const updated = (last: string, version: string, tried: string): Event | undefined =>
  last !== '' && compareVersions(version, last) > 0 ? { name: 'update_installed', props: { from: last, to: version, on_start: tried === version } } : undefined
const missions = ['mission', 'fence', 'rally']
const planned = (p: Any, items: unknown): Props => ({ type: missions[Number(p['type'] ?? 0)], items: count(items) })

/** `r`: what it was answered */
type Tell = (p: Any, r: unknown) => Event | undefined
const simply = (name: string, props?: (p: Any, r: unknown) => Props): Tell => (p, r) => ({ name, ...(props && { props: props(p, r) }) })
/** Counted when they are done. What the app asks by itself is not among them. */
export const calls: Readonly<Record<string, Tell>> = {
  'link.connect': simply('vehicle_connected', (p, r) => ({ link: text(of(p['transport'])['kind']), read_only: p['readOnly'] === true, firmware: text(of(r)['firmware']), firmware_version: versionOf(of(r)['versionString']) })),
  'link.disconnect': simply('vehicle_disconnected'),
  'sitl.start': simply('sitl_started', (p) => ({ vehicle: text(p['vehicle']), count: 1, simulated_radio: p['radio'] !== undefined, speedup: count(p['speedup']) })),
  'sitl.startSwarm': simply('sitl_started', (p) => ({ vehicle: text(p['vehicle']), count: count(p['count']), one_link: p['oneLink'] === true })),
  'plan.write': simply('plan_written', (p) => ({ ...planned(p, p['items']), method: text(p['method']) })),
  'plan.read': simply('plan_read', (p, r) => planned(p, r)),
  'params.write': simply('params_written', (p) => ({ count: count(p['values']) })),
  'vehicle.setMode': (p, r) => ({ name: named('mode', text(p['mode']), 'set'), props: { mode: text(p['mode']), outcome: text(of(r)['outcome']) } }),
  'compass.calibrate': (p) => (p['action'] === 'start' ? { name: 'compass_calibrated' } : undefined),
  'accel.calibrate': simply('accelerometer_calibrated'),
  'compassmot.run': simply('compassmot_run'),
  'motor.test': simply('motor_tested'),
  // TP's name for it
  'firmware.install': simply('firmware_upload', (_, r) => ({ result: text(of(r)['result']), way: 'bootloader' })),
  'firmware.installDfu': simply('firmware_upload', () => ({ way: 'dfu' })),
  'logs.open': simply('log_opened', (p) => ({ type: /\.(bin|log|tlog|rlog)$/i.exec(text(p['path']) ?? '')?.[1]?.toLowerCase() })),
  'logs.analyze': simply('log_analyzed'),
  'dataflash.download': simply('log_downloaded'),
  'playback.open': simply('playback_opened'),
  'video.start': (p) => ({ name: named('video', text(of(p['source'])['kind']), 'started') }),
  'offline.download': simply('offline_map_downloaded'),
  'rtk.start': simply('rtk_started'),
  'swarm.run': (p) => ({ name: named('swarm', text(p['kind']), 'run') }),
  'scripts.run': simply('script_run'),
  'output.start': (p) => ({ name: named(text(p['id']), 'output_started') }),
  'mirror.add': simply('mirror_output_started'),
  'tracker.start': simply('antenna_tracker_started'),
  'geotag.tag': simply('photos_geotagged', (p) => ({ count: count(p['photos']) })),
  'window.popOut': (p) => ({ name: named(idOf((text(p['view']) ?? '').replace(/^\w+:/, '')), 'popped_out') }),
  // before it: the app closes for it
  'update.download': simply('update_downloaded'),
}
/** These are counted when they fail too, without why: the text could name a port or a file. */
export const failures: Readonly<Record<string, (p: Any) => Event>> = {
  'link.connect': (p) => ({ name: 'connect_failed', props: { link: text(of(p['transport'])['kind']) } }),
  'sitl.start': (p) => ({ name: 'sitl_failed', props: { vehicle: text(p['vehicle']) } }),
  'sitl.startSwarm': (p) => ({ name: 'sitl_failed', props: { vehicle: text(p['vehicle']) } }),
  'plan.write': (p) => ({ name: 'plan_write_failed', props: planned(p, p['items']) }),
  'firmware.install': () => ({ name: 'firmware_upload_failed', props: { way: 'bootloader' } }),
  'firmware.installDfu': () => ({ name: 'firmware_upload_failed', props: { way: 'dfu' } }),
}

/** The settings whose change is counted, with the value, which is one of a list of the app's own. */
export const settings: Readonly<Record<string, string>> = {
  ui_theme: 'color_mode', HUD_Style: 'hud', Interface_Form: 'interface', language: 'language', MapType: 'map', distunits: 'distance_units', speedunits: 'speed_units', altunits: 'altitude_units',
}

/** A joined phone's address has its key to the laptop after the #: docs/adr/0017-joined-devices.md. PostHog's own option for it leaves some of them. */
export const withoutKeys = (props: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(props).map(([k, v]) => [k, typeof v === 'string' && /^\w+:\/\//.test(v) ? v.replace(/#.*$/s, '') : v]))
