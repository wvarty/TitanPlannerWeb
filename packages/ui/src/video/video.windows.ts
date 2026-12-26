import { createElement, type ComponentType } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
const none = () => null
export const windows: AppWindow[] = [
  {
    id: 'gimbal-video', title: 'Gimbal Control', width: 640, popOut: { width: 600, height: 400 }, keywords: 'camera video mount pan tilt zoom stream', needsVehicle: true,
    View: later(() => import('./GimbalWindow.tsx')), tool: { group: 'Video', text: 'A gimbal’s video, with its control by mouse and keys' },
  },
  {
    id: 'osd-video', title: 'OSD Video', width: 640, keywords: 'overlay hud recorded film tlog', View: later(() => import('./OsdVideo.tsx')), tool: { group: 'Video', text: 'Overlay the HUD on a recorded video' },
  },
  {
    id: 'vlc-stream', title: 'VLC Stream', desktopOnly: true, View: none, keywords: 'rtsp play stream', run: () => import('./vlc-stream.ts').then((m) => m.playTyped()),
    tool: { group: 'Video', text: 'Play a stream by its address behind the HUD (TP plays it in VLC)' },
  },
]
