import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useGlide } from '../theme/motion.ts'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { useLook } from '../theme/theme.ts'
import { useDisplay } from '../stores/display.ts'
import { writeSetting } from '../stores/settings.ts'
import { modeKey } from '../stores/themes.ts'
import { cx } from '../components/cx.ts'
import { useT } from '../components/text.ts'
import { useShellActions } from './actions.ts'
import { listed, navigate, useNavigation } from './navigation.ts'

/**
 * The logo, and the screens under it. The theme says whether they are always there or hidden until asked for (`reveal`), and whether
 * they lie over the page or it makes room (`mode`). Hidden, they come in while the mouse is on the logo, at the window's left edge or on them, from the keyboard while the focus is, and with a press on the logo until one outside.
 */
export function Rail({ mode, reveal }: { mode: 'push' | 'overlay'; reveal: 'always' | 'hover' }) {
  const hides = reveal === 'hover'
  const [over, setOver] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // not for a mouse on its way past the logo, nor away for one that cuts a corner
  const soon = (to: boolean) => {
    clearTimeout(timer.current)
    if (to !== over) timer.current = setTimeout(() => setOver(to), to ? 60 : 250)
  }
  const enter = (to: boolean) => (e: PointerEvent) => { if (e.pointerType === 'mouse') soon(to) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (!over) return
    const press = (e: globalThis.PointerEvent) => { if (!(e.target as Element).closest('.rails')) setOver(false) }
    window.addEventListener('pointerdown', press)
    return () => { window.removeEventListener('pointerdown', press) }
  }, [over])
  const t = useT()
  const box = useRef<HTMLElement>(null)
  useGlide(box, ':scope>[aria-current]', [{ of: '::before' }])
  const now = useNavigation((s) => s.screen)
  const tools = useShellActions((s) => s.tools)
  const { displaySimulation, displayPlannerSettings } = useDisplay()
  const light = useLook((s) => s.light), other = light ? 'dark' : 'light'
  return (
    <div
      className="rails" data-lies={mode === 'overlay' || undefined} onPointerEnter={enter(true)} onPointerLeave={enter(false)}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) soon(true) }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) soon(false) }}
      onKeyDown={(e) => { if (e.key === 'Escape' && over) setOver(false) }}
    >
      {hides
        ? <button type="button" className="mark" aria-label="Show the screens" aria-expanded={over} onClick={() => { clearTimeout(timer.current); setOver(true) }}><Icon name="td-mark" size={22} /></button>
        : <span className="mark"><Icon name="td-mark" size={22} label="Titan Dynamics" /></span>}
      {hides && <i className="edge" />}
    <nav className={cx('rail', over && 'over')} ref={box} data-part="nav" aria-label="Screens">
      {listed.filter((s) => s !== 'sitl' || displaySimulation).map((s) => (
        <button key={s} type="button" className="rl" data-part="nav-item" aria-current={s === now ? 'page' : undefined} onClick={() => navigate(s)}><Icon name={s satisfies IconName} size={20} />{t(s.toUpperCase())}</button>
      ))}
      <span className="grow" />
      <button type="button" className="rl sm" disabled={!tools} onClick={tools}><Icon name="tools" size={19} />TOOLS</button>
      <button type="button" className="rl sm" aria-label={`Use the ${other} theme`} onClick={() => writeSetting(modeKey, other)}><Icon name={other === 'light' ? 'sun' : 'moon'} size={19} />{other.toUpperCase()}</button>
      {/* the planner's own settings, under the theme's button: TP's CONFIG > Planner */}
      {displayPlannerSettings && <button type="button" className="rl sm" data-part="nav-item" aria-current={now === 'settings' ? 'page' : undefined} onClick={() => navigate('settings')}><Icon name="gear" size={19} />{t('SETTINGS')}</button>}
    </nav>
    </div>
  )
}
