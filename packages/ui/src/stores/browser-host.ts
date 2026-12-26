import type { Port } from '@tgcs/core/rpc/index.ts'

export type Attach = (name: 'link' | 'services' | 'desktop', port: Port) => void
/** What is behind the interface in a browser, in place of the desktop app's processes: apps/web/src/host.ts */
export interface BrowserHost { connect(attach: Attach): void }
