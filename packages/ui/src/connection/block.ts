import { create } from 'zustand'

/** Firmware is being installed, or its page is open: nothing connects by itself. The firmware page says so; auto-connect.ts passes it on. */
export const useBlocked = create<{ on: boolean }>(() => ({ on: false }))
