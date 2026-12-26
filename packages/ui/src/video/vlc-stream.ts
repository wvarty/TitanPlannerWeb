import { addressSource } from '@tgcs/core/camera/stream.ts'
import { prompt, showError } from '../components/index.ts'
import { startVideo } from './store.ts'

/** TP's "VLC Stream" of the Tools window, without VLC. */
export async function playTyped(): Promise<void> {
  const text = await prompt({ title: 'VLC Stream', label: 'The stream’s address', value: 'rtsp://192.168.1.253:554/Streaming/Channels/1', action: 'Play', check: (t) => (addressSource(t) ? undefined : 'Like rtsp://host:554/stream, udp://:5600 or http://host/live.m3u8') })
  const source = text === null || text === undefined ? undefined : addressSource(text)
  if (source) await startVideo('hud', source).catch((e: unknown) => void showError('The video didn’t start', e))
}
