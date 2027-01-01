/**
 * data.ts - the Cyber Hornet's model, fetched only when it is wanted (body.ts is its own chunk), as the Brawler's is
 * (brawler/data.ts): asked for once the bike is on your bar (ready.ts prepareShip) or its preview switch is on; until it
 * has come, nothing of it is drawn (ready.ts shipReady says no). Its lettering waits for the game's font and its flanks
 * for the ONOSENDAI logo (public/logo.png), so the bike is never drawn with a stand-in for either.
 */

import type * as Body from './body'

export type HornetModule = typeof Body

let mod: HornetModule | null = null
let logo: Body.HornetLogo | null = null
let loading: Promise<HornetModule> | null = null

async function fonts(): Promise<void> {
  try { if (typeof document !== 'undefined' && document.fonts) await document.fonts.load("700 100px 'Monaspace Argon'") } catch { /* drawn in the fallback */ }
}

/** Fetch the model (once). Resolves with it; a failure lets a later ask try again. */
export function loadHornet(): Promise<HornetModule> {
  if (mod) return Promise.resolve(mod)
  if (!loading) {
    loading = Promise.all([import('./body'), import('./model'), fonts()]).then(async ([b, m]) => {
      try { logo = (await m.loadLogo('/logo.png')) as Body.HornetLogo } catch { logo = null }
      mod = b
      return b
    }, (e) => { loading = null; throw e })
  }
  return loading
}

/** The model, or null until it has come. */
export const hornetModule = (): HornetModule | null => mod
/** The logo for its flanks, once it has come (null if it failed). */
export const hornetLogo = (): Body.HornetLogo | null => logo
