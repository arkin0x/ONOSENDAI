/**
 * chainSkulls.ts - a holographic skull where someone's chain broke (owner's idea, ruled 12-25 as D7;
 * ideation/TRUST-THEN-VERIFY.md 5a).
 *
 * When a chain read proves a nearby player's chain broken, they go back to their spawn (store/usePresence.ts, ruling 1),
 * and a skull is left where the chain last held: their last valid step, or for a fork the last step both branches share
 * (lib/neighborChains.ts ChainVerdict `brokeAt` and `stand`). Tapping it opens a card (hud/SkullCard.tsx): who, when the
 * break was found, and why in plain words (skullWhyWords).
 *
 * - Only for a player whose newest action passed its own check (Person `head` 'pass'), so a crowd of fresh keys posting
 *   junk can never fill space with skulls.
 * - One skull per broken spawn: a later read under the same spawn leaves the first where it is.
 * - It fades over a day from when the break was found (SKULL_FADE_MS, skullShare) and is let go then.
 * - Kept on this device (localStorage), so a reload keeps it until its day is up; the SKULLS_KEPT most recent.
 * - Nothing is published: a skull is this client's reading of a chain it read.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import type { Position } from './space'
import type { BreakWhy } from './neighborChains'

export interface ChainSkull {
  /** The spawn whose chain broke: one skull each. */
  spawnId: string
  pubkey: string
  /** Where it stands: where the chain last held. */
  position: Position
  plane: Plane
  /** When the break was found, ms since the epoch. */
  at: number
  why: BreakWhy
}

/** How long a skull takes to fade away, ms: a day. */
export const SKULL_FADE_MS = 24 * 60 * 60 * 1000
/** Most skulls kept, the most recent. */
export const SKULLS_KEPT = 200
const KEY = 'onosendai:chain-skulls'

/** How much of a skull still shows, 1 when the break was just found down to 0 a day later. */
export function skullShare(at: number, now: number = Date.now()): number {
  const t = (now - at) / SKULL_FADE_MS
  return t <= 0 ? 1 : t >= 1 ? 0 : 1 - t
}

/** Why a chain broke, as the card says it: no codes, no rule names. */
export function skullWhyWords(why: BreakWhy): string {
  if (why === 'fork') return 'Moved from two places at once'
  if (why === 'proof') return 'A move its proof does not hold'
  return 'A step that does not follow from the one before'
}

type Stored = Omit<ChainSkull, 'position'> & { position: { x: string; y: string; z: string } }

function load(now: number): Record<string, ChainSkull> {
  const out: Record<string, ChainSkull> = {}
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
    const list = raw ? (JSON.parse(raw) as Stored[]) : []
    for (const s of Array.isArray(list) ? list : []) {
      if (!s || typeof s.spawnId !== 'string' || typeof s.at !== 'number' || skullShare(s.at, now) <= 0) continue
      if (!s.position || ![s.position.x, s.position.y, s.position.z].every((v) => typeof v === 'string')) continue
      // One entry that does not read is left out; the rest are kept.
      try { out[s.spawnId] = { ...s, position: { x: BigInt(s.position.x), y: BigInt(s.position.y), z: BigInt(s.position.z) } } } catch { /* left out */ }
    }
  } catch { /* a store that will not read keeps no skulls */ }
  return out
}

function save(skulls: Record<string, ChainSkull>): void {
  try {
    if (typeof localStorage === 'undefined') return
    const list: Stored[] = Object.values(skulls).map((s) => ({ ...s, position: { x: String(s.position.x), y: String(s.position.y), z: String(s.position.z) } }))
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch { /* full or refused: kept for this session only */ }
}

interface SkullState {
  skulls: Record<string, ChainSkull>
  /** The skull whose card is open, by spawn. */
  open: string | null
}

export const useChainSkulls = create<SkullState>(() => ({ skulls: load(Date.now()), open: null }))

/** Leave a skull for a broken spawn, unless one is there already. Faded skulls are let go, and past SKULLS_KEPT the oldest. */
export function addSkull(skull: ChainSkull, now: number = Date.now()): void {
  const was = useChainSkulls.getState().skulls
  if (was[skull.spawnId]) return
  const kept = Object.values(was).filter((s) => skullShare(s.at, now) > 0)
  kept.push(skull)
  kept.sort((a, b) => b.at - a.at)
  const skulls: Record<string, ChainSkull> = {}
  for (const s of kept.slice(0, SKULLS_KEPT)) skulls[s.spawnId] = s
  useChainSkulls.setState({ skulls })
  save(skulls)
}

/** Open a skull's card. */
export function openSkull(spawnId: string): void {
  useChainSkulls.setState({ open: spawnId })
}

export function closeSkull(): void {
  useChainSkulls.setState({ open: null })
}

/** For tests: read the device's skulls again, as a reload would. */
export function reloadSkulls(now: number = Date.now()): void {
  useChainSkulls.setState({ skulls: load(now), open: null })
}

/** For tests: forget every skull, here and on the device. */
export function clearSkulls(): void {
  useChainSkulls.setState({ skulls: {}, open: null })
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY) } catch { /* nothing kept */ }
}
