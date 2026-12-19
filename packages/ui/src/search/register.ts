import { createElement, Suspense } from 'react'
import { lazy } from '../components/lazy.ts'
import { ask } from '../components/dialogs.tsx'
import { registerShellAction } from '../shell/actions.ts'

const Search = lazy(() => import('./Search.tsx'))
let open = false
registerShellAction('search', () => {
  if (open) return
  open = true
  void ask<void>((done) => createElement(Suspense, { fallback: null }, createElement(Search, { onClose: () => done() }))).then(() => {
    open = false
  })
})
