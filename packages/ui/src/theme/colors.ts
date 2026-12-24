import { create } from 'zustand'

/** The theme's own colors, for what is drawn outside the page's styles: on a map or a canvas. */
export interface Colors { ground: string; card: string; ink: string; accent: string; caution: string; warning: string }
/** TP's default theme, until theme.ts has the one in use. */
export const useColors = create<Colors>(() => ({ ground: '#1E1F20', card: '#2B2C2D', ink: '#FFFFFF', accent: '#FF911B', caution: '#FFD426', warning: '#FF4B3E' }))
