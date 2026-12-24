import './Shell.css'
import './password.tsx'
import { Activity, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { lazy, preload } from '../components/lazy.ts'
import { ProgressDialog } from '../components/Dialog.tsx'
import { cx } from '../components/cx.ts'
import { EmptyState } from '../components/EmptyState.tsx'
import { ConnectionPanel } from '../connection/ConnectionPanel.tsx'
import { useConnects } from '../stores/connect.ts'
import { ErrorBoundary } from './ErrorBoundary.tsx'
import { useConnectKeys } from '../connection/keys.ts'
import { navigate, screens, useNavigation, type Screen } from './navigation.ts'
import { Rail } from './Rail.tsx'
import { useShortcut, windows } from './shortcuts.ts'
import { useMapKeys } from '../windows/maps/open.ts'
import { useParamKeys } from '../params/keys.ts'
import { useToolKeys } from '../tools/open.ts'
import { useOutputKeys } from '../windows/outputs/open.ts'
import { TopBar } from './TopBar.tsx'
import { useVehicles } from '../stores/vehicles.ts'
import { useArrive, useSlide } from '../theme/motion.ts'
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
  const arrive = useArrive(now, screens.indexOf(now), 'y', 0)
  useEffect(() => { preload(Object.values(pages)) }, [])
  const [panel, setPanel] = useState(false)
  const connecting = useConnects((s) => s.list.find((c) => !c.quiet && !c.canceling))
  const flying = useVehicles((s) => Object.keys(s.vehicles).length > 0)
  useShortcut('F2', 'Open the FLY screen', () => navigate('fly'))
  useShortcut('F3', 'Open the PLAN screen', () => navigate('plan'))
  useShortcut('F4', 'Open the CONFIG screen', () => navigate('config'))
  useParamKeys()
  useMapKeys()
  useToolKeys()
  useOutputKeys()
  useConnectKeys()
  return (
    <div className={cx('app', windows && 'own-bar', flying && 'flying')}>
      <Rail floats={flying} />
      <div className="main">
        <TopBar panelOpen={panel} onTogglePanel={() => setPanel(!panel)} />
        <div className="stage-area">
          {screens.filter((s) => seen.includes(s)).map((s) => {
            const Page = pages[s]
            return (
              // a screen that was left keeps its state; its effects stop until it is opened again
              <Activity key={s} mode={s === now ? 'visible' : 'hidden'}>
                <main className="screen" ref={s === now ? arrive : undefined} aria-label={s.toUpperCase()}><ErrorBoundary name={s.toUpperCase()}><Suspense fallback={null}><Page /></Suspense></ErrorBoundary></main>
              </Activity>
            )
          })}
          <Side open={panel} onClose={() => setPanel(false)} />
        </div>
      </div>
      {connecting && <ProgressDialog title={`Connecting to ${connecting.label}`} percent={connecting.percent} text={connecting.text} onCancel={() => connecting.cancel()} />}
    </div>
  )
}

/** The Connection panel, over the page's right side. */
function Side({ open, onClose }: { open: boolean; onClose(): void }) {
  const box = useRef<HTMLElement>(null)
  const [there, setThere] = useState(open)
  if (open && !there) setThere(true)
  useSlide(box, open, () => setThere(false))
  // A press anywhere else closes it, by the maintainer. Not one on its own button in the top bar, which closes it itself, nor one in
  // what it opened: a menu, a list of choices, a window or a question.
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!open) return
    const press = (e: PointerEvent) => { if (!(e.target as Element).closest('.conn-panel, .conn, .pop, dialog, .toasts')) close.current() }
    // on its way down: a part of the page that keeps a press to itself is outside all the same
    window.addEventListener('pointerdown', press, true)
    return () => { window.removeEventListener('pointerdown', press, true) }
  }, [open])
  return (open || there) && <div className="side"><ConnectionPanel ref={box} going={!open} onClose={onClose} /></div>
}

/** A window with one thing in it. */
export function PopOut({ view }: { view: string }) {
  const View = Object.hasOwn(views, view) ? views[view] : undefined
  if (!View) return <div className="app"><EmptyState icon="warn" title="Nothing to show">There is no “{view}”.</EmptyState></div>
  const all = <ErrorBoundary name="This window"><Suspense fallback={null}><View /></Suspense></ErrorBoundary>
  // what is a pane or a window elsewhere gets all of this one, and scrolls when it needs more
  return <div className="app">{/^(window|fly):/.test(view) ? <div className={cx('popped col grow', view.startsWith('window:') ? 'pad' : 'page')}>{all}</div> : all}</div>
}
