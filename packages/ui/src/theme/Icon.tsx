import type { CSSProperties } from 'react'
import { css } from './tokens.ts'
import { shapes } from './icon-shapes.ts'

export type IconName = keyof typeof shapes
export const iconNames = Object.keys(shapes) as IconName[]

export interface IconProps {
  name: IconName
  /** height in px; 16 unless told otherwise */
  size?: number
  /** the theme's unless told otherwise */
  stroke?: number
  className?: string | undefined
  style?: CSSProperties | undefined
  /** for an icon that stands alone and is not a control's */
  label?: string | undefined
}
export function Icon({ name, size = 16, stroke, className, style, label }: IconProps) {
  const mark = name === 'td-mark'
  return (
    <svg
      width={mark ? (size * 270.2) / 200.38 : size} height={size} viewBox={mark ? '0 0 270.2 200.38' : '0 0 24 24'}
      fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"
      className={className} style={{ flex: 'none', strokeWidth: stroke ?? css('icon.stroke'), ...style }} focusable="false"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      // our own shapes, from a constant
      dangerouslySetInnerHTML={{ __html: shapes[name] }}
    />
  )
}
