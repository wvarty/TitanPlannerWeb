/** Where the video comes from: this computer's services, or, on a device that joined a laptop, the laptop. */
import type { sharedVideoMethods, VideoServicesEvents } from '@tgcs/core/api/services-video.ts'
import type { Client } from '@tgcs/core/rpc/index.ts'
import { create } from 'zustand'
import { channel, services } from '../stores/clients.ts'

export const laptopVideo = channel<typeof sharedVideoMethods, VideoServicesEvents>()
export const useFromLaptop = create(() => ({ on: false }))
export const fromLaptop = (): boolean => useFromLaptop.getState().on

export type VideoFeed = Pick<Client<typeof sharedVideoMethods, VideoServicesEvents>, 'call'>
/** Called with what there is now, and with each that takes its place. */
export function onFeed(cb: (feed: VideoFeed) => void): () => void {
  const offs = [
    services.onAttach(() => { if (!fromLaptop()) cb(services) }), laptopVideo.onAttach(() => { if (fromLaptop()) cb(laptopVideo) }),
    useFromLaptop.subscribe(({ on }) => { if (!on) cb(services) }),
  ]
  return () => { for (const off of offs) off() }
}
