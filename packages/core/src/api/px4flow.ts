import { z } from 'zod'
import { method } from '../rpc/index.ts'

/** 8 bits of gray for each pixel, row by row */
export interface FlowPicture { width: number; height: number; pixels: Uint8Array }
export const px4flowMethods = {
  /** Puts a PX4Flow in focus mode, in which it sends only its picture, until the call is cancelled. */
  'px4flow.focus': method(z.object({ vehicle: z.string() })).returns<void, FlowPicture | 'on'>(),
} as const
