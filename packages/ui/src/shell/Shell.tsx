import './Shell.css'
import './password.tsx'
import { Activity, Suspense, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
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
import { useField, useVehicles } from '../stores/vehicles.ts'
import { turn, turns, useArrive, usePanel } from '../theme/motion.ts'
import { useConnectionRules, useNavRules, usePageTransitions } from '../theme/panels.ts'
import { views } from './views.tsx'
import { useTouch } from '../stores/form.ts'
import { TouchShell } from './touch/TouchShell.tsx'
import { useTouchState } from './touch/state.ts'

const pages: Record<Screen, ComponentType> = {
  fly: lazy(() => import('../fly/index.tsx')),
  plan: lazy(() => import('../plan/index.tsx')),
  setup: lazy(() => import('../setup/index.tsx')),
  sitl: lazy(() => import('../sitl/index.tsx')),
  help: lazy(() => import('../help/index.tsx')),
  settings: lazy(() => import('../settings/index.tsx')),
}

export function Shell() {
  const now = useNavigation((s) => s.screen)
  const [seen, setSeen] = useState<readonly Screen[]>([now])
  if (!seen.includes(now)) setSeen([...seen, now])
  const touch = useTouch(), under = useTouchState((s) => s.page !== undefined)
  // the screen in sight. With Page transition animations on, beside the list of screens, it gives way to the one chosen, both moving
  // (motion.ts turn); otherwise the one chosen is there at once, and fades in
  const [moving] = usePageTransitions(), turned = moving && !touch
  const [last, setLast] = useState(now), shown = turned ? last : now
  useLayoutEffect(() => {
    if (last === now) return
    if (turned) turn(screens.indexOf(now) > screens.indexOf(last) ? 'down' : 'up', () => setLast(useNavigation.getState().screen))
    else setLast(now)
  }, [turned, last, now])
  const arrive = useArrive(shown, screens.indexOf(shown), 'y', 0)
  useEffect(() => { preload(Object.values(pages)) }, [])
  const [panel, setPanel] = useState(false)
  const connecting = useConnects((s) => s.list.find((c) => !c.quiet && !c.canceling))
  const connected = useVehicles((s) => Object.keys(s.vehicles).length > 0), armed = useField('armed', false), nav = useNavRules()
  useShortcut('F2', 'Open the FLY screen', () => navigate('fly'))
  useShortcut('F3', 'Open the PLAN screen', () => navigate('plan'))
  // TP's F4 is its CONFIG, which is in SETUP here
  useShortcut('F4', 'Open the SETUP screen', () => navigate('setup'))
  useParamKeys()
  useMapKeys()
  useToolKeys()
  useOutputKeys()
  useConnectKeys()
  const stage = screens.filter((s) => seen.includes(s)).map((s) => {
    const Page = pages[s]
    return (
      // a screen that was left keeps its state; its effects stop until it is opened again
      <Activity key={s} mode={s === shown && !(touch && under) ? 'visible' : 'hidden'}>
        <main className="screen" ref={s === shown && !(turned && turns()) ? arrive : undefined} aria-label={s.toUpperCase()}><ErrorBoundary name={s.toUpperCase()}><Suspense fallback={null}><Page /></Suspense></ErrorBoundary></main>
      </Activity>
    )
  })
  const progress = connecting && <ProgressDialog title={`Connecting to ${connecting.label}`} percent={connecting.percent} text={connecting.text} onCancel={() => connecting.cancel()} />
  if (touch) return <><TouchShell>{stage}</TouchShell>{progress}</>
  return (
    <div className={cx('app', windows && 'own-bar')} data-part="app" data-nav={nav.mode} data-reveal={nav.reveal} data-connected={connected || undefined} data-armed={armed || undefined}>
      <Rail {...nav} />
      <div className="main">
        <TopBar panelOpen={panel} onTogglePanel={() => setPanel(!panel)} />
        <div className="stage-area">
          {stage}
          <Side open={panel} onClose={() => setPanel(false)} />
        </div>
      </div>
      {progress}
    </div>
  )
}

/** The Connection panel, at the page's right side: over it or beside it, as the theme has it. */
function Side({ open, onClose }: { open: boolean; onClose(): void }) {
  const box = useRef<HTMLElement & HTMLDivElement>(null), { mode } = useConnectionRules(), lies = mode === 'overlay'
  const [there, setThere] = useState(open)
  if (open && !there) setThere(true)
  usePanel(box, open, () => setThere(false), mode)
  // it stays over the page while that is used: its own button in the top bar and its Close take it away, by the maintainer
  // what lies over the page is glass, and only the glass itself can fade; what makes room moves with the gap beside it
  return (open || there) && <div className="side" ref={lies ? undefined : box} data-lies={lies || undefined}><ConnectionPanel {...(lies && { ref: box })} going={!open} onClose={onClose} /></div>
}

/** A window with one thing in it. */
export function PopOut({ view }: { view: string }) {
  const View = Object.hasOwn(views, view) ? views[view] : undefined
  if (!View) return <div className="app"><EmptyState icon="warn" title="Nothing to show">There is no “{view}”.</EmptyState></div>
  const all = <ErrorBoundary name="This window"><Suspense fallback={null}><View /></Suspense></ErrorBoundary>
  // what is a pane or a window elsewhere gets all of this one, and scrolls when it needs more
  return <div className="app">{/^(window|fly):/.test(view) ? <div className={cx('popped col grow', view.startsWith('window:') ? 'pad' : 'page')}>{all}</div> : all}</div>
}
