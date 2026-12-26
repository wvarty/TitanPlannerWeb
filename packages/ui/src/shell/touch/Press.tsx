import { useRef, type ComponentProps } from 'react'

/**
 * A button that acts as the finger leaves it, not on `click`: Chrome drops a click that comes soon after another touch, and
 * Loiter must not be lost that way. A press that slid off it does nothing. spec/docs/13-mobile.md
 */
export function Press({ onPress, ...rest }: Omit<ComponentProps<'button'>, 'onClick' | 'type'> & { onPress(): void }) {
  const down = useRef<number>(undefined)
  return (
    <button type="button" {...rest}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        down.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerUp={(e) => {
        if (down.current !== e.pointerId) return
        down.current = undefined
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) onPress()
      }}
      onPointerCancel={() => { down.current = undefined }}
      // a keyboard's or a screen reader's; a pointer's was taken above
      onClick={(e) => { if (e.detail === 0) onPress() }}
    />
  )
}
