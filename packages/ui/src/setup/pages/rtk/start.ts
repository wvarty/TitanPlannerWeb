/** Starting and stopping the corrections, from the page or the command line. */
import type { RtkReceiver, RtkSource, RtkStatus } from '@tgcs/core/api/rtk.ts'
import { formatBasePos, parseBasePos } from '@tgcs/core/rtcm/positions.ts'
import { create } from 'zustand'
import { useEffect } from 'react'
import { showError } from '../../../components/index.ts'
import { editor } from '../../../plan/context.ts'
import { desktop, link, readSetting, writeSetting } from '../../../stores/index.ts'

export const Ublox = 'UBlox M8P/F9P', Septentrio = 'Septentrio', Unicore = 'Unicore UM982'
export const networks = { 'UDP Host': 'UDP, sent to this computer', 'UDP Client': 'UDP, from another computer', 'TCP Client': 'TCP, from another computer', NTRIP: 'NTRIP service' } as const
const key = (name: string) => `SerialInjectGPS_${name}`
/** TP's settings, with the values it starts with */
export const keys = {
  port: key('port'), baud: key('baud'), auto: key('autoconfig'), type: key('AutoConfigType'), accuracy: key('SIAcc'), seconds: key('SITime'), newer: key('m8p_130p'),
  fixed: key('SeptentrioFixedPosition'), lat: key('SeptentrioFixedAtitude'), lng: key('SeptentrioFixedLongitude'), alt: key('SeptentrioFixedAltitude'),
  gps: key('SeptentrioGPS'), glonass: key('SeptentrioGLONASS'), galileo: key('SeptentrioGalileo'), beidou: key('SeptentrioBeiDou'), level: key('SeptentrioRTCMLevel'), interval: key('SeptentrioRTCMInterval'),
  position: 'base_pos', ntrip: 'NTRIP_url', tcpHost: 'TCP_host', tcpPort: 'TCP_port', udpHost: 'UDP_host', udpPort: 'UDP_port',
} as const
export const levels = ['Lite', 'Basic', 'Full'] as const
/** not kept, as in TP */
export const useNtrip = create(() => ({ gga: true, v1: false }))

export const septentrioPosition = () => readSetting(keys.fixed, false) ? { lat: readSetting(keys.lat, 0), lng: readSetting(keys.lng, 0), alt: readSetting(keys.alt, 0) } : null
export const septentrioCorrections = () => ({
  gps: readSetting(keys.gps, true), glonass: readSetting(keys.glonass, true), galileo: readSetting(keys.galileo, true), beidou: readSetting(keys.beidou, true),
  level: levels[readSetting(keys.level, 1)] ?? 'Basic', interval: readSetting(keys.interval, 1),
})
export const surveyOptions = () => ({ accuracy: readSetting(keys.accuracy, 2), seconds: readSetting(keys.seconds, 60), shorter: !readSetting(keys.newer, true) })
function receiver(): RtkReceiver | null {
  if (!readSetting(keys.auto, true)) return null
  const type = readSetting(keys.type, Ublox)
  if (type === Septentrio) return { type: 'septentrio', position: septentrioPosition(), corrections: septentrioCorrections() }
  if (type === Unicore) return { type: 'unicore' }
  return { type: 'ublox', ...surveyOptions(), position: parseBasePos(readSetting(keys.position, '')) ?? null }
}
function source(): RtkSource {
  const chosen = readSetting(keys.port, '')
  const need = (v: string, what: string) => {
    if (!v.trim()) throw new Error(`Enter the ${what} first.`)
    return v.trim()
  }
  switch (chosen) {
    case '': throw new Error('Choose where the corrections come from.')
    case 'NTRIP': {
      // PLAN's home
      const home = editor.home
      const { gga, v1 } = useNtrip.getState()
      return { kind: 'ntrip', url: need(readSetting(keys.ntrip, ''), 'address of the NTRIP service'), v1, position: gga, home: home ? { lat: home.lat, lng: home.lng, alt: home.alt } : null }
    }
    case 'UDP Host': return { kind: 'udp', port: readSetting(keys.udpPort, 14550) }
    case 'UDP Client': return { kind: 'udpcl', host: need(readSetting(keys.udpHost, '127.0.0.1'), 'address'), port: readSetting(keys.udpPort, 14550) }
    case 'TCP Client': return { kind: 'tcp', host: need(readSetting(keys.tcpHost, '127.0.0.1'), 'address'), port: readSetting(keys.tcpPort, 5760) }
    default: return { kind: 'serial', path: chosen, baud: readSetting(keys.baud, 115200) }
  }
}
export async function start(): Promise<void> {
  const { logDir } = await desktop.call('app.info', {})
  await link.call('rtk.start', { source: source(), receiver: receiver(), logDir })
}
/** The command line's `-rtk`: an NTRIP address, or a port to go on with as it was set up. TP MainV2.cs OnLoad. */
export function startAtLaunch(what: string): void {
  writeSetting(keys.port, /http|ntrip/i.test(what) ? 'NTRIP' : what)
  if (/http|ntrip/i.test(what)) writeSetting(keys.ntrip, what)
  void start().catch((e) => showError('RTK/GPS Inject', e))
}
export const setPosition = (p: Parameters<typeof formatBasePos>[0] | undefined): void => writeSetting(keys.position, p ? formatBasePos(p) : null)

export const useRtk = create<{ status: RtkStatus | undefined }>(() => ({ status: undefined }))
export function useRtkStatus(): RtkStatus | undefined {
  useEffect(() => {
    const off = link.on('rtk', (status) => useRtk.setState({ status }))
    link.call('rtk.status', {}).then((status) => useRtk.setState({ status }), () => undefined)
    return off
  }, [])
  return useRtk((s) => s.status)
}
