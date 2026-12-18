import { useCallback, useEffect, useRef, useState } from 'react'
import { readSetting, writeSetting } from '../../stores/settings.ts'

export interface Device { id: string; label: string }
export interface Format { width: number; height: number; fps: number }
/** What a camera offers comes as ranges; these are the sizes cameras have, as far as they lie in them. */
const sizes = [[3840, 2160], [2560, 1440], [1920, 1080], [1600, 1200], [1280, 960], [1280, 720], [1024, 768], [960, 540], [800, 600], [720, 576], [720, 480], [640, 480], [640, 360], [352, 288], [320, 240]] as const
export function formatsOf(c: { width?: { max?: number } | undefined; height?: { max?: number } | undefined; frameRate?: { max?: number } | undefined }): Format[] {
  const w = c.width?.max ?? 0, h = c.height?.max ?? 0, top = Math.round((c.frameRate?.max ?? 30) * 100) / 100
  const fits = sizes.filter(([x, y]) => x <= w && y <= h).map(([x, y]) => [x, y] as [number, number])
  if (w && h && !fits.some(([x, y]) => x === w && y === h)) fits.unshift([w, h])
  return fits.flatMap(([width, height]) => [top, ...(top > 30 ? [30] : [])].map((fps) => ({ width, height, fps })))
}

/** The capture devices, listed when they are first wanted. `video_device` and `video_options` are TP's: places in the lists. */
export function useCaptureDevices(wanted: boolean) {
  const [list, setList] = useState<Device[]>([])
  const [text, setText] = useState('Listing capture devices…')
  const [chosen, setChosen] = useState<Device>()
  const [formats, setFormats] = useState<Format[]>([])
  const [formatText, setFormatText] = useState('Choose a capture device')
  const [index, setIndex] = useState(0)
  const turn = useRef(0)

  const read = useCallback(async (d: Device) => {
    const mine = ++turn.current
    setChosen(d); setFormats([]); setFormatText('Reading formats…')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.id } } })
      const found = formatsOf(stream.getVideoTracks()[0]!.getCapabilities())
      stream.getTracks().forEach((t) => { t.stop() })
      if (mine !== turn.current) return
      setFormats(found); setFormatText(found.length ? '' : 'No formats: the device couldn’t be opened')
      setIndex(Math.min(Math.max(0, readSetting('video_options', 0)), Math.max(0, found.length - 1)))
    } catch { if (mine === turn.current) setFormatText('No formats: the device couldn’t be opened') }
  }, [])
  const refresh = useCallback(async () => {
    const mine = ++turn.current
    setList([]); setText('Listing capture devices…'); setChosen(undefined); setFormats([]); setFormatText('Choose a capture device')
    try {
      const all = async (): Promise<MediaDeviceInfo[]> => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
      let found = await all()
      // they have no names before the camera was allowed
      if (found.some((d) => !d.label)) { (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach((t) => { t.stop() }); found = await all() }
      if (mine !== turn.current) return
      const devices = found.map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }))
      setList(devices); setText(devices.length ? 'Choose a capture device' : 'No capture devices found')
      const last = devices[Math.max(0, readSetting('video_device', 0))] ?? devices[0]
      if (last) await read(last)
    } catch { if (mine === turn.current) setText('The capture devices couldn’t be listed') }
  }, [read])
  const listed = useRef(false)
  useEffect(() => { if (wanted && !listed.current) { listed.current = true; void refresh() } }, [wanted, refresh])
  return {
    list, text, chosen, formats, formatText, index, format: formats[index], refresh: () => void refresh(),
    choose: (id: string) => { const i = list.findIndex((d) => d.id === id); if (i >= 0) { writeSetting('video_device', i); writeSetting('video_options', 0); void read(list[i]!) } },
    chooseFormat: (i: number) => { setIndex(i); writeSetting('video_options', i) },
  }
}
