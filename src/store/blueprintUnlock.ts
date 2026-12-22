/**
 * blueprintUnlock.ts - the blueprints just earned and not yet looked at: what the NEW BLUEPRINT chip stands for
 * (hud/BlueprintUnlockChip.tsx; owner, 2026-12-16: "Right now you get a toast that goes away silently and tapping it
 * does literally nothing").
 *
 * Every blueprint obtained raises one here (owner, 2026-12-16): the game's own the moment they are granted
 * (lib/blueprint/gameBlueprint.ts), and a card found in a chest, behind a door, in a bag or a feed the moment it is
 * taken into OBTAINED (store/useBlueprints.ts addFound). Once each: a card already held is never granted or taken
 * again, so nothing is raised on a reload, and a row key raised once on this
 * page is never raised twice. Those earned at the same moment (one `batch`: the game's gifts due together, a TAKE ALL)
 * are one notice for all of them (inOneNotice), opened or put away together; the catch-up's keep a chip each, as the
 * owner asked for them. The notices wait one chip at a time, with no clock, the tool blueprints first and the rest in the
 * order they came; the one on screen keeps its place (orderQueue). The chip stays
 * until it is opened (the bag on BLUEPRINTS, that row lit and picked: terrain/openBag.ts), put away with its ✕ or
 * Esc, or its card is seen some other way (the BLUEPRINTS list opened: dropBlueprintUnlocks), which is no moment.
 * A tool blueprint's, and one of the catch-up's, are never let go that way: theirs always plays (hud/BlueprintUnlockChip.tsx
 * keepsItsMoment).
 * Its moment (the picture coming together, the sound) plays once, the first time it is on screen (`played`), so a
 * chip folded away and brought back, or one waiting behind the menu, is drawn at rest.
 *
 * What waits is only this page's memory. After a reload the card is in the bag, marked NEW (store/useItemsSeen.ts),
 * as any card not looked at yet. The one thing kept on the device is the catch-up's marker (below).
 */

import { create } from 'zustand'
import { isShipCard, toolRank, toolsFirst } from '../lib/blueprint/gameCard'

export interface BlueprintUnlock {
  /** The card's row key (store/useBlueprints.ts): what the bag is opened on. */
  rowKey: string
  /** Whose it is: drawn only for the identity on screen. */
  owner: string
  /** What a screen reader hears when it arrives. */
  found: string
  /** Its moment has played. */
  played: boolean
  /**
   * One of the catch-up (catchUpCards): a card held from before the moment existed. It has its moment though its card
   * was looked at long ago, and it waits through the BLUEPRINTS list being opened.
   */
  catchUp?: boolean
  /** Its place in the catch-up, printed on the plate as a plain count ("2 / 5"). */
  of?: { n: number; total: number }
  /** The ones raised together with it (the catch-up, a TAKE ALL, the game's gifts granted at once): Esc puts them all away. */
  batch?: number
}

interface UnlockState {
  /** Waiting, the oldest first. */
  queue: readonly BlueprintUnlock[]
  /** The card the chip opened the bag on, while the bag stays on it: its key closes the bag again. Null otherwise. */
  openedFor: string | null
  /** The card whose EXAMINE the chip opened, while that sheet is up (hud/BlueprintUnlockChip.tsx BlueprintUnlockExamine). Null otherwise. */
  examineFor: string | null
}

export const useBlueprintUnlock = create<UnlockState>(() => ({ queue: [], openedFor: null, examineFor: null }))

/** Whether two waiting are one notice: the same one, or earned at the same moment (never the catch-up's: a chip each). */
export function inOneNotice(a: BlueprintUnlock, b: BlueprintUnlock): boolean {
  return a.rowKey === b.rowKey || (a.batch !== undefined && a.batch === b.batch && a.owner === b.owner && !a.catchUp && !b.catchUp)
}

/** Every row key raised on this page, so none is raised twice. */
const raised = new Set<string>()

/** How many are holding the chip back (holdBlueprintUnlocks), and what was raised meanwhile. */
let holds = 0
let heldBack: BlueprintUnlock[] = []

/** A blueprint was just earned. False when it was raised already. */
export function raiseBlueprintUnlock(u: Omit<BlueprintUnlock, 'played'>): boolean {
  if (raised.has(u.rowKey)) return false
  raised.add(u.rowKey)
  if (!u.catchUp) noteRaisedLive(u.owner, u.rowKey)
  const unlock = { ...u, played: false }
  if (batching > 0) batched.push(unlock)
  else enqueue([unlock])
  return true
}

/** The unlock whose chip is drawn now (hud/BlueprintUnlockChip.tsx BlueprintUnlockLine), or null. */
let onScreen: string | null = null

/** The chip drawn now, or none: nothing is reordered ahead of it but a ship's card (orderQueue). */
export function noteUnlockOnScreen(rowKey: string | null): void {
  onScreen = rowKey
}

/** Somebody has the chip under a finger or the pointer, or the focus is in it (hud/BlueprintUnlockChip.tsx UnlockPlate). */
let chipHeld = false

/** The notice is in somebody's hands just now: held as above, or opened (the bag on its card, its EXAMINE sheet). */
function inHand(): boolean {
  const s = useBlueprintUnlock.getState()
  return chipHeld || s.openedFor !== null || s.examineFor !== null
}

/** The queue put in order again, when that changes anything: a ship's card that waited for a hand to let go takes its place. */
function reorder(): void {
  useBlueprintUnlock.setState((s) => {
    const next = orderQueue(s.queue)
    return next.every((u, i) => u === s.queue[i]) ? s : { queue: next }
  })
}

/** The chip is touched, hovered or has the focus (`true`), or was let go (`false`): let go, a ship's card that waited takes its place. */
export function noteUnlockHeld(held: boolean): void {
  if (chipHeld === held) return
  chipHeld = held
  if (!held) reorder()
}

/**
 * The queue as it waits: the tool blueprints ahead of every other (owner, 2026-12-17: "tool blueprints should be
 * prioritized over all others"; lib/blueprint/gameCard.ts TOOL_CARD_ORDER), otherwise in the order they came. The one
 * on screen (`pinned`, drawn even before its moment has played) and any whose moment has played keep their place at
 * the front: a tool raised meanwhile waits behind them.
 *
 * But for a ship's card (2026-12-22: "a ship's card, and only a ship's, may take the place of a blueprint notice
 * already on screen"): one whose moment has not played goes ahead of those too, and the notice it passes stands right
 * behind it, whole and in its order. Not while that notice is in somebody's hands (`held`: a finger or the pointer on
 * it, the focus in it, the bag or EXAMINE open from it): then the ship's card waits as a tool would, and takes its
 * place when they let go (noteUnlockHeld, noteOpenedFor, noteExamineFor). A ship's card never passes another ship's
 * that is on screen or has played.
 */
export function orderQueue(queue: readonly BlueprintUnlock[], pinned: string | null = onScreen, held: boolean = inHand()): BlueprintUnlock[] {
  const fixed = (u: BlueprintUnlock): boolean => u.played || u.rowKey === pinned
  // 3: a ship's card that keeps its place. 2: a ship's card passing. 1: what keeps its place. 0: the rest.
  const rank = (u: BlueprintUnlock): number => (isShipCard(u.rowKey) ? (fixed(u) ? 3 : held ? 0 : 2) : fixed(u) ? 1 : 0)
  return queue.map((u, i) => ({ u, i })).sort((a, b) => rank(b.u) - rank(a.u) || toolsFirst(a.u, b.u) || a.i - b.i).map((x) => x.u)
}

/** Into the queue, or behind the hold while one stands (holdBlueprintUnlocks). */
function enqueue(unlocks: BlueprintUnlock[]): void {
  if (unlocks.length === 0) return
  if (holds > 0) heldBack.push(...unlocks)
  else useBlueprintUnlock.setState((s) => ({ queue: orderQueue([...s.queue, ...unlocks]) }))
}

/**
 * At most `max` of `items` (in the order they came), the tools always among them: the tools first, in their order,
 * then the last `max` less that many of the rest, in the order they came.
 */
function toolsThenLast<T extends { rowKey: string }>(items: readonly T[], max: number): T[] {
  const tools = items.filter((u) => toolRank(u.rowKey) >= 0).sort(toolsFirst).slice(0, max)
  const rest = items.filter((u) => toolRank(u.rowKey) < 0)
  return [...tools, ...(max > tools.length ? rest.slice(-(max - tools.length)) : [])]
}

/** Each group raised together has a number of its own. */
let batches = 0
export const newUnlockBatch = (): number => ++batches
let batching = 0
let batched: BlueprintUnlock[] = []

/**
 * Several taken at once (TAKE ALL on a chest, a bag's finds: hud/ItemRows.tsx takeContents, store/useShards.ts
 * takeFound): what is raised until the returned function is called is one batch, so one notice, however many.
 */
export function batchBlueprintUnlocks(): () => void {
  batching += 1
  let ended = false
  return () => {
    if (ended) return
    ended = true
    batching -= 1
    if (batching > 0 || batched.length === 0) return
    const batch = newUnlockBatch()
    const now = batched.map((u) => ({ ...u, batch }))
    batched = []
    enqueue(now)
  }
}

/**
 * THE CATCH-UP (owner, 2026-12-16: "let's give existing users with existing blueprints the juice for found blueprints,
 * don't want them to miss out"). The first time an identity is in normal play on this device with this version, each
 * blueprint it already holds in OBTAINED, and each of the game's own it was already given, has its moment once: the
 * tools first, then the most recent of the rest, oldest first, CATCH_UP_MAX in all. Then a marker is kept for that identity on this device
 * (CATCH_UP_KEY), so it never runs again, here or after a reload. A card whose moment was raised live before the
 * catch-up ran (earned during the tour, say) is remembered beside it and left out.
 */
export const CATCH_UP_MAX = 8
const CATCH_UP_KEY = 'onosendai:blueprint-catchup'
const RAISED_LIVE_KEY = 'onosendai:blueprint-raised'

function stored(key: string): string | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage.getItem(key) } catch { return null }
}
function store(key: string, value: string): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, value) } catch { /* private mode: this page still knows */ }
}

/** Whether this identity's catch-up has run on this device. */
export function catchUpDone(owner: string): boolean {
  return stored(`${CATCH_UP_KEY}:${owner}`) === '1'
}

function raisedLive(owner: string): string[] {
  try {
    const v: unknown = JSON.parse(stored(`${RAISED_LIVE_KEY}:${owner}`) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

/** A moment raised live before this identity's catch-up ran: the catch-up leaves that card out. */
function noteRaisedLive(owner: string, rowKey: string): void {
  if (!owner || catchUpDone(owner)) return
  const was = raisedLive(owner)
  if (was.includes(rowKey)) return
  store(`${RAISED_LIVE_KEY}:${owner}`, JSON.stringify([...was, rowKey].slice(-64)))
  // Read back: storage that is full or refuses keeps nothing, and a catch-up run on what it kept would replay this card.
  if (!raisedLive(owner).includes(rowKey)) forgetful.add(owner)
}

/** Identities whose storage did not keep a note on this page: no catch-up for them on this load. */
const forgetful = new Set<string>()

/** What the catch-up needs of a card (store/useBlueprints.ts BlueprintCard). */
export interface CatchUpCard { rowKey: string; owner: string; source: string; at: number; archived?: number | boolean }

/**
 * The cards the catch-up is for: `owner`'s, found or the game's own, not archived, not in `skip`: the tools first, in
 * their order, then the most recent of the rest, the oldest of them first, CATCH_UP_MAX in all. Older ones stay as
 * they are.
 */
export function catchUpCards<C extends CatchUpCard>(cards: readonly C[], owner: string, skip: ReadonlySet<string> = new Set()): C[] {
  const mine = cards.filter((c) => c.owner === owner && (c.source === 'found' || c.source === 'game') && !c.archived && !skip.has(c.rowKey))
  // The oldest first, then the tools ahead of the rest and always kept (toolsThenLast): the rest are the most recent.
  const oldestFirst = mine.map((c, i) => ({ c, i })).sort((a, b) => a.c.at - b.c.at || b.i - a.i).map((x) => x.c)
  return toolsThenLast(oldestFirst, CATCH_UP_MAX)
}

/**
 * Run `owner`'s catch-up over the cards it holds (read from this device already), once: nothing, and false, when it
 * has run before. `found` gives each card's words for a screen reader.
 */
export function runBlueprintCatchUp<C extends CatchUpCard>(owner: string, cards: readonly C[], found: (card: C) => string): boolean {
  if (!owner || catchUpDone(owner) || forgetful.has(owner)) return false
  const skip = new Set([...raisedLive(owner), ...raised])
  const due = catchUpCards(cards, owner, skip)
  // The marker first, and read back: whatever happens next, it never runs twice. Storage that did not keep it (full,
  // or refusing) would let it run again on every load, so there is no catch-up on this load.
  store(`${CATCH_UP_KEY}:${owner}`, '1')
  if (!catchUpDone(owner)) { forgetful.add(owner); return false }
  const batch = ++batches
  due.forEach((c, i) => {
    raiseBlueprintUnlock({ rowKey: c.rowKey, owner, found: found(c), catchUp: true, batch, ...(due.length > 1 ? { of: { n: i + 1, total: due.length } } : {}) })
  })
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
    // Raised one after another under one hold (the game's gifts): one batch, where they had none of their own.
    const batch = heldBack.some((u) => u.batch === undefined) && heldBack.length > 1 ? ++batches : undefined
    const now = heldBack.map((u) => (u.batch === undefined && batch !== undefined ? { ...u, batch } : u))
    heldBack = []
    useBlueprintUnlock.setState((s) => ({ queue: orderQueue([...s.queue, ...now]) }))
  }
}

/** Its notice's moment has played (or was skipped under reduced motion): never again, for any one in it. */
export function markUnlockPlayed(rowKey: string): void {
  useBlueprintUnlock.setState((s) => {
    const it = s.queue.find((u) => u.rowKey === rowKey)
    return it && s.queue.some((u) => !u.played && inOneNotice(u, it)) ? { queue: s.queue.map((u) => (!u.played && inOneNotice(u, it) ? { ...u, played: true } : u)) } : s
  })
}

/** Put away, unopened: the card stays in the bag, marked NEW. */
export function dismissBlueprintUnlock(rowKey: string): void {
  useBlueprintUnlock.setState((s) => (s.queue.some((u) => u.rowKey === rowKey) ? { queue: s.queue.filter((u) => u.rowKey !== rowKey) } : s))
}

/**
 * Esc on the plate: it and every one waiting that was raised with it are put away, unopened (owner, 2026-12-16). Their
 * cards stay in the bag, marked NEW. One raised alone is put away alone.
 */
export function dismissBlueprintBatch(rowKey: string): void {
  const { queue } = useBlueprintUnlock.getState()
  const it = queue.find((u) => u.rowKey === rowKey)
  if (!it) return
  useBlueprintUnlock.setState({ queue: queue.filter((u) => u.rowKey !== rowKey && (it.batch === undefined || u.batch !== it.batch || u.owner !== it.owner)) })
}

/**
 * Seen without the chip: each of these cards is let go, with no moment later (the BLUEPRINTS list was opened, which is
 * looking at every card in it: store/useItemsSeen.ts). The same state when none of them waits.
 */
export function dropBlueprintUnlocks(rowKeys: ReadonlySet<string>): void {
  useBlueprintUnlock.setState((s) => (s.queue.some((u) => rowKeys.has(u.rowKey)) ? { queue: s.queue.filter((u) => !rowKeys.has(u.rowKey)) } : s))
}

/** The bag the chip opened: which card it was opened on, or null once the bag is shut or shows something else. */
export function noteOpenedFor(rowKey: string | null): void {
  if (useBlueprintUnlock.getState().openedFor !== rowKey) useBlueprintUnlock.setState({ openedFor: rowKey })
  // Shut again: a ship's card that waited for it takes its place.
  if (rowKey === null) reorder()
}

/** The EXAMINE sheet the chip opened: which card it is of, or null once it is closed. */
export function noteExamineFor(rowKey: string | null): void {
  if (useBlueprintUnlock.getState().examineFor !== rowKey) useBlueprintUnlock.setState({ examineFor: rowKey })
  if (rowKey === null) reorder()
}

/** Another identity on screen: what waited for the last one is let go. */
export function keepUnlocksOf(owner: string): void {
  useBlueprintUnlock.setState((s) => (s.queue.every((u) => u.owner === owner) ? s : { queue: s.queue.filter((u) => u.owner === owner) }))
}

/** For tests: nothing waiting and nothing remembered. */
export function resetBlueprintUnlocks(): void {
  raised.clear()
  onScreen = null
  chipHeld = false
  forgetful.clear()
  holds = 0
  heldBack = []
  batching = 0
  batched = []
  useBlueprintUnlock.setState({ queue: [], openedFor: null, examineFor: null })
}

// DEV window handle, the house pattern (__store, __shards, __shardOffer): the browser probe reads what waits.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __blueprintUnlock?: unknown }).__blueprintUnlock = useBlueprintUnlock
}
