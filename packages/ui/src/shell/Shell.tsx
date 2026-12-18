import './Shell.css'
import './password.tsx'
import { Activity, lazy, Suspense, useState, type ComponentType } from 'react'
import { ProgressDialog } from '../components/Dialog.tsx'
import { cx } from '../components/cx.ts'
import { EmptyState } from '../components/EmptyState.tsx'
import { ConnectionPanel } from '../connection/ConnectionPanel.tsx'
import { useConnects } from '../stores/connect.ts'
import { ErrorBoundary } from './ErrorBoundary.tsx'
import { useConnectKeys } from '../connection/keys.ts'
import { navigate, screens, useNavigation, type Screen } from './navigation.ts'
import { Rail } from './Rail.tsx'
import { useShortcut } from './shortcuts.ts'
import { useMapKeys } from '../windows/maps/open.ts'
import { useParamKeys } from '../params/keys.ts'
import { useToolKeys } from '../tools/open.ts'
import { useOutputKeys } from '../windows/outputs/open.ts'
import { TopBar } from './TopBar.tsx'
import { views } from './views.tsx'

const pages: Record<Screen, ComponentType> = {
  fly: lazy(() => import('../fly/index.tsx')),
  plan: lazy(() => import('../plan/index.tsx')),
  setup: lazy(() => import('../setup/index.tsx')),
  config: lazy(() => import('../config/index.tsx')),
  sitl: lazy(() => import('../sitl/index.tsx')),
  help: lazy(() => import('../help/index.tsx')),
}

export function Shell() {
  const now = useNavigation((s) => s.screen)
  const [seen, setSeen] = useState<readonly Screen[]>([now])
  if (!seen.includes(now)) setSeen([...seen, now])
  const [panel, setPanel] = useState(false)
  const connecting = useConnects((s) => s.list.find((c) => !c.quiet && !c.canceling))
  useShortcut('F2', 'Open the FLY screen', () => navigate('fly'))
  useShortcut('F3', 'Open the PLAN screen', () => navigate('plan'))
  useShortcut('F4', 'Open the CONFIG screen', () => navigate('config'))
  useParamKeys()
  useMapKeys()
  useToolKeys()
  useOutputKeys()
  useConnectKeys()
  return (
    <div className="app">
      <Rail />
      <div className="main">
        <TopBar panelOpen={panel} onTogglePanel={() => setPanel(!panel)} />
        <div className="stage-area">
          {screens.filter((s) => seen.includes(s)).map((s) => {
            const Page = pages[s]
            return (
              // a screen that was left keeps its state; its effects stop until it is opened again
              <Activity key={s} mode={s === now ? 'visible' : 'hidden'}>
                <main className="screen" aria-label={s.toUpperCase()}><ErrorBoundary name={s.toUpperCase()}><Suspense fallback={null}><Page /></Suspense></ErrorBoundary></main>
              </Activity>
            )
          })}
          {panel && <ConnectionPanel onClose={() => setPanel(false)} />}
        </div>
      </div>
      {connecting && <ProgressDialog title={`Connecting to ${connecting.label}`} percent={connecting.percent} text={connecting.text} onCancel={() => connecting.cancel()} />}
    </div>
  )
}

/** A window with one thing in it. */
export function PopOut({ view }: { view: string }) {
  const View = Object.hasOwn(views, view) ? views[view] : undefined
  if (!View) return <div className="app"><EmptyState icon="warn" title="Nothing to show">There is no “{view}”.</EmptyState></div>
  const all = <ErrorBoundary name="This window"><Suspense fallback={null}><View /></Suspense></ErrorBoundary>
  // what is a pane or a window elsewhere gets all of this one, and scrolls when it needs more
  return <div className="app">{/^(window|fly):/.test(view) ? <div className={cx('popped col grow', view.startsWith('window:') ? 'pad' : 'page')}>{all}</div> : all}</div>
}
