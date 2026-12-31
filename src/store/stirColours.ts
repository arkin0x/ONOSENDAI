/**
 * stirColours.ts - the colours of Stirring you have seen, on this device, per identity: the CODEX draws its Stirring
 * in the rarest of them (white when none), and a card opened from there shows that colour. A Stirring is seen in a
 * colour when you tap it (hud/spriteOffer.ts), as any sprite is. Only the colour's name is kept: a Stirring has no id.
 */

import { create } from 'zustand'
import { STIR_COLOURS } from '../lib/sprites/stirring'

export const STIR_COLOURS_PREFIX = 'onosendai:stir-colours:'

const IDS = new Set(STIR_COLOURS.map((c) => c.id))

function read(owner: string): string[] {
  if (!owner || typeof localStorage === 'undefined') return []
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STIR_COLOURS_PREFIX + owner) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && IDS.has(x)) : []
  } catch { return [] }
}

const kept = new Map<string, readonly string[]>()

/** Bumped whenever a colour is first seen, so the CODEX draws again. */
export const useStirColours = create<{ version: number }>(() => ({ version: 0 }))

function seenBy(owner: string): readonly string[] {
  let seen = kept.get(owner)
  if (!seen) { seen = read(owner); kept.set(owner, seen) }
  return seen
}

/** `colour` (STIR_COLOURS's id) seen by `owner`. */
export function noteStirColour(owner: string, colour: string): void {
  if (!owner || !IDS.has(colour)) return
  const seen = seenBy(owner)
  if (seen.includes(colour)) return
  const next = [...seen, colour]
  kept.set(owner, next)
  try { localStorage.setItem(STIR_COLOURS_PREFIX + owner, JSON.stringify(next)) } catch { /* storage full: kept for this page */ }
  useStirColours.setState((s) => ({ version: s.version + 1 }))
}

/** The colours `owner` has seen, as kept here. */
export const stirColoursOf = (owner: string): readonly string[] => (owner ? seenBy(owner) : [])

/** Colours another device of `owner`'s saw (the player record), kept here too. */
export function adoptStirColours(owner: string, colours: readonly string[]): void {
  if (!owner) return
  const seen = seenBy(owner)
  const fresh = colours.filter((c) => IDS.has(c) && !seen.includes(c))
  if (fresh.length === 0) return
  const next = [...seen, ...fresh]
  kept.set(owner, next)
  try { localStorage.setItem(STIR_COLOURS_PREFIX + owner, JSON.stringify(next)) } catch { /* storage full: kept for this page */ }
  useStirColours.setState((s) => ({ version: s.version + 1 }))
}

/** The rarest colour `owner` has seen a Stirring in (STIR_COLOURS's id), or white when none. */
export function rarestStirColour(owner: string): string {
  const seen = seenBy(owner)
  let best = STIR_COLOURS[0]
  for (const c of STIR_COLOURS) if (seen.includes(c.id) && c.share < best.share) best = c
  return best.id
}

/** Forget what was read (a test's). */
export function resetStirColours(): void { kept.clear() }
