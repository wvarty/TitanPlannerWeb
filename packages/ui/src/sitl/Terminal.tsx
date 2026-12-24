import { memo, useLayoutEffect, useRef } from 'react'
import { blocks, type Block, type Printed } from './output.ts'

const Lines = memo(function Lines({ from, lines }: Block) {
  return lines.map((l, i) => <div key={from + i}>{l}</div>)
}, (a, b) => a.from === b.from && a.lines.length === b.lines.length)

/**
 * What a simulator prints, to read and to copy. It follows the end, unless it was scrolled away from there or some of it is
 * selected (TP's: unless the text has the keyboard). TP SITL.Layout.cs Terminal, Append.
 */
export function Terminal({ printed, label }: { printed: Printed; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  useLayoutEffect(() => {
    const el = box.current!, picked = getSelection()
    if (atEnd.current && !(picked && !picked.isCollapsed && el.contains(picked.anchorNode))) el.scrollTop = el.scrollHeight
  }, [printed])
  return (
    <div
      ref={box} className="sitl-terminal" role="log" aria-live="off" aria-label={label} tabIndex={0}
      onScroll={({ currentTarget: el }) => {
        // out of sight it has no height, and says nothing about where the person left it
        if (el.clientHeight > 0) atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
      }}
      onKeyDown={(e) => {
        if (e.key.toLowerCase() !== 'a' || !(e.ctrlKey || e.metaKey)) return
        e.preventDefault()
        getSelection()?.selectAllChildren(e.currentTarget)
      }}
    >
      {blocks(printed).map((b) => <Lines key={b.at} {...b} />)}
    </div>
  )
}
