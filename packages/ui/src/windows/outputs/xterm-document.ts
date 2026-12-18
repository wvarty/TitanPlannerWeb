/**
 * The document for xterm.js, which writes <style> elements and style attributes: the app's content security policy has
 * neither. Here the first become style sheets made by script and the second are set through the CSSOM, which it allows.
 */
export function xtermDocument(): { document: Document; opening(open: () => void): void; dispose(): void } {
  const sheets = new Set<CSSStyleSheet>()
  const styles = (): HTMLElement => {
    const sheet = new CSSStyleSheet(), stand = document.createElement('span')
    sheets.add(sheet)
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    stand.hidden = true
    Object.defineProperty(stand, 'textContent', { set: (css: string) => { sheet.replaceSync(css) } })
    const drop = () => {
      sheets.delete(sheet)
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet)
    }
    const remove = stand.remove.bind(stand)
    stand.remove = () => {
      drop()
      remove()
    }
    return stand
  }
  const createElement = (name: string): HTMLElement => {
    if (name === 'style') return styles()
    const el = document.createElement(name), set = el.setAttribute.bind(el)
    el.setAttribute = (key, value) => { if (key === 'style') el.style.cssText = value; else set(key, value) }
    return el
  }
  return {
    document: new Proxy(document, {
      get(real, key) {
        if (key === 'createElement') return createElement
        const value: unknown = Reflect.get(real, key, real)
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(real) : value
      },
      set: (real, key, value) => Reflect.set(real, key, value, real),
    }),
    // xterm 6.0.0 takes the window's document for the scroll bar's style, whatever it is given (CoreBrowserTerminal.ts 461)
    opening: (open) => {
      document.createElement = ((name: string) => (name === 'style' ? styles() : Document.prototype.createElement.call(document, name))) as typeof document.createElement
      try { open() } finally { Reflect.deleteProperty(document, 'createElement') }
    },
    dispose: () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => !sheets.has(s)) },
  }
}
