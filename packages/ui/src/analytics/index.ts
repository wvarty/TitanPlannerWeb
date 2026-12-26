/**
 * Anonymous usage statistics, to PostHog, as TP's (ExtLibs/Utilities/Tracking.cs) and with its opt-out. Nothing waits for them, and what
 * can't be sent is dropped. What is counted: events.ts. docs/adr/0019-statistics.md
 */
import type { PostHog } from 'posthog-js/dist/module.no-external'
import { useLaptop } from '../connection/laptop.ts'
import { useNavigation } from '../shell/navigation.ts'
import { useTouchState } from '../shell/touch/state.ts'
import { inBrowser, nativeLinks } from '../stores/browser.ts'
import { desktop, link as linkHost, onCalls } from '../stores/clients.ts'
import { useForm } from '../stores/form.ts'
import { onSettings, readSetting, writeSetting } from '../stores/settings.ts'
import { themeKey } from '../stores/themes.ts'
import { onFields, readField, readFields, readParam, useLinks, useVehicles } from '../stores/vehicles.ts'
import { builtin } from '../theme/builtin.ts'
import { calls, failures, idOf, named, settings, updated, versionOf, withoutKeys, type Props } from './events.ts'
import { onTrack, track } from './track.ts'

/** public, and can only add events */
const KEY = 'phc_spZjNQipXdXqWB8Mw6HiE3fzTUQYZPmU5MsteHNAwJkn', HOST = 'https://us.i.posthog.com'
/** TP's own */
export const optOutKey = 'analyticsoptout'
const refused = (): boolean => readSetting(optOutKey, false)
/** what the build is for: 'release', or a development build */
declare const TGCS_CHANNEL: string | undefined

let client: PostHog | undefined, loading = false
const waiting: { name: string; props: Props; at: Date }[] = []

/** `main`: the app's window, not one that was popped out of it. Never in `pnpm dev`, with made-up vehicles, or in the app's tests. */
export async function startStatistics(main: boolean): Promise<void> {
  if (import.meta.env.DEV || navigator.webdriver || new URLSearchParams(location.search).has('fake')) return
  const info = await desktop.call('app.info', {})
  if (info.test) return
  const load = () => {
    if (refused()) waiting.length = 0
    else if (!client && !loading) void begin(info.version)
  }
  onTrack((name, props) => {
    if (refused()) return
    if (client) client.capture(name, props)
    else if (waiting.length < 100) waiting.push({ name, props, at: new Date() })
  })
  onCalls((method, params, answer) => {
    const tell = Object.hasOwn(calls, method) ? calls[method] : undefined, failed = Object.hasOwn(failures, method) ? failures[method] : undefined
    if (!tell && !failed) return
    answer.then((r) => tell?.(params, r), (e: unknown) => (e instanceof Error && e.name === 'AbortError' ? undefined : failed?.(params)))
      .then((e) => e && track(e.name, e.props), console.error)
  })
  if (main) {
    track('app_started')
    // a page is not installed
    if (!inBrowser || nativeLinks()) {
      const last = readSetting('last_version', ''), update = updated(last, info.version, readSetting('update_tried', ''))
      if (update) track(update.name, update.props)
      if (last !== info.version) writeSetting('last_version', info.version)
    }
    follow()
  }
  onSettings(load)
  // after what the person waits for
  setTimeout(load, 3000)
}

async function begin(version: string): Promise<void> {
  loading = true
  try {
    // whole, so that no program is fetched from anywhere
    const { default: posthog } = await import('posthog-js/dist/module.no-external')
    posthog.init(KEY, {
      api_host: HOST, person_profiles: 'identified_only', persistence: 'localStorage', disable_external_dependency_loading: true, advanced_disable_flags: true,
      // the screens are not pages: they have events of their own
      autocapture: true, capture_pageview: false, capture_pageleave: true, disable_session_recording: true, disable_surveys: true, disable_capture_url_hashes: true,
      before_send: (e) => (e === null || refused() ? null : { ...e, properties: withoutKeys({ ...e.properties, ...now() }) }),
    })
    posthog.register({ app_version: version, app: nativeLinks() ? 'android' : inBrowser ? 'browser' : 'desktop', channel: typeof TGCS_CHANNEL === 'string' && TGCS_CHANNEL === 'release' ? 'release' : 'development' })
    client = posthog
    for (const { name, props, at } of waiting.splice(0)) posthog.capture(name, props, { timestamp: at })
  } catch (e) {
    console.warn('No statistics are sent', e)
  } finally {
    loading = false
  }
}

const themeNow = (): string => {
  const id = readSetting(themeKey, '')
  return id === '' ? 'default' : builtin.has(id) ? id : 'own'
}
/** What each event has with it: where the person was. */
const now = (): Props => ({ $screen_name: useNavigation.getState().screen, form: useForm.getState().form, theme: themeNow(), joined_to_laptop: useLaptop.getState().status === 'joined' })

/** What is counted without a call of its own. */
function follow(): void {
  track(named(useNavigation.getState().screen, 'opened'))
  useNavigation.subscribe((s, was) => {
    if (s.screen !== was.screen) track(named(s.screen, 'opened'), { from: was.screen })
    const page = s.pages[s.screen]
    if (page !== undefined && page !== was.pages[s.screen]) track(named(s.screen, idOf(page), 'opened'))
  })
  useTouchState.subscribe((s, was) => { if (s.page && s.page !== was.page) track(named(s.page, 'panel_opened')) })
  useLaptop.subscribe((s, was) => { if (s.status === 'joined' && was.status === 'joining') track('laptop_joined', { role: s.role }) })

  const read = () => Object.fromEntries(Object.keys(settings).map((k) => [k, readSetting(k, '')]))
  let theme = themeNow(), kept = read(), optedOut = refused(), themed = 0
  onSettings(() => {
    const next = read(), chosen = themeNow()
    const back = optedOut && !refused()
    optedOut = refused()
    if (chosen !== theme) themed = Date.now()
    if (chosen !== theme && !back) track(named('theme', chosen, 'chosen'), { from: theme })
    // the HUD that a theme brings is not chosen
    for (const [key, setting] of Object.entries(settings)) if (next[key] !== kept[key] && !back && !(key === 'HUD_Style' && Date.now() - themed < 1000)) {
      const value = /^[\w .:-]{1,40}$/.test(next[key]!) ? next[key]! : 'other'
      track(named(setting, value, 'chosen'), { setting, value })
    }
    theme = chosen
    kept = next
  })
  linkHost.on('paramsLoaded', ({ key, count, ms, by }) => track('params_loaded', { count, seconds: Math.round(ms / 10) / 100, mavftp: by === 'mavftp', link: useLinks.getState().links[useVehicles.getState().vehicles[key]?.linkId ?? '']?.kind }))
  followFlights()
}

/**
 * TP's vehicle_armed and vehicle_disarmed, whoever armed it, but not one in a log that is played. And the links that are lost in the air:
 * the link quality gets to 0 with 10 s of nothing heard, or with the port gone (core CurrentState).
 */
function followFlights(): void {
  const armed = new Map<string, { at: number; quality: number }>()
  onFields(() => {
    const { vehicles } = useVehicles.getState(), { links } = useLinks.getState()
    for (const key of armed.keys()) if (!(key in vehicles)) armed.delete(key)
    for (const v of Object.values(vehicles)) {
      const is = readField<boolean>('armed', v.key), link = links[v.linkId]
      if (is === undefined || link?.kind === 'file') continue
      // `sitl` as TP FlightTracking.cs has it
      const props = () => ({ link: link?.kind, firmware: v.firmware, firmware_version: versionOf(v.versionString), sitl: (readParam('SIM_RATE_HZ', v.key) ?? readParam('SIM_SPEEDUP', v.key)) !== undefined, vehicles_connected: Object.keys(vehicles).length })
      const flight = armed.get(v.key), seconds = () => Math.round((Date.now() - flight!.at) / 1000), quality = readField('linkqualitygcs', v.key) ?? 0
      if (is && !flight) {
        armed.set(v.key, { at: Date.now(), quality })
        track('vehicle_armed', { ...props(), mode: String(readFields(v.key)['mode'] ?? '') })
      } else if (!is && flight) {
        track('vehicle_disarmed', { ...props(), armed_seconds: seconds() })
        armed.delete(v.key)
      } else if (flight) {
        if (quality === 0 && flight.quality > 0) track('link_lost', { ...props(), reason: link?.state === 'closed' ? 'link_closed' : 'no_telemetry', armed_seconds: seconds() })
        flight.quality = quality
      }
    }
  })
}
