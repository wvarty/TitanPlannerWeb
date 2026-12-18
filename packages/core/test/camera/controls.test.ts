import { describe, expect, it } from 'vitest'
import { autoSources, autoVideo } from '../../src/camera/auto.ts'
import { ALT, clashes, CONTROL, defaultControls, keyText, mouseText, movement, parseControls, pressed, SHIFT } from '../../src/camera/controls.ts'
import { addressSource, hereLinkUrl, nativeSource, pipelineSource, rtpPipeline, streamPipeline, streamSource, withScheme } from '../../src/camera/stream.ts'

describe('gimbal controls', () => {
  const c = defaultControls, keys = (s: string) => new Set([...s].map((k) => k.charCodeAt(0)))
  it('moves by the held keys at the speed of the modifier', () => {
    expect(movement(c, keys('W'), 0)).toEqual({ pitch: 5, yaw: 0, zoom: 0 })
    expect(movement(c, keys('SA'), SHIFT)).toEqual({ pitch: -25, yaw: -25, zoom: 0 })
    expect(movement(c, keys('DE'), CONTROL)).toEqual({ pitch: 0, yaw: 1, zoom: 1 })
    expect(movement(c, keys('WSAD'), 0)).toEqual({ pitch: 0, yaw: 0, zoom: 0 })
    expect(movement(c, keys('Q'), SHIFT | ALT)).toEqual({ pitch: 0, yaw: 0, zoom: -1 })
    expect(movement({ ...c, SlewUp: 0 }, new Set([0]), 0).pitch).toBe(0)
  })
  it('acts on the exact combination only', () => {
    expect(pressed(c, 70 | ALT)).toEqual(['TakePicture'])
    expect(pressed(c, 70)).toEqual([])
    expect(pressed(c, 72)).toEqual(['Home'])
    expect(pressed(c, 65)).toEqual([])
  })
  it('reads TP’s setting, and what is wrong in it as the default', () => {
    const p = parseControls('{"SlewLeft":37,"ZoomSpeed":"x","MoveCameraToMouseLocation":{"Item1":65536,"Item2":2097152},"Later":1}')
    expect(p).toMatchObject({ SlewLeft: 37, SlewRight: 68, ZoomSpeed: 1, MoveCameraToMouseLocation: { Item1: SHIFT, Item2: 2097152 } })
    expect(parseControls('no')).toEqual(defaultControls)
    expect(keyText(p.SlewLeft)).toBe('Left')
    expect(keyText(c.TakePicture)).toBe('Alt+F')
    expect(keyText(0)).toBe('')
    expect(mouseText(p.MoveCameraToMouseLocation)).toBe('Shift+Right')
  })
  it('names what has the same binding', () => {
    expect(clashes(c, 'Retract', 78)).toEqual(['Neutral'])
    expect(clashes(c, 'Neutral', 78)).toEqual([])
    expect(clashes(c, 'Retract', 0)).toEqual([])
    expect(clashes(c, 'TrackObjectUnderMouse', { Item1: CONTROL, Item2: 1048576 })).toEqual(['Click Point-of-Interest'])
  })
})
describe('stream addresses', () => {
  it('takes an address by its scheme', () => {
    expect(addressSource('192.168.1.2/a')).toEqual({ kind: 'rtsp', url: 'rtsp://192.168.1.2/a' })
    expect(addressSource('udp://:5600')).toEqual({ kind: 'mpegts', port: 5600 })
    expect(addressSource('udp://@:5600')).toEqual({ kind: 'mpegts', port: 5600 })
    expect(addressSource('tcp://h:5')).toEqual({ kind: 'tcp', host: 'h', port: 5 })
    expect(addressSource('https://h/a/live.m3u8?x=1')?.kind).toBe('hls')
    expect(addressSource('http://h/a')?.kind).toBe('mjpeg')
    expect(addressSource('gopher://h')).toBeUndefined()
    expect(withScheme(' h/a ', 'http')).toBe('http://h/a')
    expect(hereLinkUrl('')).toBe('rtsp://192.168.43.1:8554/fpv_stream')
  })
  it('plays TP’s own pipelines without GStreamer, and leaves the others to it', () => {
    expect(nativeSource(rtpPipeline(5600, 'H265'))).toEqual({ kind: 'rtp', port: 5600, codec: 'H265' })
    expect(nativeSource('rtspsrc location=rtsp://h/x latency=41 ! application/x-rtp ! decodebin3 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink')).toEqual({ kind: 'rtsp', url: 'rtsp://h/x' })
    expect(pipelineSource('videotestsrc ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink').kind).toBe('pipeline')
    expect(pipelineSource('udpsrc port=5600 ! application/x-rtp, encoding-name=H264 ! rtph264depay ! avdec_h264 ! videoflip method=clockwise ! appsink name=outsink').kind).toBe('pipeline')
  })
  it('plays what VIDEO_STREAM_INFORMATION names (VIDEO_STREAM_TYPE)', () => {
    const s = (type: number, uri: string, encoding = 1) => streamSource({ type, encoding, uri } as never)
    expect(s(0, 'rtsp://h/x')).toEqual({ kind: 'rtsp', url: 'rtsp://h/x' })
    expect(s(1, '5600', 2)).toEqual({ kind: 'rtp', port: 5600, codec: 'H265' })
    expect(s(2, '10.0.0.1:7')).toEqual({ kind: 'tcp', host: '10.0.0.1', port: 7 })
    expect(s(3, '5000')).toEqual({ kind: 'mpegts', port: 5000 })
    expect(streamPipeline({ type: 0, encoding: 1, uri: 'rtsp://h/x' } as never)).toContain('appsink name=outsink')
  })
  it('listens on TP’s ports, and opens its streams only when they are on', () => {
    expect(autoSources(autoVideo('')).listen.map((l) => `${l.port} ${l.codec}`)).toEqual(['5000 H264', '5100 H264', '5600 H264', '5601 H265'])
    expect(autoSources(autoVideo('')).open).toEqual([])
    expect(autoSources(autoVideo('[]'))).toEqual({ listen: [], open: [] })
  })
})
