import { Suspense } from 'react'
import { lazy } from '../components/lazy.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { wakeCamera } from './gimbal.ts'
import { useHudVideo } from './HudBackground.tsx'
import { useRecording } from './recording.ts'
import { toggleOverlay } from './store.ts'

const HudRecorder = lazy(() => import('./HudRecorder.tsx'))
/** What the video needs in the main window at all times. */
export function VideoHost() {
  useShortcut('Ctrl+Z', 'Ask the camera for its information and start its video stream', wakeCamera)
  const shown = useHudVideo(), recording = useRecording((s) => s.state !== 'off' || s.watchers > 0)
  // anew with each video: the last one to ask for a key has it, and the 3D map wants this one too
  return <><OverlayKey key={String(shown)} />{recording && <Suspense><HudRecorder /></Suspense>}</>
}
function OverlayKey() {
  useShortcut('Alt+H', 'Show the HUD’s marks over the video, and hide them', toggleOverlay)
  return null
}
