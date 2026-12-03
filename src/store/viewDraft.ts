/**
 * viewDraft.ts - what is typed into the View panel's VIEW field, kept outside
 * the panel (hud/Hud.tsx ViewAtPanel): BUILD and VIEW move the panel to the
 * top of the menu and back, which mounts it afresh, and a coordinate half
 * typed when DEPLOY turned BUILD on was lost with it (review of #235). Its
 * own module so SAVED's GO (terrain/SavedPlaces.tsx) can fill it as the
 * panel's own STARRED PLACES tap does, without importing the HUD.
 */

import { create } from 'zustand'

export const useViewDraft = create<{ text: string; setText: (text: string) => void }>((set) => ({
  text: '',
  setText: (text) => set({ text }),
}))
