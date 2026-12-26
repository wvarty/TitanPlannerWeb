import { predict } from '@tgcs/core/outputs/adsb/index.ts'
import { desktop, link, readSetting } from '../../stores/index.ts'
import { onSettings } from '../../stores/settings.ts'
import { trafficConfig, useTraffic } from '../../map/airspace/traffic.ts'
import { identityOf } from './remoteid-identity.ts'
import { webConfig } from './web-config.ts'
import { startWebImages } from './web-images.ts'

const failed = (e: unknown) => { console.error('The link host was not configured', e) }
/** Tells the link host what the settings say of the outputs, now and when they change. The main window does this; a popped-out one has `view` in its address. */
function start(): void {
  let sent = '', web = '', who = ''
  const server = async () => {
    const c = await webConfig()
    if (web === (web = JSON.stringify(c))) return
    await link.call('web.configure', c)
  }
  const send = () => {
    server().catch(failed)
    const identity = identityOf(readSetting)
    if (who !== (who = JSON.stringify(identity))) link.call('remoteid.identity', identity).catch(failed)
    const c = trafficConfig((key, fallback) => readSetting(key, fallback))
    if (sent === (sent = JSON.stringify(c))) return
    link.call('traffic.configure', c).catch(failed)
  }
  link.onAttach(() => {
    sent = web = who = ''
    send()
    // so that the vehicles that sign are heard from the start
    void desktop.call('app.info', {}).then((i) => link.call('signing.load', { dataDir: i.dataDir })).catch(failed)
  })
  onSettings(send)
  startWebImages()
  // the planes of the feeds, for the warnings that are said; the vehicle's own it knows
  let last = 0
  useTraffic.subscribe(({ planes }) => {
    const now = Date.now()
    if (now - last < 2000 || !readSetting('speechadsbenabled', false)) return
    last = now
    const aircraft = planes.filter((p) => p.source !== 'vehicle' && !p.onGround && p.obstacle === undefined).map((p) => ({ ...predict(p, now), id: p.id })).map(({ id, lat, lng, alt }) => ({ id, lat, lng, alt }))
    if (aircraft.length) link.call('speech.traffic', { aircraft }).catch(failed)
  })
}
if (typeof location !== 'undefined' && !new URLSearchParams(location.search).has('view')) start()
