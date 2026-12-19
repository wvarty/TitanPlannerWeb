import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

/** TP InitialSetup.cs. */
export const pages: Page[] = [
  { id: 'advanced-tools', title: 'Tools', section: 'Advanced', order: 600, needs: 'none', View: lazy(() => import('./Tools.tsx')), keywords: 'mavlink inspector warnings mirror nmea signing follow me moving base anonymize fft spectrogram' },
  { id: 'terminal', title: 'Terminal', section: 'Advanced', order: 610, needs: 'none', display: 'displayTerminal', View: lazy(() => import('./Terminal.tsx')), keywords: 'nsh shell console serial port' },
  { id: 'repl', title: 'Script REPL', section: 'Advanced', order: 620, needs: 'link', display: 'displayREPL', View: lazy(() => import('./Repl.tsx')), keywords: 'lua scripting prompt' },
]
