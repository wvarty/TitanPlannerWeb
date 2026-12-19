import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

export const windows: AppWindow[] = [{
  id: 'plugins', title: 'Plugins', width: 760, View: lazy(() => import('./Manager.tsx')),
  tool: { group: 'Developer', text: 'Turn plugins on and off, and see what they may do' }, keywords: 'plugin extension add-on manager permissions',
}]
