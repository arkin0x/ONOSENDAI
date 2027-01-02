/**
 * data.ts - UNDERTOW's model, fetched only when it is wanted (body.ts is its own chunk), as the Cyber Hornet's is
 * (hornet/data.ts): asked for once the craft is on your bar (ready.ts prepareShip); until it has come, nothing of it is
 * drawn (ready.ts shipReady says no). Its lettering and its dash wait for the game's fonts.
 */

import type * as Body from './body'

export type UndertowModule = typeof Body

let mod: UndertowModule | null = null
let loading: Promise<UndertowModule> | null = null

async function fonts(): Promise<void> {
  try {
    if (typeof document !== 'undefined' && document.fonts) await Promise.all([document.fonts.load("700 100px 'Monaspace Argon'"), document.fonts.load("400 60px 'Monaspace Krypton'")])
  } catch { /* drawn in the fallback */ }
}

/** Fetch the model (once). Resolves with it; a failure lets a later ask try again. */
export function loadUndertow(): Promise<UndertowModule> {
  if (mod) return Promise.resolve(mod)
  if (!loading) {
    loading = Promise.all([import('./body'), fonts()]).then(([b]) => {
      mod = b
      return b
    }, (e) => { loading = null; throw e })
  }
  return loading
}

/** The model, or null until it has come. */
export const undertowModule = (): UndertowModule | null => mod
