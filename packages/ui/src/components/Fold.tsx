import './Fold.css'
import { useRef, useState, type ReactNode } from 'react'
import { useFold } from '../theme/motion.ts'

/** What is under a heading that opens and closes. What is in it is there only while it is open, or closing. */
export function Fold({ open, id, children }: { open: boolean; id?: string | undefined; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [there, setThere] = useState(open)
  if (open && !there) setThere(true)
  useFold(box, open, () => setThere(false))
  return <div ref={box} id={id} className="fold-box" inert={!open} aria-hidden={!open || undefined}>{(open || there) && children}</div>
}
