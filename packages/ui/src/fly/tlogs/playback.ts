import { useEffect } from 'react'
import { create } from 'zustand'
import type { PlaybackInfo } from '@tgcs/core/api/link.ts'
import { clearTrack } from '../../map/index.ts'
import { link, selectVehicle, useLinks, useVehicles } from '../../stores/index.ts'

/** The log that is open. The link host has one at a time. */
export const usePlayback = create<{ info: PlaybackInfo | undefined }>(() => ({ info: undefined }))
const take = (info: PlaybackInfo) => usePlayback.setState({ info })
let following = false

function follow(): void {
  if (following) return
  following = true
  link.on('playback', take)
  link.on('linkRemoved', ({ id }) => {
    if (usePlayback.getState().info?.linkId === id) usePlayback.setState({ info: undefined })
  })
  // one opened before this page was, or in another window
  for (const l of Object.values(useLinks.getState().links)) if (l.state === 'playback') link.call('playback.set', { linkId: l.id }).then(take, console.error)
}
export function useFollowPlayback(): void {
  useEffect(follow, [])
}
/** A link to a vehicle that is armed. Playing a log meanwhile would show it in place of the one that flies. TP TelemetryLogs.PlaybackLocked. */
export const usePlaybackLocked = (armedOn: (vehicle: string) => boolean): boolean => {
  const links = useLinks((s) => s.links)
  return Object.values(links).some((l) => l.state === 'open' && l.vehicles.some(armedOn))
}

/** Opens a log, plays it, and looks at its vehicle. TP FlightData.LoadLogFile. */
export async function openLog(file: string): Promise<void> {
  const info = await link.call('playback.open', { file })
  take(info)
  clearTrack()
  lookAt(info.linkId)
  take(await link.call('playback.set', { linkId: info.linkId, playing: true }))
}
/** The vehicle whose log it is, once it is heard: the autopilot, not a ground station or a gimbal that came first. */
function lookAt(linkId: string): void {
  const find = () => {
    const mine = Object.values(useVehicles.getState().vehicles).filter((v) => v.linkId === linkId)
    const v = mine.find((x) => x.compid === 1) ?? undefined
    if (v) selectVehicle(v.key).catch(console.error)
    return v !== undefined
  }
  if (find()) return
  const stop = useVehicles.subscribe(() => {
    if (usePlayback.getState().info?.linkId !== linkId || find()) stop()
  })
}
export const setPlayback = async (change: { playing?: boolean; speed?: number; seek?: number }): Promise<void> => {
  const { info } = usePlayback.getState()
  if (!info) return
  // the line would join where it was with where it is put
  if (change.seek !== undefined) clearTrack()
  take(await link.call('playback.set', { linkId: info.linkId, ...change }))
  // played again, it is the log's vehicle that is looked at, as when it was opened
  if (change.playing === true) lookAt(info.linkId)
}
