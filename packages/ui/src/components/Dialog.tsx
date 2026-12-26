import './Dialog.css'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useLeave } from '../theme/motion.ts'
import { useForm } from '../stores/form.ts'
import { useT } from './text.ts'
import { Button, IconButton, type ButtonProps } from './Button.tsx'
import { Checkbox } from './Checkbox.tsx'
import { Field } from './Field.tsx'
import { ProgressBar } from './ProgressBar.tsx'

/** Sent to the <dialog> of a window that is not modal, to bring it back into view. */
export const RAISE = 'tgcs-raise'

export interface DialogProps {
  title: string
  /** quieter, beside the title */
  subtitle?: ReactNode
  /** Escape and the close button. Without it the window can only be left through its own buttons. */
  onClose?: (() => void) | undefined
  /** a button beside the close one that moves the window into one of its own */
  onPopOut?: (() => void) | undefined
  children?: ReactNode
  /** the buttons: the main one first */
  footer?: ReactNode
  width?: number | string
  /** false: the page behind stays usable, and the window is moved by its title */
  modal?: boolean
  /** where a window that is not modal first stands */
  at?: { x: number; y: number }
  /** for a question: announced at once by screen readers */
  alert?: boolean
  onKeyDown?: (e: KeyboardEvent<HTMLDialogElement>) => void
}
/**
 * A window. It is open while it is rendered. The browser's own <dialog> keeps the focus in a modal one, puts it back
 * afterwards and makes the rest inert. A press on the scrim does nothing.
 */
export function Dialog({ title, subtitle, onClose, onPopOut, children, footer, width = 520, modal = true, at, alert, onKeyDown }: DialogProps) {
  const t = useT()
  const el = useRef<HTMLDialogElement>(null)
  const name = useId()
  const form = useForm((s) => s.form)
  // on a phone a window that is not modal is a page of its own, left with Back
  const page = !modal && form === 'phone'
  const [pos, setPos] = useState(at ?? { x: 120, y: 80 })
  const drag = useRef<{ dx: number; dy: number }>(undefined)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useLeave(el, 'window')
  useLayoutEffect(() => {
    const d = el.current
    if (!d) return
    const back = document.activeElement
    let leaving = false
    // Chromium may close a dialog whatever its cancel event was told, when Escape is pressed twice
    const closed = () => !leaving && close.current?.()
    d.addEventListener('close', closed)
    if (modal) d.showModal()
    else d.show()
    // showModal picks the first control, the close button; a window starts at what it asks for
    ;(d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus()
    // the main button has the focus from the start: its outline is for who goes through the window by keys (Dialog.css)
    d.addEventListener('keydown', (e) => { if (e.key === 'Tab') d.dataset['tabbed'] = '' })
    return () => {
      leaving = true
      d.close()
      if (back instanceof HTMLElement && back.isConnected) back.focus()
    }
  }, [modal])
  // one wider than what is left beside its place moves over
  useLayoutEffect(() => {
    if (!modal && el.current) setPos(({ x, y }) => ({ x: Math.max(16, Math.min(x, window.innerWidth - el.current!.offsetWidth - 16)), y }))
  }, [modal])
  // A window that is not modal stays where it can be reached: a smaller app keeps its title on the screen, and one asked
  // for again while open (WindowHost's showNode sends it RAISE) is shown whole, wherever it was left, and has the focus
  useEffect(() => {
    const d = el.current
    if (modal || !d) return
    const reachable = () => setPos(({ x, y }) => ({ x: Math.max(0, Math.min(x, window.innerWidth - 80)), y: Math.max(0, Math.min(y, window.innerHeight - 40)) }))
    const raise = () => {
      if (!d.open) d.show()
      const { offsetWidth: w, offsetHeight: h } = d
      setPos(({ x, y }) => ({ x: Math.max(0, Math.min(x, window.innerWidth - w - 16)), y: Math.max(0, Math.min(y, window.innerHeight - h - 16)) }))
      ;(d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus()
    }
    window.addEventListener('resize', reachable)
    d.addEventListener(RAISE, raise)
    return () => {
      window.removeEventListener('resize', reachable)
      d.removeEventListener(RAISE, raise)
    }
  }, [modal])

  const move = (e: PointerEvent<HTMLElement>) => {
    if (drag.current) setPos({ x: Math.max(0, Math.min(window.innerWidth - 80, e.clientX - drag.current.dx)), y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - drag.current.dy)) })
  }
  return (
    <dialog
      ref={el} data-part="dialog" className={modal ? 'win' : 'win free'} style={{ width, ...(modal ? {} : { left: pos.x, top: pos.y }) }} tabIndex={-1}
      role={alert ? 'alertdialog' : undefined} aria-labelledby={name}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose?.()
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault()
          e.stopPropagation()
          onClose?.()
        }
      }}
    >
      <header
        className="wt" data-part="dialog-title"
        onPointerDown={(e) => {
          if (modal || page || (e.target as Element).closest('button')) return
          drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={move} onPointerUp={() => {
          drag.current = undefined
        }}
      >
        {page && onClose && <IconButton icon="left" iconSize={22} label="Back" onClick={onClose} />}
        <h2 className="h2 el" id={name}>{t(title)}</h2>
        {subtitle !== undefined && <span className="s12 t2 el">{t(subtitle)}</span>}
        <span className="grow" />
        {onPopOut && form === 'desktop' && <IconButton icon="pop" label="Pop Out" onClick={onPopOut} />}
        {onClose && !page && <IconButton icon="x" label="Close" onClick={onClose} />}
      </header>
      {children !== undefined && <div className="wb">{children}</div>}
      {footer !== undefined && <footer className="wf">{footer}</footer>}
    </dialog>
  )
}

/** TP's message boxes copy their text on Ctrl+C. */
const copyKeys = (title: string, text: string, copy: ((text: string) => void) | undefined) => (e: KeyboardEvent) => {
  if (!copy || e.key.toLowerCase() !== 'c' || !(e.ctrlKey || e.metaKey) || window.getSelection()?.toString()) return
  e.preventDefault()
  copy(`${title}\n${text}`)
}

export interface ConfirmDialogProps {
  title: string
  text: string
  /** what the main button does, by name: "Arm", "Write Params" */
  action: string
  cancel?: string
  danger?: boolean
  /** TP's "Show me again" tick (Common.MessageShowAgain) */
  askAgain?: boolean
  onAnswer(yes: boolean, again: boolean): void
  copy?: ((text: string) => void) | undefined
}
export function ConfirmDialog({ title, text, action, cancel = 'Cancel', danger, askAgain, onAnswer, copy }: ConfirmDialogProps) {
  const [again, setAgain] = useState(true)
  return (
    <Dialog
      title={title} width={420} alert onClose={() => onAnswer(false, true)} onKeyDown={copyKeys(title, text, copy)}
      footer={<>
        {/* Enter does not press a dangerous one by itself */}
        <Button variant={danger ? 'danger' : 'primary'} data-autofocus={danger ? undefined : true} onClick={() => onAnswer(true, again)}>{action}</Button>
        <Button data-autofocus={danger ? true : undefined} onClick={() => onAnswer(false, true)}>{cancel}</Button>
        <span className="grow" />
        {askAgain && <Checkbox small checked={again} onChange={setAgain}>Show me again</Checkbox>}
      </>}
    >
      <p className="msg-text">{text}</p>
    </Dialog>
  )
}

export interface PromptDialogProps {
  title: string
  label: string
  value?: string
  placeholder?: string
  action?: string
  /** why the text cannot be used, or undefined when it can */
  check?: ((text: string) => string | undefined) | undefined
  onAnswer(text: string | null): void
}
export function PromptDialog({ title, label, value = '', placeholder, action = 'OK', check, onAnswer }: PromptDialogProps) {
  const t = useT()
  const [text, setText] = useState(value)
  const error = check?.(text)
  return (
    <Dialog
      title={title} width={420} onClose={() => onAnswer(null)}
      footer={<>
        <Button variant="primary" disabled={error !== undefined} onClick={() => onAnswer(text)}>{action}</Button>
        <Button onClick={() => onAnswer(null)}>Cancel</Button>
      </>}
    >
      <div className="col g4">
        <span className="cap">{t(label)}</span>
        <Field
          onCard aria-label={t(label)} value={text} onChange={setText} placeholder={placeholder} error={text === value ? undefined : error} data-autofocus
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || error !== undefined) return
            // the same press would go on to the button that has the focus once this is closed
            e.preventDefault()
            onAnswer(text)
          }}
        />
        {error !== undefined && text !== value && <span className="s11 rd">{error}</span>}
      </div>
    </Dialog>
  )
}

export interface MessageDialogProps {
  title: string
  text: string
  onClose(): void
  /** what the Copy button puts on the clipboard; TP adds the build's version to an error */
  copyText?: string | undefined
  copy?: ((text: string) => void) | undefined
}
export function MessageDialog({ title, text, onClose, copyText, copy }: MessageDialogProps) {
  return (
    <Dialog
      title={title} width={460} alert onClose={onClose} onKeyDown={copyKeys(title, text, copy)}
      footer={<>
        <Button variant="primary" data-autofocus onClick={onClose}>OK</Button>
        {copy && copyText !== undefined && <Button onClick={() => copy(copyText)}>Copy</Button>}
      </>}
    >
      <p className="msg-text">{text}</p>
    </Dialog>
  )
}

export interface ProgressDialogProps {
  title: string
  subtitle?: ReactNode
  /** 0 to 100, or -1 */
  percent: number
  /** what is counted: "812 of 1,284" */
  text?: ReactNode
  /** figures under the bar */
  facts?: { name: string; value: ReactNode }[]
  onCancel?: ButtonProps['onClick'] & (() => void)
}
/** The one loading window: connecting, parameters, missions, logs, firmware. */
export function ProgressDialog({ title, subtitle, percent, text, facts, onCancel }: ProgressDialogProps) {
  return (
    <Dialog title={title} subtitle={subtitle} onClose={onCancel}>
      <div className="col g6">
        <div className="fx" style={{ alignItems: 'baseline' }} aria-live="polite">
          <span className="t2 grow el">{text}</span>
          {percent >= 0 && <span className="n s24">{Math.round(percent)}%</span>}
        </div>
        <ProgressBar label={title} value={percent} large />
      </div>
      {facts && facts.length > 0 && (
        <div className="fx g24 nw">
          {facts.map((f) => <div className="col" key={f.name}><span className="n" style={{ fontSize: 18, fontWeight: 500 }}>{f.value}</span><span className="cap">{f.name}</span></div>)}
        </div>
      )}
    </Dialog>
  )
}
