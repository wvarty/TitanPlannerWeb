/** The keys for a right click. Windows makes them one by itself; macOS has none. */
export const isMenuKey = (e: { key: string; shiftKey: boolean }): boolean => e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)

export function openMenu(on: Element): void {
  const { left, top } = on.getBoundingClientRect()
  on.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: left + 12, clientY: top + 24 }))
}
