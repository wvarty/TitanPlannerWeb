export type Theme = 'dark' | 'light' | 'system'
const os = window.matchMedia('(prefers-color-scheme: dark)')
let chosen: Theme = 'dark'

const apply = () => {
  document.documentElement.dataset['theme'] = resolved()
}
os.addEventListener('change', apply)

/** What is showing: "system" follows the OS. */
export function resolved(theme: Theme = chosen): 'dark' | 'light' {
  return theme === 'system' ? (os.matches ? 'dark' : 'light') : theme
}
export function applyTheme(theme: Theme): void {
  chosen = theme
  apply()
}
