import './Tooltip.css'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { showLayer } from './layer.ts'
import { place } from './Popover.tsx'

/** Gives what is in it a tooltip. Most components here take `tip` or `label` instead; a plain element takes `data-tip`. */
export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  return <span className="tip-of" data-tip={text}>{children}</span>
}

/** Rendered once, by the app: shows the `data-tip` of what the pointer rests on or the keyboard reaches. */
export function TooltipHost() {
  const [tip, setTip] = useState<{ text: string; at: DOMRect }>()
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let timer: number | undefined
    let on: Element | null = null
    const hide = () => {
      window.clearTimeout(timer)
      on = null
      setTip(undefined)
    }
    const show = (target: EventTarget | null, wait: number) => {
      const owner = target instanceof Element ? target.closest('[data-tip]') : null
      if (owner === on) return
      hide()
      const text = owner?.getAttribute('data-tip')
      if (!owner || !text) return
      on = owner
      timer = window.setTimeout(() => {
        const box = owner.classList.contains('tip-of') ? owner.firstElementChild : owner
        if (box?.isConnected) setTip({ text, at: box.getBoundingClientRect() })
      }, wait)
    }
    const over = (e: PointerEvent) => show(e.target, 500)
    const focus = (e: FocusEvent) => (e.target as Element).matches(':focus-visible') && show(e.target, 500)
    document.addEventListener('pointerover', over)
    document.addEventListener('focusin', focus)
    for (const type of ['pointerdown', 'keydown', 'wheel', 'focusout']) document.addEventListener(type, hide, { passive: true })
    return () => {
      hide()
      document.removeEventListener('pointerover', over)
      document.removeEventListener('focusin', focus)
      for (const type of ['pointerdown', 'keydown', 'wheel', 'focusout']) document.removeEventListener(type, hide)
    }
  }, [])
  useLayoutEffect(() => {
    const box = el.current
    if (!box || !tip) return
    showLayer(box)
    const { left, top } = place({ width: box.offsetWidth, height: box.offsetHeight }, tip.at, 'below', { width: window.innerWidth, height: window.innerHeight })
    box.style.left = `${left}px`
    box.style.top = `${top}px`
  }, [tip])
  return tip && <div className="tip" data-part="tooltip" role="tooltip" popover="manual" ref={el} key={tip.text + tip.at.x}>{tip.text}</div>
}
