import { create } from 'zustand'

/** PLAN on touch. What is added comes under a crosshair in the map's middle: a tap on the map adds nothing. */
export const useTouchPlan = create<{ adding: boolean; settings: boolean }>(() => ({ adding: false, settings: false }))
