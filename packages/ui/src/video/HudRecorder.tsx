import { useEffect } from 'react'
import { useHud } from '../fly/hud/HudPane.tsx'
import { useSetting } from '../stores/settings.ts'
import { hudNow } from './recording.ts'
import { OVERLAY } from './store.ts'

/** The HUD as it is now, for the recording, whatever screen is open. */
export default function HudRecorder() {
  const { data, options, aspect } = useHud()
  const [marks] = useSetting(OVERLAY, true)
  useEffect(() => { hudNow.current = { data, options, free: aspect === 'free', marks } }, [data, options, aspect, marks])
  useEffect(() => () => { hudNow.current = null }, [])
  return null
}
