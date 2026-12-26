/** The script that runs, as every window sees it. */
import { create } from 'zustand'
import type { ScriptRun } from '@tgcs/core/api/scripts.ts'
import { say, hush } from '../../speech/speaker.ts'
import { link } from '../../stores/clients.ts'
import { readSetting } from '../../stores/settings.ts'

const KEEP = 200_000
interface Scripts { path: string | undefined; run: ScriptRun | null; output: string }
export const useScripts = create<Scripts>(() => ({ path: undefined, run: null, output: '' }))

/** The end of it: a terminal's "\r" starts its line again. */
export const joined = (a: string, b: string): string => (a + b.replace(/\r\n/g, '\n')).slice(-KEEP).replace(/[^\n]*\r(?=[^\n])/g, '')
/** TP "Script Status: ..." */
export const statusOf = (run: ScriptRun | null): { text: string; tone: 'good' | 'bad' | undefined } =>
  run === null ? { text: 'No Script Running', tone: undefined }
    : run.outcome === 'running' ? { text: 'Running', tone: 'good' }
      : run.outcome === 'error' ? { text: 'Stopped by an error', tone: 'bad' }
        : { text: run.outcome === 'aborted' ? 'Aborted' : 'Finished', tone: undefined }
/** 00:42, 1:00:42 */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}

let follows = false
export function followScripts(): void {
  if (follows) return
  follows = true
  link.on('script', (run) => { useScripts.setState((s) => ({ run, output: run.id === s.run?.id ? s.output : '', path: s.path ?? run.path })) })
  link.on('scriptOutput', ({ id, text }) => { useScripts.setState((s) => (s.run?.id === id ? { output: joined(s.output, text) } : s)) })
  link.onAttach(() => {
    link.call('scripts.state', {}).then(({ run, output }) => { useScripts.setState((s) => ({ run, output: joined('', output), path: s.path ?? run?.path })) }).catch(console.error)
  })
}

/** What a script asks of the app, done by the main window alone. TP MainV2.speechEngine and FlightPlanner.BUT_read_Click. */
export function serveScripts(): void {
  let speaks = false
  link.on('script', (run) => { if (run.outcome === 'running') speaks = false })
  link.on('scriptAsks', (a) => {
    if ('speech' in a) speaks = a.speech
    else if ('speak' in a) {
      if (a.speak === '') hush()
      else if (speaks || readSetting('speechenable', false)) say(a.speak, 'script')
    } else void import('../../plan/transfer.tsx').then((m) => m.readPlan()).catch(console.error)
  })
}
