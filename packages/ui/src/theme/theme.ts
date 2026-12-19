import { spread } from './motion.ts'

export type Theme = 'dark' | 'light' | 'system'
const os = window.matchMedia('(prefers-color-scheme: dark)')
let chosen: Theme = 'dark'

const apply = () => {
  const root = document.documentElement
  // every color at once: those of the buttons would come after the rest
  root.classList.add('recolor')
  root.dataset['theme'] = resolved()
  void root.offsetWidth
  root.classList.remove('recolor')
}
os.addEventListener('change', apply)

/** What is showing: "system" follows the OS. */
export function resolved(theme: Theme = chosen): 'dark' | 'light' {
  return theme === 'system' ? (os.matches ? 'dark' : 'light') : theme
}
export function applyTheme(theme: Theme): void {
  chosen = theme
  const now = document.documentElement.dataset['theme']
  if (now === resolved()) return
  // the first one is simply there; one that is changed spreads from where it was
  if (now === undefined) apply()
  else spread(apply)
}
