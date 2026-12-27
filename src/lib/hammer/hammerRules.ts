/**
 * hammerRules.ts - the Hammer's rules, as plain functions (owner, 2026-12-26; RULINGS in the design notes):
 *
 * - Nobody starts with the Hammer. After surveying, the third block a player takes makes it fall out into the world
 *   near them, and picking it up makes it theirs for good (store/hammerFind.ts, scene/HammerPickup.tsx). A player
 *   already past their third take gets it beside them on their next visit. A player with the Compiler never gets it:
 *   the Compiler replaces it.
 * - A placed block or material can no longer be taken by touch or Q. Without the Hammer or the Compiler in hand it is
 *   stuck: it wiggles, and one short line names the tool. With one in hand, a quick hit loosens it and it comes to
 *   you, as a take does. Natural ground is taken as always.
 *
 * Nothing here keeps state, draws or sounds.
 */

import type { Inventory } from '../terrain/terrainDb'

/** The take that makes the Hammer fall out. */
export const HAMMER_AFTER_TAKES = 3

/** Where this device counts an identity's takes (lib/kvStore.ts), for the Hammer alone. */
export const takesKey = (owner: string): string => `onosendai:hammer-takes:${owner}`

/** What a touch or Q on a block does: take it (natural ground), loosen it (placed, a striking tool in hand), or nothing but a wiggle (placed, no tool). */
export type TakeRule = 'take' | 'loosen' | 'stuck'

/** The rule for a block, by whether it is natural ground and which striking tool is in hand. */
export function takeRule(natural: boolean, tool: 'hammer' | 'compiler' | null): TakeRule {
  if (natural) return 'take'
  return tool ? 'loosen' : 'stuck'
}

/** The line a stuck block shows (the owner's own words, 2026-12-26). */
export const loosenLine = (name: 'Hammer' | 'Compiler'): string => `Use ${name} to loosen a placed block`

/** Whether the Hammer is due to fall out: not found yet, no Compiler, and the third take reached. */
export function hammerDue(inv: Partial<Pick<Inventory, 'hammer' | 'compiler'>>, takes: number): boolean {
  if (inv.hammer === 'found' || inv.compiler === 'made' || inv.compiler === 'granted') return false
  return takes >= HAMMER_AFTER_TAKES
}

/** The takes seen for an identity: this device's own count (as kept, maybe nothing), or MINING's blocks mined, whichever is more. */
export function takesSeen(kept: string | null, mined: number): number {
  const n = kept !== null && /^\d{1,9}$/.test(kept) ? Number(kept) : 0
  return Math.max(n, Number.isFinite(mined) && mined > 0 ? Math.floor(mined) : 0)
}
