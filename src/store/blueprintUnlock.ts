/**
 * blueprintUnlock.ts - the blueprints just earned and not yet looked at: what the NEW BLUEPRINT chip stands for
 * (hud/BlueprintUnlockChip.tsx; owner, 2026-12-16: "Right now you get a toast that goes away silently and tapping it
 * does literally nothing").
 *
 * The game's own blueprints raise one here the moment they are granted (lib/blueprint/gameBlueprint.ts), once each:
 * a card already held is never granted again, so nothing is raised on a reload, and a row key raised once on this
 * page is never raised twice. They wait in the order they came, one chip at a time, with no clock: the chip stays
 * until it is opened (the bag on BLUEPRINTS, that row lit and picked: terrain/openBag.ts) or put away with its ✕.
 * Its moment (the picture coming together, the sound) plays once, the first time it is on screen (`played`), so a
 * chip folded away and brought back, or one waiting behind the menu, is drawn at rest.
 *
 * Only this page's memory: nothing is written anywhere. After a reload the card is in the bag, marked NEW
 * (store/useItemsSeen.ts), as any card not looked at yet.
 */

import { create } from 'zustand'

export interface BlueprintUnlock {
  /** The card's row key (store/useBlueprints.ts): what the bag is opened on. */
  rowKey: string
  /** Whose it is: drawn only for the identity on screen. */
  owner: string
  /** What a screen reader hears when it arrives. */
  found: string
  /** Its moment has played. */
  played: boolean
}

interface UnlockState {
  /** Waiting, the oldest first. */
  queue: readonly BlueprintUnlock[]
}

export const useBlueprintUnlock = create<UnlockState>(() => ({ queue: [] }))

/** Every row key raised on this page, so none is raised twice. */
const raised = new Set<string>()

/** How many are holding the chip back (holdBlueprintUnlocks), and what was raised meanwhile. */
let holds = 0
let heldBack: BlueprintUnlock[] = []

/** A blueprint was just earned. False when it was raised already. */
export function raiseBlueprintUnlock(u: Omit<BlueprintUnlock, 'played'>): boolean {
  if (raised.has(u.rowKey)) return false
  raised.add(u.rowKey)
  const unlock = { ...u, played: false }
  if (holds > 0) heldBack.push(unlock)
  else useBlueprintUnlock.setState((s) => ({ queue: [...s.queue, unlock] }))
  return true
}

/**
 * Hold the chip back while more blueprints may be on their way (the game's gifts are checked one after another, and
 * each one's pictures are drawn first: lib/blueprint/gameBlueprint.ts), so the first one's moment never plays while
 * the next one's pictures are still being drawn. What is raised meanwhile waits, in order, for the release it returns.
 */
export function holdBlueprintUnlocks(): () => void {
  holds += 1
  let released = false
  return () => {
    if (released) return
    released = true
    holds -= 1
    if (holds > 0 || heldBack.length === 0) return
    const now = heldBack
    heldBack = []
    useBlueprintUnlock.setState((s) => ({ queue: [...s.queue, ...now] }))
  }
}

/** Its moment has played (or was skipped under reduced motion): never again. */
export function markUnlockPlayed(rowKey: string): void {
  useBlueprintUnlock.setState((s) => (s.queue.some((u) => u.rowKey === rowKey && !u.played) ? { queue: s.queue.map((u) => (u.rowKey === rowKey ? { ...u, played: true } : u)) } : s))
}

/** Put away, unopened: the card stays in the bag, marked NEW. */
export function dismissBlueprintUnlock(rowKey: string): void {
  useBlueprintUnlock.setState((s) => (s.queue.some((u) => u.rowKey === rowKey) ? { queue: s.queue.filter((u) => u.rowKey !== rowKey) } : s))
}

/** Another identity on screen: what waited for the last one is let go. */
export function keepUnlocksOf(owner: string): void {
  useBlueprintUnlock.setState((s) => (s.queue.every((u) => u.owner === owner) ? s : { queue: s.queue.filter((u) => u.owner === owner) }))
}

/** For tests: nothing waiting and nothing remembered. */
export function resetBlueprintUnlocks(): void {
  raised.clear()
  holds = 0
  heldBack = []
  useBlueprintUnlock.setState({ queue: [] })
}

// DEV window handle, the house pattern (__store, __shards, __shardOffer): the browser probe reads what waits.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __blueprintUnlock?: unknown }).__blueprintUnlock = useBlueprintUnlock
}
