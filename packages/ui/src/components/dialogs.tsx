import { create } from 'zustand'
import type { ReactNode } from 'react'
import { ConfirmDialog, MessageDialog, PromptDialog, type PromptDialogProps } from './Dialog.tsx'
import { desktop } from '../stores/clients.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'

interface Open { id: number; render(): ReactNode }
const useOpen = create<{ list: Open[] }>(() => ({ list: [] }))
let next = 1
const copy = (text: string) => void desktop.call('clipboard.write', { text }).catch(console.error)

export function ask<T>(render: (done: (answer: T) => void) => ReactNode): Promise<T> {
  return new Promise((resolve) => {
    const id = next++
    const done = (answer: T) => {
      useOpen.setState((s) => ({ list: s.list.filter((o) => o.id !== id) }))
      resolve(answer)
    }
    useOpen.setState((s) => ({ list: [...s.list, { id, render: () => render(done) }] }))
  })
}

export interface ConfirmOptions {
  title: string
  text: string
  action: string
  cancel?: string
  danger?: boolean
  /** shows "Show me again" and remembers the answer under TP's key, `SHOWAGAIN_<tag>` (Common.MessageShowAgain) */
  showAgain?: string
}
/** A question in a window. False when it is cancelled or closed. */
export async function confirm({ showAgain, ...options }: ConfirmOptions): Promise<boolean> {
  const key = showAgain && `SHOWAGAIN_${showAgain.replace(/[ +\-.]/g, '_')}`
  if (key && !readSetting(key, true)) return true
  return ask<boolean>((done) => (
    <ConfirmDialog
      {...options} copy={copy} askAgain={key !== undefined}
      onAnswer={(yes, again) => {
        if (key && yes && !again) writeSetting(key, false)
        done(yes)
      }}
    />
  ))
}
/** Asks for one line of text. Null when it is cancelled. */
export const prompt = (options: Omit<PromptDialogProps, 'onAnswer'>): Promise<string | null> => ask((done) => <PromptDialog {...options} onAnswer={done} />)
export const showMessage = (title: string, text: string): Promise<void> => ask<void>((done) => <MessageDialog title={title} text={text} onClose={() => done()} copy={copy} />)

/** An error in a window, with a Copy button that adds the build's version, as TP's has. */
export async function showError(title: string, error: unknown): Promise<void> {
  const text = error instanceof Error ? error.message : String(error)
  console.error(title, error)
  const version = await desktop.call('app.info', {}).then((i) => `Titan Planner Next ${i.version}, ${i.platform}`, () => '')
  await ask<void>((done) => <MessageDialog title={title} text={text} onClose={() => done()} copy={copy} copyText={[title, text, version].filter(Boolean).join('\n')} />)
}

/** Rendered once, by the app. */
export function DialogHost() {
  const list = useOpen((s) => s.list)
  return list.map((o) => <div key={o.id}>{o.render()}</div>)
}
