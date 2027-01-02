/**
 * data.ts - TRIARCH's model, fetched only when it is wanted (body.ts and its packed data are a chunk of their own), as
 * the Cyber Hornet's is (hornet/data.ts): asked for once the ship is on your bar (ready.ts prepareShip); until it has
 * come, nothing of it is drawn (ready.ts shipReady says no). Its name plates wait for the game's font.
 */

import type * as Body from './body'

export type TriarchModule = typeof Body

let mod: TriarchModule | null = null
let loading: Promise<TriarchModule> | null = null

async function fonts(): Promise<void> {
  try { if (typeof document !== 'undefined' && document.fonts) await document.fonts.load("800 100px 'Monaspace Argon'") } catch { /* drawn in the fallback */ }
}

/** Fetch the model (once). Resolves with it; a failure lets a later ask try again. */
export function loadTriarch(): Promise<TriarchModule> {
  if (mod) return Promise.resolve(mod)
  if (!loading) {
    loading = Promise.all([import('./body'), fonts()]).then(([b]) => { mod = b; return b }, (e) => { loading = null; throw e })
  }
  return loading
}

/** The model, or null until it has come. */
export const triarchModule = (): TriarchModule | null => mod
