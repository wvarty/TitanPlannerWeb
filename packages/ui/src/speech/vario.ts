/** The climb as a tone: higher and quicker when climbing, long and low when sinking. TP ExtLibs/Utilities/Vario.cs. */
import { create } from 'zustand'
import { readField } from '../stores/vehicles.ts'

/** TP's Beep for a climb rate, in m/s: the tone in Hz, how long in ms, and the wait after it. Undefined while it is level. */
export function beepOf(climb: number): { hz: number; ms: number; gap: number } | undefined {
  if (!(Math.abs(climb) > 0.3)) return undefined
  const note = climb * 30 + 700
  // Console.Beep takes 37 to 32767 Hz; a fast climb would leave nothing to hear
  return climb > 0 ? { hz: Math.min(8000, note), ms: Math.max(40, 300 - Math.trunc(climb * 5)), gap: 20 } : { hz: Math.max(100, note - 50), ms: 600, gap: 0 }
}

export const useVario = create(() => ({ running: false }))
let audio: AudioContext | undefined
let timer: ReturnType<typeof setTimeout> | undefined

function step(): void {
  if (!audio) return
  const b = beepOf(readField('climbrate') ?? 0)
  if (b) {
    const tone = audio.createOscillator(), volume = audio.createGain()
    const t = audio.currentTime, end = t + b.ms / 1000
    tone.frequency.value = b.hz
    // without a click at either end
    volume.gain.setValueAtTime(0, t)
    volume.gain.linearRampToValueAtTime(0.2, t + 0.01)
    volume.gain.setValueAtTime(0.2, end - 0.01)
    volume.gain.linearRampToValueAtTime(0, end)
    tone.connect(volume).connect(audio.destination)
    tone.start(t)
    tone.stop(end)
  }
  timer = setTimeout(step, b ? b.ms + b.gap : 100)
}
export function toggleVario(): void {
  const running = !useVario.getState().running
  useVario.setState({ running })
  clearTimeout(timer)
  if (running) {
    audio ??= new AudioContext()
    void audio.resume()
    step()
  } else void audio?.suspend()
}
