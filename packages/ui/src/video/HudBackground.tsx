import { VideoPicture } from './VideoPicture.tsx'
import { isShown, useVideo } from './store.ts'

/** The video behind the HUD. TP HUD.cs: cut to fit when the HUD's shape is free, else stretched to it. */
export function HudBackground({ free }: { free: boolean }) {
  const shown = useVideo((s) => isShown(s.hud))
  // it has to be there to receive the first picture, which is what makes it shown
  const on = useVideo((s) => s.hud.source !== null)
  return on ? <VideoPicture channel="hud" fit={free ? 'cover' : 'fill'} style={{ position: 'absolute', inset: 0, visibility: shown ? 'visible' : 'hidden' }} /> : null
}
/** While there is video the HUD leaves out its horizon. */
export const useHudVideo = (): boolean => useVideo((s) => isShown(s.hud))
