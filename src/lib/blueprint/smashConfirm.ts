/**
 * smashConfirm.ts - a smash asks first when it would waste recipe materials
 * (owner's lost Glowcore, 2026-11-28): when the hold completes, a confirm
 * comes up instead of the swing for (owner's ruling on bulk digging,
 * 2026-11-28) only:
 *
 * a. one of the game's own recipes built wrong (nearMiss.ts), including an
 *    isolated turned one that would compile as another shape; or
 * b. a smash that will NOT compile and would delete PLACED rare recipe
 *    materials (the rare band, Glowcore or Cinderrock: nearMiss.ts
 *    RARE_MATERIALS). Natural ore in the ground never asks, so digging stays
 *    one hold: "This won't compile. It breaks 5 blocks, including placed
 *    Glowcore. Smash anyway?" with SMASH and CANCEL.
 *
 * - CANCEL spends nothing: no block is cleared, nothing swings.
 * - SMASH swings and deletes, as any smash does (a smash always deletes when
 *   confirmed); the blocks are read again at the impact (smashRun.ts strike).
 * - A smash that compiles the recipe, or any construction that is not a
 *   recipe built wrong, never asks. But for:
 * c. a ship's recipe built right by somebody who already has that ship: it
 *    makes another one (owner, 2026-12-22). "You already have The Sailfin.
 *    This makes a second one." with SMASH and CANCEL, every time.
 * d. the Voidsiren's built right by somebody who already has one: it makes another one, as a ship's does.
 * - "Don't ask again", OFF by default, is kept per identity (owner,
 *   2026-11-19: "all local data per npub, in IndexedDB"): one record per
 *   pubkey, `onosendai:smash-ask-off:<pubkey>`, through lib/kvStore.ts (the
 *   prefix is in its MOVED_PREFIXES). `1` is off (never ask); anything else,
 *   or no record, asks. Saved only with SMASH, so a CANCEL never turns the
 *   question off. Settings > Interface > Ask before a wasted smash turns it
 *   back on. The same shape as store/airSwitch.ts.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../kvStore'
import { useCyberspace } from '../../store/useCyberspace'
import { compiles, smashGroup } from './smash'
import { confirmWords, nearMiss, rareLost, tooBigBare, type NearMiss } from './nearMiss'
import { knownName, type KnownBuild } from './knownBuilds'
import type { Cell } from './arrangement'
import { sameArrangement } from './recipes'
import { BLUEPRINT_SHIPS, type ShipKind, shipBuildsOf, shipKind } from '../ships/shipDef'
import { shipOpen, shipReleased } from '../ships/released'
import { VOIDSIREN_NAME, VOIDSIREN_RECIPE } from '../voidsiren/recipe'

/** The record's prefix; the pubkey follows. */
export const SMASH_ASK_OFF_PREFIX = 'onosendai:smash-ask-off:'

/** What the confirm asks about one smash. */
export interface SmashAsk {
  /** The question, in full. */
  words: string
  /** How many blocks it would delete. */
  count: number
  /** The rare recipe materials among them, by name. */
  rare: string[]
  /** The game recipe built wrong, if it is one. */
  miss: NearMiss | null
  /** Asked every time, with no "Don't ask again", and whatever that box said before (a ship built a second time). */
  always?: true
}

/** The question to put up for `pubkey`, if any: one that is always asked, or any other unless they chose "Don't ask again". */
export const askDue = (pubkey: string, ask: SmashAsk | null): SmashAsk | null => (ask && (ask.always || smashAskingFor(pubkey)) ? ask : null)

/** The question before the build of a ship they have `n` of already. Where only a preview's grant opens the kind, the build makes no ship of theirs, and nothing is promised. */
function againWords(kind: ShipKind, n: number): string {
  if (!shipReleased(kind.id)) return `You already have ${kind.name}.`
  return n === 1 ? `You already have ${kind.name}. This makes a second one.` : `You already have ${n} ${kind.name.replace(/^The /, '')}s. This makes another one.`
}

/** The question before the build of a Voidsiren they have `n` of already: it makes another one, as a ship's does (owner, 2026-12-25). */
export const sirenAgain = (n: number): string =>
  n === 1 ? `You already have ${VOIDSIREN_NAME}. This makes a second one.` : `You already have ${n} ${VOIDSIREN_NAME.replace(/^The /, '')}s. This makes another one.`

/**
 * Whether a smash at `target` should ask first, and what: a game recipe built wrong, or a smash that will not compile
 * and would delete placed rare materials; null otherwise. `natural` tells natural ground (TerrainWorld naturalCs):
 * natural ore never asks, and only natural ground is "the ground"; without it every block counts as placed. `shipsOwned`
 * tells how many ships of that id the player has: its recipe built again asks too, and so does the Voidsiren's while
 * `sirensOwned` says they have any.
 */
export function smashAsk(read: (x: number, y: number, z: number) => number, target: Cell, bare: boolean, natural?: (x: number, y: number, z: number) => boolean, known: ReadonlyArray<KnownBuild> = [], shipsOwned?: (id: string) => number, sirensOwned?: () => number): SmashAsk | null {
  const g = smashGroup(read, target, bare, natural)
  if (!g.smash.length) return null
  const compiled = compiles(g.arrangement)
  // A ship they already have, built again: it makes another one (owner, 2026-12-22), and is asked every time.
  const made = shipsOwned && g.arrangement ? BLUEPRINT_SHIPS.filter((k) => shipOpen(k.id)).flatMap((k) => shipBuildsOf(k)).find((b) => sameArrangement(g.arrangement!, b.arrangement)) : undefined
  const again = made ? shipKind(made.ship) : null
  if (again && shipsOwned!(again.id) > 0) return { words: againWords(again, shipsOwned!(again.id)), count: g.smash.length, rare: [], miss: null, always: true }
  // A Voidsiren they already have, built again: it makes another one (owner, 2026-12-25), and is asked every time.
  if (sirensOwned && g.arrangement && sameArrangement(g.arrangement, VOIDSIREN_RECIPE) && sirensOwned() > 0) return { words: sirenAgain(sirensOwned()), count: g.smash.length, rare: [], miss: null, always: true }
  // A known build compiles into what it is: nothing to ask (review of #984).
  if (knownName(g.arrangement, known)) return null
  const miss = nearMiss(read, target, natural, known)
  const rare = rareLost(g.blocks, natural)
  if (!miss && (compiled || !rare.length)) return null
  const tooBig = !compiled && !miss && !g.naturalOnly && tooBigBare(read, target, bare, g)
  return { words: confirmWords(g.smash.length, rare, miss, compiled, tooBig), count: g.smash.length, rare, miss }
}

/** The confirm on screen: the question, what SMASH does, and its own id (the modal is keyed by it), or null. */
export const useSmashConfirm = create<{ ask: (SmashAsk & { go: () => void; id: number }) | null }>(() => ({ ask: null }))

let asked = 0

/** Put the question up; `go` swings and smashes, run only on SMASH. */
export function askBeforeSmash(ask: SmashAsk, go: () => void): void {
  useSmashConfirm.setState({ ask: { ...ask, go, id: ++asked } })
}

/** Whether a confirm is up. */
export const smashAsking = (): boolean => useSmashConfirm.getState().ask !== null

/** The answer: SMASH (with "Don't ask again" saved for this identity when ticked) or CANCEL, which spends nothing. */
export function answerSmash(smash: boolean, dontAsk = false): void {
  const ask = useSmashConfirm.getState().ask
  if (!ask) return
  useSmashConfirm.setState({ ask: null })
  if (!smash) return
  if (dontAsk) setSmashAsking(false)
  ask.go()
}

/** Take the question down with nothing done (TERRAIN left, the identity changed). */
export function dropSmashAsk(): void {
  if (useSmashConfirm.getState().ask) useSmashConfirm.setState({ ask: null })
}

/** Choices that did not read back once written (storage refused, or none at all): kept for this page's life. */
const unsaved = new Map<string, boolean>()

/** Ticks when the choice changes, so the Settings row draws again. */
export const useSmashAskTick = create<{ flips: number }>(() => ({ flips: 0 }))

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => { if (e.key?.startsWith(SMASH_ASK_OFF_PREFIX)) useSmashAskTick.setState((s) => ({ flips: s.flips + 1 })) })
}

const identity = (): string => useCyberspace.getState().identity.pubkey

/** Whether `pubkey` is asked before a wasted smash: yes unless it chose "Don't ask again". */
export function smashAskingFor(pubkey: string): boolean {
  const kept = unsaved.get(pubkey)
  if (kept !== undefined) return kept
  return kvGet(SMASH_ASK_OFF_PREFIX + pubkey) !== '1'
}

/** Ask (true) or never ask (false) before a wasted smash, for `pubkey` (the identity on screen), kept in IndexedDB. */
export function setSmashAsking(ask: boolean, pubkey: string = identity()): void {
  const key = SMASH_ASK_OFF_PREFIX + pubkey
  const value = ask ? '0' : '1'
  try { kvSet(key, value) } catch { /* refused: kept below */ }
  if (kvGet(key) === value) unsaved.delete(pubkey)
  else unsaved.set(pubkey, ask)
  useSmashAskTick.setState((s) => ({ flips: s.flips + 1 }))
}

/** The choice for the identity on screen, kept current, for the Settings row. */
export function useSmashAsking(): boolean {
  const pubkey = useCyberspace((s) => s.identity.pubkey)
  useSmashAskTick((s) => s.flips)
  return smashAskingFor(pubkey)
}

/** For tests: forget the refused choices and any question up, as a reload does. */
export function forgetSmashAsk(): void {
  unsaved.clear()
  useSmashConfirm.setState({ ask: null })
}
