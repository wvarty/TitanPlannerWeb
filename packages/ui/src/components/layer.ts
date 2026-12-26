/** What is shown above everything, by the browser's popovers. Safari before 17 has none: there it is a fixed box over the page (layer.css). */
import './layer.css'

const native = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype
export const layerShown = (el: Element): boolean => (native ? el.matches(':popover-open') : el.hasAttribute('data-shown'))
export function showLayer(el: HTMLElement): void {
  if (native) el.showPopover()
  else el.setAttribute('data-shown', '')
}
export function hideLayer(el: HTMLElement): void {
  if (native) el.hidePopover()
  else el.removeAttribute('data-shown')
}
export const anyLayer = (): boolean => [...document.querySelectorAll('[popover]')].some(layerShown)
