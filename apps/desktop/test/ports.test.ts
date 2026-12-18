import type { MessagePortMain } from 'electron'
import { expect, it } from 'vitest'
import { portOf } from '../src/shared/ports.ts'

it('never gives Electron an undefined transfer list, which it throws on', () => {
  const calls: unknown[][] = []
  const port = portOf({ postMessage: (...args: unknown[]) => calls.push(args) } as unknown as MessagePortMain)
  const channel = {}
  port.postMessage('a')
  port.postMessage('b', undefined)
  port.postMessage('c', [])
  port.postMessage('d', [channel])
  expect(calls).toEqual([['a'], ['b'], ['c'], ['d', [channel]]])
})
