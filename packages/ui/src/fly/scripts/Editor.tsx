import { useState } from 'react'
import { Button, Dialog } from '../../components/index.ts'
import { confirm } from '../../components/dialogs.tsx'
import { link } from '../../stores/index.ts'

/** "Edit Selected Script". TP hands the file to whatever opens .py files, which on many computers runs it instead. */
export function Editor({ path, first, onClose }: { path: string; first: string; onClose(): void }) {
  const [text, setText] = useState(first)
  const [saved, setSaved] = useState(first)
  const [error, setError] = useState<string>()
  const close = async () => {
    if (text === saved || await confirm({ title: 'Edit Script', text: 'The changes are not saved. Close without them?', action: 'Close', danger: true })) onClose()
  }
  const save = async () => {
    try {
      await link.call('scripts.save', { path, text })
      setSaved(text)
      setError(undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Dialog title="Edit Script" subtitle={path} width={860} onClose={() => void close()} footer={<>
      <Button variant="primary" disabled={text === saved} onClick={() => void save()}>Save</Button>
      <Button onClick={() => void close()}>Close</Button>
      <span className="s12 rd" role="status">{error}</span>
    </>}>
      <div className="script-editor">
        <textarea className="id" aria-label="Script" spellCheck={false} value={text} data-autofocus onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault()
            void save()
          } else if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey) {
            e.preventDefault()
            e.currentTarget.setRangeText('\t', e.currentTarget.selectionStart, e.currentTarget.selectionEnd, 'end')
            setText(e.currentTarget.value)
          }
        }} />
      </div>
    </Dialog>
  )
}
