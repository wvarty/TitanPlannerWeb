/** The Video tab's line across the top (src/fly/video/status.ts). TP FlightPlannerVideoOptions.cs UpdateStatus and PlayingState. */
import { expect, test } from 'vitest'
import type { VideoStatus } from '@tgcs/core/api/services-video.ts'
import { statusText } from '../src/fly/video/status.ts'

const of = (s: Partial<VideoStatus>): VideoStatus => ({ channel: 'hud', run: 1, state: 'playing', name: 'RTSP stream', source: { kind: 'rtsp', url: 'rtsp://127.0.0.1:8554/video' }, width: 1280, height: 720, quiet: 0, error: '', ...s })
test('says what plays, in TP’s words', () => {
  expect(statusText(of({ state: 'off', source: null, name: '', width: 0, height: 0 }))).toEqual({ text: 'No video started' })
  expect(statusText(of({ state: 'connecting', width: 0, height: 0 }))).toEqual({ text: 'RTSP stream · connecting…', tone: 'caution' })
  expect(statusText(of({}))).toEqual({ text: 'RTSP stream · 1280 × 720', tone: 'good' })
  expect(statusText(of({ state: 'error', error: 'The server has no such stream', source: null }))).toEqual({ text: 'The server has no such stream', tone: 'bad' })
})
test('a stream that is dead is not said to play', () => {
  // quiet: the last picture is seconds old
  expect(statusText(of({ quiet: 4 }))).toEqual({ text: 'RTSP stream · no video for 4 s', tone: 'caution' })
  // being taken up again, with the size it had still known
  expect(statusText(of({ state: 'connecting', error: 'The stream stopped' }))).toEqual({ text: 'RTSP stream · The stream stopped · trying again', tone: 'caution' })
  // and back
  expect(statusText(of({ state: 'playing' })).tone).toBe('good')
})
