/** Says things out loud with the system's voices, one after the other. TP Utilities/Speech.cs. */
import { link } from '../stores/clients.ts'
import { readSetting } from '../stores/settings.ts'

export interface Said { text: string; key?: string | undefined; link?: string | undefined }
/** What waits its turn: of those with the same key only the newest, in the place of the first. */
export class SpeechQueue {
  #waiting: Said[] = []
  add(s: Said): void {
    const same = s.key === undefined ? -1 : this.#waiting.findIndex((w) => w.key === s.key)
    if (same < 0) this.#waiting.push(s)
    else this.#waiting[same] = s
  }
  next(): Said | undefined { return this.#waiting.shift() }
  clear(): void { this.#waiting = [] }
  get length(): number { return this.#waiting.length }
}

export const voiceKey = 'speech_voice'
const queue = new SpeechQueue()
// held here: Chromium forgets an utterance nobody refers to, and never says it has ended
let now: SpeechSynthesisUtterance | undefined
let late: ReturnType<typeof setTimeout> | undefined

export const voices = (): SpeechSynthesisVoice[] => (typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices())

function next(): void {
  if (now || typeof speechSynthesis === 'undefined') return
  const s = queue.next()
  if (!s) return
  const u = new SpeechSynthesisUtterance(s.text)
  const chosen = readSetting(voiceKey, '')
  const voice = voices().find((v) => v.voiceURI === chosen)
  if (voice) {
    u.voice = voice
    u.lang = voice.lang
  }
  const done = () => {
    if (now !== u) return
    clearTimeout(late)
    now = undefined
    next()
  }
  u.onend = done
  u.onerror = done
  now = u
  // a system without voices may never answer
  late = setTimeout(done, 5000 + s.text.length * 150)
  speechSynthesis.speak(u)
}
export function say(text: string, key?: string): void {
  if (!text.trim()) return
  queue.add({ text, key })
  next()
}
/** Stops what is being said, and forgets what waits. */
export function hush(): void {
  queue.clear()
  clearTimeout(late)
  now = undefined
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
}
/** What a part of the interface has to say (a warning, a finished calibration): only while speech is on. */
export async function announce(text: string): Promise<void> {
  if (!readSetting('speechenable', false)) return
  say(await link.call('speech.preview', { text }).catch(() => text))
}

/** The main window says what the link host tells it to. */
export function startSpeech(): void {
  // a log played fast would be behind for minutes. TP FlightData.cs LogPlayBackSpeed
  const fast = new Set<string>()
  link.on('playback', (p) => {
    if (p.speed < 4) return void fast.delete(p.linkId)
    if (!fast.has(p.linkId)) hush()
    fast.add(p.linkId)
  })
  link.on('linkRemoved', ({ id }) => void fast.delete(id))
  link.on('say', ({ text, key, vehicle }) => {
    if (vehicle === undefined || !fast.has(vehicle.slice(0, vehicle.indexOf('/')))) say(text, key)
  })
  link.on('hush', hush)
  voices() // Chromium reads the list when it is first asked for
}
