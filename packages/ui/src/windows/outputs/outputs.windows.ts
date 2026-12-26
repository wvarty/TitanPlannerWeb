import { createElement, type ComponentType } from 'react'
import { lazy } from '../../components/lazy.ts'
import type { AppWindow } from '../registry.ts'
import './start.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
const group = 'Outputs & Links' as const

export const windows: AppWindow[] = [
  { id: 'mirror', title: 'MAVLink Mirror', width: 620, popOut: { width: 640, height: 640 }, keywords: 'serial output passthrough forward tcp udp second ground station', View: later(() => import('./Mirror.tsx')), tool: { group, text: 'Copies the vehicle’s connection to other programs' } },
  { id: 'nmea', title: 'NMEA', width: 420, popOut: { width: 440, height: 420 }, keywords: 'serial output gps position sentences', View: later(() => import('./Nmea.tsx')), tool: { group, text: 'Sends the vehicle’s position as a GPS would' } },
  { id: 'cot', title: 'Cursor on Target', width: 640, popOut: { width: 660, height: 720 }, keywords: 'tak atak wintak multicast serial output', View: later(() => import('./Cot.tsx')), tool: { group, text: 'Shows the vehicles in TAK' } },
  { id: 'microdrones', title: 'microdrones', width: 420, popOut: { width: 440, height: 360 }, keywords: 'serial output md downlink', View: later(() => import('./Microdrones.tsx')), tool: { group, text: 'Sends the vehicle’s state in the microdrones downlink format' } },
  { id: 'followme', title: 'Follow Me', width: 420, popOut: { width: 440, height: 440 }, keywords: 'gps nmea guided', View: later(() => import('./FollowMe.tsx')), tool: { group, text: 'The vehicle follows a GPS on this computer' } },
  { id: 'movingbase', title: 'Moving Base', width: 420, popOut: { width: 440, height: 440 }, keywords: 'gps nmea rally boat', View: later(() => import('./MovingBase.tsx')), tool: { group, text: 'Shows where this computer’s GPS is, and takes the rally point along' } },
  { id: 'supportproxy', title: 'Support Proxy', desktopOnly: true, width: 420, popOut: { width: 440, height: 360 }, keywords: 'ardupilot remote help share link', View: later(() => import('./SupportProxy.tsx')), tool: { group, text: 'Lets somebody who helps from elsewhere see and control the vehicle' } },
  { id: 'signing', title: 'MAVLink Signing', width: 560, popOut: { width: 580, height: 620 }, keywords: 'authkeys key passphrase secure signed', View: later(() => import('./Signing.tsx')), tool: { group, text: 'Keys that keep others from controlling the vehicle' } },
  { id: 'webserver', title: 'Web Server', desktopOnly: true, width: 480, popOut: { width: 500, height: 480 }, keywords: 'http google earth kml websocket browser hud', View: later(() => import('./WebServer.tsx')), tool: { group, text: 'The vehicle for browsers, Google Earth and other programs' } },
  { id: 'ssh', title: 'SSH Terminal', desktopOnly: true, width: 760, popOut: { width: 780, height: 560 }, keywords: 'shell companion computer raspberry console', View: later(() => import('./Ssh.tsx')), tool: { group, text: 'A shell on a companion computer' } },
  { id: 'remoteid', title: 'Remote ID', width: 520, popOut: { width: 540, height: 720 }, keywords: 'open drone id odid faa operator emergency', View: later(() => import('./RemoteId.tsx')), tool: { group, text: 'Who flies and from where, for the vehicle’s transmitter' } },
]
