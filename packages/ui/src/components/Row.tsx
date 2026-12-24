import './Row.css'
import type { ComponentProps, ReactNode } from 'react'
import { cx } from './cx.ts'
import { useT } from './text.ts'

/** A line of a list, 34 px with a rule under it. Put `<div className="tb">` around a list for an outline. */
export function Row({ selected, height, className, style, ...rest }: ComponentProps<'div'> & { selected?: boolean; height?: number }) {
  return <div data-part="row" className={cx('row', selected && 'on', className)} style={{ height, ...style }} {...rest} />
}
/** A name and its value: "Default  9 m/s". */
export function KeyValue({ name, children }: { name: ReactNode; children: ReactNode }) {
  const t = useT()
  return <div className="kv"><span className="k">{t(name)}</span><span className="v n">{children}</span></div>
}
