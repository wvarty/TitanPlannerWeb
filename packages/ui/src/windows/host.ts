// What the Link Stats window asks of the link host.
import type { LinkInfo } from '@tgcs/core/api/link.ts'
import { link } from '../stores/index.ts'

/** The longest time between two packets since the link was opened, in ms. */
export const longestGap = (l: LinkInfo): number => l.longestGap
export interface Protocol { mavlink2: boolean; signing: boolean }
export const protocolOf = (l: LinkInfo): Protocol => l
export const setProtocol = (l: LinkInfo, change: Partial<Protocol>): Promise<void> => link.call('link.setProtocol', { linkId: l.id, ...change })
