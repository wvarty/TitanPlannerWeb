/** Every firmware TP's own list names, kept in the History folder. TP temp.cs but_getfw_Click; Utilities/Firmware.cs getFWList. */
import type { FirmwareHistory } from '@tgcs/core/api/services-firmware.ts'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { downloadFiles, get, type Fetch } from '../http.ts'

/** the second is for when the first can't be had */
const LISTS = ['https://github.com/ArduPilot/binary/raw/master/Firmware/firmware2.xml', 'https://firmware.ardupilot.org/Tools/MissionPlanner/Firmware/firmware2.xml']
/** as many files at once */
const AT_ONCE = 4
const FIELD = /(<(url[\w-]*)>)\s*(https?:\/\/[^<\s]+)\s*(<\/\2>)/g

/** Its place on the server as a place in a folder, with nothing in it that leads out or that Windows can't have. */
const placeOf = (url: string): string[] =>
  new URL(url).pathname.split('/').filter(Boolean).map((part) => {
    let name = part
    try { name = decodeURIComponent(part) } catch { /* as it is */ }
    // eslint-disable-next-line no-control-regex
    return name.replace(/[<>:"\\/|?*\x00-\x1f]/g, '_').replace(/^\.+$/, '_')
  })
const plain = (xml: string) => xml.replaceAll('&amp;', '&')

export async function downloadHistory(fetch: Fetch, folder: string, signal: AbortSignal, progress: (p: { percent: number; text: string }) => void): Promise<FirmwareHistory> {
  progress({ percent: -1, text: 'Downloading the list of firmware' })
  let xml: string | undefined
  for (const url of LISTS) {
    try {
      const text = new TextDecoder().decode((await get(fetch, url, { signal })).data)
      if (text.search(FIELD) >= 0) {
        xml = text
        break
      }
    } catch {
      signal.throwIfAborted()
    }
  }
  if (xml === undefined) throw new Error("The list of firmware couldn't be downloaded. Check the internet connection.")
  // the same file is there for several boards
  const urls = [...new Set([...xml.matchAll(FIELD)].map((m) => plain(m[3]!)))]
  const failed: string[] = []
  let next = 0, done = 0
  const worker = async () => {
    while (next < urls.length) {
      const url = urls[next++]!
      progress({ percent: (done / urls.length) * 100, text: `${done} of ${urls.length}: ${basename(new URL(url).pathname)}` })
      try {
        await downloadFiles(fetch, [{ url, path: join(folder, ...placeOf(url)) }], signal)
      } catch {
        signal.throwIfAborted()
        failed.push(url)
      }
      done++
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
  // the list itself, with where each file is in the folder
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'firmware2.xml'), xml.replace(FIELD, (_, open: string, _name, url: string, close: string) => `${open}${placeOf(plain(url)).join('/').replaceAll('&', '&amp;')}${close}`))
  return { folder, files: urls.length - failed.length, failed }
}
