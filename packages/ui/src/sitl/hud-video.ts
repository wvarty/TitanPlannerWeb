/** A simulated vehicle's camera behind the HUD, as the Video tab's RTSP stream and its Start; what that had before comes back. */
import { startVideo, stopVideo, useVideo } from '../video/store.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'

/** What the Video tab had, kept over an end of the app. */
const BEFORE = 'SITL_VideoBefore'
interface Before { url: string; source: string; rtsp: string }
const before = (): Before | undefined => {
  try { return JSON.parse(readSetting(BEFORE, 'null')) as Before | null ?? undefined } catch { return undefined }
}

export async function playOnHud(url: string): Promise<void> {
  const kept = before()
  writeSetting(BEFORE, JSON.stringify({ url, source: kept?.source ?? readSetting('video_source', ''), rtsp: kept?.rtsp ?? readSetting('rtsp_url', '') } satisfies Before))
  writeSetting('video_source', 'Rtsp')
  writeSetting('rtsp_url', url)
  // the Video tab says how it goes
  await startVideo('hud', { kind: 'rtsp', url }).catch((e: unknown) => { console.error('The camera’s video didn’t start', e) })
}
/** The simulator ends, or did with the app. What a person has chosen since stays. */
export async function leaveHud(): Promise<void> {
  const kept = before()
  if (!kept) return
  writeSetting(BEFORE, null)
  if (readSetting('rtsp_url', '') === kept.url) {
    writeSetting('rtsp_url', kept.rtsp || null)
    if (readSetting('video_source', '') === 'Rtsp') writeSetting('video_source', kept.source || null)
  }
  const { source } = useVideo.getState().hud
  if (source?.kind === 'rtsp' && source.url === kept.url) await stopVideo('hud').catch(console.error)
}
