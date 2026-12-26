import { expect, it } from 'vitest'
import { calls, failures, idOf, named, updated, versionOf, withoutKeys } from '../src/analytics/events.ts'

it('what is said of a call is of the app’s own words: no port, address, file, place or name', () => {
  const secret = 'SECRET', at = { lat: -27.123456, lng: 153.654321, alt: 82 }
  const asked = {
    vehicle: secret, transport: { kind: 'tcp', host: secret, port: 5760, path: secret, url: secret, label: secret }, path: `/home/${secret}/flight.bin`, file: secret, name: secret, items: [at, at], values: [{ name: secret, value: 3 }],
    source: { kind: 'rtsp', url: secret, path: secret }, to: { host: secret }, from: { host: secret }, photos: [{ path: secret, ...at }], view: `window:${secret} of mine`, type: 0, action: 'start', kind: 'path', device: secret, port: secret, ...at,
  }
  const answered = { firmware: 'ArduCopter', versionString: `ArduCopter ${secret} V4.6.1 (3fc7011a)`, serialString: secret, board: { name: secret }, result: 'installed', outcome: 'accepted', text: secret }
  // SITL's `vehicle` is one of its four kinds, not a vehicle's key
  const given = (method: string) => (method.startsWith('sitl.') ? { ...asked, vehicle: 'copter' } : asked)
  const told = [...Object.entries(calls).map(([m, c]) => c(given(m), answered)), ...Object.entries(failures).map(([m, f]) => f(given(m)))]
  expect(told.length).toBeGreaterThan(25)
  const said = JSON.stringify(told)
  for (const s of [secret, '27.12', '153.65', '5760', '3fc7011a']) expect(said).not.toContain(s)
  expect(calls['link.connect']!(asked, answered)).toEqual({ name: 'vehicle_connected', props: { link: 'tcp', read_only: false, firmware: 'ArduCopter', firmware_version: '4.6.1' } })
  expect(calls['plan.write']!(asked, undefined)?.props).toMatchObject({ type: 'mission', items: 2 })
  expect(calls['logs.open']!(asked, undefined)?.props).toEqual({ type: 'bin' })
})
it('a plugin’s page has no name, and a version is only its number', () => {
  expect([idOf('failsafe'), idOf('plugin_mine_tab'), idOf('My own page')]).toEqual(['failsafe', 'plugin', 'plugin'])
  expect([versionOf('ArduPlane V4.7.0-dev-smith'), versionOf(''), versionOf(undefined)]).toEqual(['4.7.0', undefined, undefined])
})
it('what an event is of is in its name', () => {
  expect([named('plan', 'opened'), named('setup', 'failsafe', 'opened'), named('mode', 'Alt Hold', 'set'), named('hud', '16:9', 'chosen'), named(undefined, 'output_started')]).toEqual(['plan_opened', 'setup_failsafe_opened', 'mode_alt_hold_set', 'hud_16_9_chosen', 'output_started'])
  expect(calls['video.start']!({ source: { kind: 'rtsp', url: 'SECRET' } }, undefined)).toEqual({ name: 'video_rtsp_started' })
})
it('an update is told once, with the versions it was from and to', () => {
  expect(updated('0.5.0.84', '0.5.0.100', '0.5.0.100')).toEqual({ name: 'update_installed', props: { from: '0.5.0.84', to: '0.5.0.100', on_start: true } })
  expect(updated('0.5.0.84', '0.6.0.101', '0.5.0.84')?.props).toMatchObject({ on_start: false })
  // the first start, the same version again, an older one
  for (const last of ['', '0.5.0.84', '0.5.0.90']) expect(updated(last, '0.5.0.84', '')).toBeUndefined()
})
it('a joined phone’s key to the laptop, which is in the page’s address, stays here', () => {
  expect(withoutKeys({ $current_url: 'http://192.168.4.84:14590/#join?t=5b11', $session_entry_url: 'https://a.example/?x=1#join?t=5b11', $pathname: '/', $el_text: 'Waypoint #3', $timezone: 'Europe/Paris', $screen_width: 440 }))
    .toEqual({ $current_url: 'http://192.168.4.84:14590/', $session_entry_url: 'https://a.example/?x=1', $pathname: '/', $el_text: 'Waypoint #3', $timezone: 'Europe/Paris', $screen_width: 440 })
})
