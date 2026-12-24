import './Tree.css'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from '../theme/Icon.tsx'
import { useGlide } from '../theme/motion.ts'
import { cx } from './cx.ts'

export interface TreeNode {
  id: string
  label: string
  children?: TreeNode[]
  /** cannot be opened now: not connected */
  disabled?: boolean
  /** at the right: a count */
  end?: ReactNode
}
export interface TreeProps {
  nodes: readonly TreeNode[]
  selected?: string | undefined
  onSelect(id: string): void
  label: string
  /** sections that start open; the one with the selected page is always open */
  defaultOpen?: readonly string[]
  /** a list of pages with no sections (CONFIG), a little roomier */
  flat?: boolean
  /** a group can be picked too: its arrow is what opens it */
  pickGroups?: boolean
  className?: string
  style?: CSSProperties
}
interface Line { node: TreeNode; level: number; parent?: TreeNode }

/** The page list of SETUP and CONFIG, and any other tree. */
export function Tree({ nodes, selected, onSelect, label, defaultOpen = [], flat, pickGroups, className, style }: TreeProps) {
  const holds = (n: TreeNode): boolean => n.id === selected || (n.children?.some(holds) ?? false)
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map())
  const isOpen = (n: TreeNode) => toggled.get(n.id) ?? (defaultOpen.includes(n.id) || holds(n))
  const toggle = (n: TreeNode, open: boolean) => setToggled(new Map(toggled).set(n.id, open))
  const box = useRef<HTMLDivElement>(null)
  useGlide(box, ':scope>.on', [{ of: '::before' }, { of: '::after' }])
  const lines: Line[] = []
  const walk = (list: readonly TreeNode[], level: number, parent?: TreeNode) => {
    for (const node of list) {
      lines.push({ node, level, ...(parent && { parent }) })
      if (node.children && isOpen(node)) walk(node.children, level + 1, node)
    }
  }
  walk(nodes, 1)
  const entry = lines.find((l) => l.node.id === selected) ?? lines[0]

  const press = (n: TreeNode) => {
    if (n.disabled) return
    if (n.children && !pickGroups) toggle(n, !isOpen(n))
    else onSelect(n.id)
  }
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')]
    const now = all.indexOf(e.target as HTMLElement)
    const line = lines[now]
    if (!line) return
    const go = (i: number) => all[Math.max(0, Math.min(all.length - 1, i))]?.focus()
    if (e.key === 'ArrowDown') go(now + 1)
    else if (e.key === 'ArrowUp') go(now - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(all.length - 1)
    else if (e.key === 'Enter' || e.key === ' ') press(line.node)
    else if (e.key === 'ArrowRight' && line.node.children) {
      if (isOpen(line.node)) go(now + 1)
      else toggle(line.node, true)
    } else if (e.key === 'ArrowLeft') {
      if (line.node.children && isOpen(line.node)) toggle(line.node, false)
      else if (line.parent) go(lines.findIndex((l) => l.node === line.parent))
    } else return
    e.preventDefault()
  }
  return (
    <div ref={box} className={cx('tree', flat && 'plain', className)} role="tree" aria-label={label} onKeyDown={keys} style={style}>
      {lines.map((l) => (
        <div
          key={l.node.id} role="treeitem" aria-level={l.level} aria-selected={l.node.id === selected} aria-expanded={l.node.children ? isOpen(l.node) : undefined}
          aria-disabled={l.node.disabled} tabIndex={l === entry ? 0 : -1} onClick={() => press(l.node)}
          className={cx('tr', l.level === 1 && 'h', l.node.id === selected && 'on', l.node.disabled && 'dis')}
          style={l.level > 2 ? { paddingLeft: 22 + (l.level - 2) * 14 } : undefined}
        >
          <span className="el">{l.node.label}</span>
          {l.node.end !== undefined && <span className="end n">{l.node.end}</span>}
          {l.node.children && (pickGroups ? (
            <span className="fold" aria-hidden="true" onClick={(e) => {
              e.stopPropagation()
              toggle(l.node, !isOpen(l.node))
            }}><Icon name="right" size={14} /></span>
          ) : <Icon name="right" size={14} />)}
        </div>
      ))}
    </div>
  )
}
