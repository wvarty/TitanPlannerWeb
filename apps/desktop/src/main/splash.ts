import { app, BrowserWindow } from 'electron'
import icon from '../../resources/icon.svg'
import { underTest } from './errors.ts'
import type { Splash } from './start-update.ts'

/** In the theme's own two colors, as the main window is until its page is there. */
const page = ({ ground, text }: { ground: string; text: string }) => `<!doctype html><meta charset="utf-8"><title>TitanGCS</title><style>
html{height:100%;-webkit-app-region:drag;user-select:none;cursor:default}
body{margin:0;height:100%;box-sizing:border-box;padding:26px 32px 18px;display:flex;flex-direction:column;align-items:center;background:${ground};color:${text};font:600 14px/20px system-ui,sans-serif}
svg{width:84px;height:84px;margin-bottom:16px}
#bar{width:100%;height:4px;margin:12px 0 8px;border-radius:2px;overflow:hidden;background:color-mix(in srgb,currentColor 18%,transparent)}
#bar i{display:block;height:100%;width:30%;border-radius:2px;background:currentColor;transition:width .15s}
#bar.busy i{animation:go 1.2s ease-in-out infinite alternate}@keyframes go{to{margin-left:70%}}
#detail{height:18px;font-size:12px;line-height:18px;font-weight:400;opacity:.75;font-variant-numeric:tabular-nums}
button{-webkit-app-region:no-drag;margin-top:auto;padding:4px 14px;border:0;border-radius:4px;background:color-mix(in srgb,currentColor 12%,transparent);color:inherit;font:inherit;font-size:12px}
button:hover{background:color-mix(in srgb,currentColor 22%,transparent)}
</style>${icon}<div id="text" role="status"></div><div id="bar" class="busy" role="progressbar"><i></i></div><div id="detail"></div><button onclick="window.close()">Skip</button><script>
function say(o){const $=(q)=>document.querySelector(q);$('#text').textContent=o.text;$('#detail').textContent=o.detail||'';$('#bar').className=o.percent<0?'busy':'';$('#bar i').style.width=o.percent<0?'':o.percent+'%';$('button').hidden=!o.skip}
</script>`

export function openSplash(colors: { ground: string; text: string }): Splash & { close(): void } {
  const skipped = new AbortController()
  const win = new BrowserWindow({
    width: 320, height: 270, frame: false, resizable: false, maximizable: false, fullscreenable: false, center: true, show: false, title: 'TitanGCS', backgroundColor: colors.ground,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'splash' },
  })
  if (!underTest) win.once('ready-to-show', () => win.show())
  // it stays while the new version is put in place, but not in the way of quitting, which is how that ends: a window that can't be closed holds it up
  let installing = false
  app.once('before-quit', () => { installing = false })
  win.on('close', (e) => { if (installing) e.preventDefault() })
  win.on('closed', () => skipped.abort())
  const there = win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page(colors))}`)
  return {
    skipped: skipped.signal,
    say(o) {
      if (win.isDestroyed()) return
      installing = !o.skip
      win.setProgressBar(o.percent < 0 ? 2 : o.percent / 100)
      there.then(() => (win.isDestroyed() ? undefined : win.webContents.executeJavaScript(`say(${JSON.stringify(o)})`))).catch(() => undefined) // closed meanwhile
    },
    close: () => { if (!win.isDestroyed()) win.destroy() },
  }
}
