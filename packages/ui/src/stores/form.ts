import { create } from 'zustand'
import { onSettings, readSetting } from './settings.ts'

/** What the interface is laid out for: a mouse and keyboard, or touch on a phone or a tablet. spec/docs/13-mobile.md, "Which layout" */
export type Form = 'desktop' | 'phone' | 'tablet'
/** SETTINGS: Auto, Desktop or Touch */
export const FORM = 'Interface_Form'
export const forms = ['Auto', 'Desktop', 'Touch'] as const
/** a phone's shorter side is under this, in CSS px */
const TABLET = 600

/** `coarse`: the main pointer is a finger. */
export function formOf(chosen: string, coarse: boolean, width: number, height: number): Form {
  if (chosen === 'Desktop' || (chosen !== 'Touch' && !coarse)) return 'desktop'
  return Math.min(width, height) < TABLET ? 'phone' : 'tablet'
}

export const useForm = create<{ form: Form; upright: boolean }>(() => ({ form: 'desktop', upright: false }))
export const useTouch = (): boolean => useForm((s) => s.form !== 'desktop')
export const isTouch = (): boolean => useForm.getState().form !== 'desktop'

/** One value for the whole interface, on the root as `data-form` and `data-upright`, from the first render on. */
export function startForm(): void {
  const coarse = matchMedia('(pointer: coarse)')
  const look = () => {
    // the keyboard on the screen takes from the height, and is no reason to lay it all out again
    const typing = document.activeElement?.matches('input, textarea, [contenteditable]') === true
    const now = useForm.getState()
    const form = typing && now.form !== 'desktop' && coarse.matches ? now.form : formOf(readSetting(FORM, 'Auto'), coarse.matches, innerWidth, innerHeight)
    const upright = typing && form !== 'desktop' ? now.upright : innerHeight > innerWidth
    if (form !== now.form || upright !== now.upright) useForm.setState({ form, upright })
    const root = document.documentElement
    root.dataset['form'] = form
    root.toggleAttribute('data-touch', form !== 'desktop')
    root.toggleAttribute('data-upright', upright)
  }
  look()
  addEventListener('resize', look)
  coarse.addEventListener('change', look)
  onSettings(look)
}
