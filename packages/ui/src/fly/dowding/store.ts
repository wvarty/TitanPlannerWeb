import { create } from 'zustand'
import type { DowdingState } from '@tgcs/core/api/dowding.ts'
import { link, readSetting } from '../../stores/index.ts'

const off = { running: false, status: 'Not connected', tone: 'off' as const }
export const useDowding = create<DowdingState>(() => ({ ...off, status: 'Stopped', ticks: [], target: null, tracker: off, cot: off }))
let listening = false, started = false
/** Once: what the link host has, and its changes; and TP Init's start at launch when Enable is ticked */
export function listen(): void {
  if (listening) return
  listening = true
  link.on('dowding', (s) => useDowding.setState(s, true))
  link.onAttach(() => {
    void link.call('dowding.state', {}).then((s) => {
      useDowding.setState(s, true)
      const server = readSetting('Dowding_server', ''), token = readSetting('Dowding_token', '')
      if (started || s.running || !readSetting('Dowding_enabled', false) || !server || !token) return
      started = true
      // TP: a problem shows in the window's status; the app is not stopped for it
      link.call('dowding.start', { server, token }).catch(() => {})
    }, () => {})
  })
}
