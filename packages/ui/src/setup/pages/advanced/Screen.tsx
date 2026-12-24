/** Text that comes in, and a line to type with what was typed before. TP ConfigTerminal.cs, ConfigREPL.cs. */
import { useEffect, useRef, useState } from 'react'
import { Field } from '../../../components/index.ts'

const MOST = 200_000
/** What a terminal shows of it: without its control codes, and with what was rubbed out gone. */
export function addText(all: string, more: string): string {
  // eslint-disable-next-line no-control-regex
  const text = more.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replaceAll('\0', '').replace(/\r+\n/g, '\n').replaceAll('\r', '')
  let out = all
  for (const part of text.split(/(?=[\b])|(?<=[\b])/)) out = part === '\b' ? (out.endsWith('\n') ? out : out.slice(0, -1)) : out + part
  return out.slice(-MOST)
}
export function Screen({ text, on, label, onLine }: { text: string; on: boolean; label: string; onLine: (line: string) => void }) {
  const [line, setLine] = useState(''), [history, setHistory] = useState<string[]>([]), [at, setAt] = useState(0)
  const box = useRef<HTMLPreElement>(null)
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight) }, [text])
  const back = (to: number) => {
    if (to < 0 || to > history.length) return
    setAt(to)
    setLine(history[to] ?? '')
  }
  return (
    <div className="col g8 grow" style={{ minHeight: 360 }}>
      <pre ref={box} role="log" aria-label={label} tabIndex={0} className="grow" style={{ margin: 0, padding: 14, overflow: 'auto', background: 'var(--p2)', borderRadius: 'var(--r3)', minHeight: 0, flex: '1 1 320px', whiteSpace: 'pre-wrap', userSelect: 'text', fontSize: 13 }}>{text}</pre>
      <Field aria-label="Command" placeholder={on ? 'Type a command and press Enter' : 'Not connected'} disabled={!on} value={line} onChange={setLine} onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          back(at + (e.key === 'ArrowUp' ? -1 : 1))
        }
        if (e.key !== 'Enter') return
        const next = line && history.at(-1) !== line ? [...history, line] : history
        setHistory(next)
        setAt(next.length)
        setLine('')
        onLine(line)
      }} />
    </div>
  )
}
