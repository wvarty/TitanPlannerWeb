import { useRef } from 'react'
import { useGlide } from '../theme/motion.ts'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { resolved } from '../theme/theme.ts'
import { useDisplay } from '../stores/display.ts'
import { useSetting } from '../stores/settings.ts'
import { useT } from '../components/text.ts'
import { useShellActions } from './actions.ts'
import { navigate, screens, useNavigation } from './navigation.ts'

export const themeKey = 'ui_theme'

export function Rail() {
  const t = useT()
  const box = useRef<HTMLElement>(null)
  useGlide(box, ':scope>[aria-current]', [{ of: '::before' }])
  const now = useNavigation((s) => s.screen)
  const tools = useShellActions((s) => s.tools)
  const { displaySimulation } = useDisplay()
  const [theme, setTheme] = useSetting(themeKey, 'dark')
  const other = resolved(theme as 'dark' | 'light' | 'system') === 'dark' ? 'light' : 'dark'
  return (
    <nav className="rail" ref={box} aria-label="Screens">
      <span className="mark"><Icon name="td-mark" size={22} label="Titan Dynamics" /></span>
      {screens.filter((s) => s !== 'sitl' || displaySimulation).map((s) => (
        <button key={s} type="button" className="rl" aria-current={s === now ? 'page' : undefined} onClick={() => navigate(s)}><Icon name={s satisfies IconName} size={20} />{t(s.toUpperCase())}</button>
      ))}
      <span className="grow" />
      <button type="button" className="rl sm" aria-label={`Use the ${other} theme`} onClick={() => setTheme(other)}><Icon name={other === 'light' ? 'sun' : 'moon'} size={19} />{other.toUpperCase()}</button>
      <button type="button" className="rl sm" disabled={!tools} onClick={tools}><Icon name="tools" size={19} />TOOLS</button>
    </nav>
  )
}
