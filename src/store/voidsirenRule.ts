/**
 * voidsirenRule.ts: a melody at a chest or a door is played on a Voidsiren of your own, and so is one that is to seal it
 * (owner, 2026-12-23). Without one the card and the LOCK block name it, as they name any key item that is missing. A
 * chest already sealed can still be heard, edited and moved by its maker, and one a kept key opens still opens.
 */

import { previewHost } from '../lib/blueprint/devGrant'
import { voidsirenOwned } from '../lib/voidsiren/item'
import { useTerrain } from './useTerrain'

/** The one switch: whether the rule holds on the live site. Off until people can get a Voidsiren there. Previews always have it. */
export const MELODY_NEEDS_VOIDSIREN: boolean = false

let forced: boolean | null = null
/** For tests: whether the rule holds; null asks the page again. */
export function forceVoidsirenRule(on: boolean | null): void { forced = on }
export const melodyNeedsVoidsiren = (): boolean => forced ?? (MELODY_NEEDS_VOIDSIREN || previewHost())

/** Whether a melody can be played here now. */
export const useMelodyPlayable = (): boolean => useTerrain((s) => !melodyNeedsVoidsiren() || voidsirenOwned(s.inventory))
