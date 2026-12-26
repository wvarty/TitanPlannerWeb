// A page that a laptop serves to a phone or tablet tells it what goes wrong: its browser, errors, and when it stops answering. The device
// has no console that anybody could look at. In old JavaScript, and before everything else, so that it runs where the rest doesn't; it is
// also its own worker, which can still speak when the page can't. apps/web/scripts/pages.ts takes what is sent.
(function () {
  'use strict'
  function send(text) {
    try { fetch('/report', { method: 'POST', body: String(text).slice(0, 2000) }).catch(function () {}) } catch (e) { void e /* nobody to tell */ }
  }
  if (typeof document === 'undefined') {
    var heard = Date.now(), doing = '', told = false
    onmessage = function (e) {
      if (told) send('The page answers again, after ' + Math.round((Date.now() - heard) / 1000) + ' s')
      heard = Date.now(); doing = e.data; told = false
    }
    setInterval(function () {
      // a page that is put away is held on purpose
      if (doing === 'hidden' || told || Date.now() - heard < 4000) return
      told = true
      send('The page has not answered for 4 s. The last it did: ' + doing)
    }, 1000)
    return
  }
  // over https, or on this computer, there is a console
  if (window.isSecureContext) return
  var last = 'started', left = 20
  function tell(text) { if (left-- > 0) send(text) }
  tell('Opened by ' + navigator.userAgent + ', ' + innerWidth + ' x ' + innerHeight + ', touch points ' + navigator.maxTouchPoints)
  addEventListener('error', function (e) {
    var t = e.target
    if (t && t !== window && (t.src || t.href)) tell('Not loaded: ' + (t.src || t.href))
    else tell('Error: ' + e.message + ' ' + e.filename + ':' + e.lineno + ':' + e.colno + ' ' + (e.error && e.error.stack || ''))
  }, true)
  addEventListener('unhandledrejection', function (e) { tell('Rejected: ' + (e.reason && e.reason.stack ? e.reason.message + ' ' + e.reason.stack : e.reason)) })
  var error = console.error
  console.error = function () {
    error.apply(console, arguments)
    tell('console.error: ' + Array.prototype.map.call(arguments, function (a) { return a && a.message ? a.message + ' ' + (a.stack || '') : String(a) }).join(' '))
  }
  // what was pressed, by its name only: nothing that is typed
  function pressed(e) {
    var t = e.target && e.target.closest ? e.target.closest('button,a,input') || e.target : null
    last = e.type + ' on ' + (t ? t.tagName + ' ' + (t.getAttribute('aria-label') || (t.tagName === 'BUTTON' ? t.textContent : '') || '').slice(0, 40) : '?')
  }
  addEventListener('pointerdown', pressed, true)
  addEventListener('click', pressed, true)
  try {
    var worker = new Worker('/report.js')
    setInterval(function () { worker.postMessage(document.hidden ? 'hidden' : last) }, 500)
    document.addEventListener('visibilitychange', function () { worker.postMessage(document.hidden ? 'hidden' : last) })
  } catch (e) { tell('No worker: ' + e) }
})()
