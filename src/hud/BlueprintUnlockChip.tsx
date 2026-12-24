/**
 * BlueprintUnlockChip.tsx - NEW BLUEPRINT: the moment a blueprint is earned (owner, 2026-12-16: "when you get a
 * blueprint because you found a block that the blueprint uses, we need something juicier. Right now you get a toast
 * that goes away silently and tapping it does literally nothing").
 *
 * WHAT IT IS. A plate with the blueprint's own picture, the 80px chamfered model its row and tile have (orange for an
 * item blueprint, with its hammer tab), NEW BLUEPRINT, its name, and OPEN. It stays until it is opened or put away
 * with its ✕ (that one) or Esc (it and every one raised with it: a TAKE ALL, the catch-up): no clock
 * (store/blueprintUnlock.ts). Several earned at the same moment are ONE notice, not a queue: the plate the same size,
 * the first one's picture (a tool's first) on top of a small deck of them, "8 NEW BLUEPRINTS" and "Hullplate and 7 more"
 * (two are both named), and OPEN opens the bag on BLUEPRINTS at
 * the first of them, with no sheet; its ✕ or Esc puts all of them away. Different moments wait their turn.
 *
 * WHERE. The instrument stack's very last line (BlueprintUnlockLine, App.tsx), under the fold arrow, the shard's OPEN
 * line and the block's HYPERSPACE line, folded or not: nothing is laid out after it, so its coming and going moves no
 * chip, arrow or line (owner rule: no layout jumps). The plate is one width and one height for every blueprint.
 * Where that line would put it on a control or the cross (a phone on its side, the tutorial's box up), it stands in the
 * nearest clear place instead, and only with no room there at its small size: hud/cardPlace.ts. With no room even
 * then it waits, its moment unplayed.
 *
 * NOT UNDER THE TUTORIAL'S CARD (2026-12-22). While that card is up (store/useTutorial.ts tutorialCardUp) no chip is drawn:
 * it stood over the course and the chest the steps point at. What is earned meanwhile waits, its moment unplayed, for
 * the card to finish, be skipped, closed or folded; the bag has the card, marked NEW, all along.
 *
 * THE MOMENT, once, the first time it is on screen, about a second and a half (lib/blueprint/unlockReveal.ts): the
 * picture starts as smoke, the game's own word for a block not known yet, and its blocks come out of it layer by
 * layer; a light crosses the plate, its line flares white and a glow breathes out once; five soft ticks and a bell
 * sound with it (lib/sfx.ts NEW_BLUEPRINT, through the Sound effects gates). Then it is still: nothing animates and
 * no timer runs while it waits. Under reduced motion there is no motion at all (the picture whole, the plate at
 * rest); the sound still plays. A chip mounted again is drawn at rest.
 *
 * FOR EVERY BLUEPRINT OBTAINED (owner, 2026-12-16): the game's own as they are granted, and a card found in a chest,
 * behind a door, in a bag or a feed as it is taken (store/useBlueprints.ts addFound). And once for the ones held from
 * before this existed, 8 at most, the tool blueprints first and always among them, then the most recent of the rest,
 * the oldest first, each with its place among them printed as a plain count ("2 / 5"): the catch-up
 * (store/blueprintUnlock.ts), run the first time the identity is in normal play on this device. Several waiting come
 * up the tools first (owner, 2026-12-17: "tool blueprints should be prioritized over all others").
 *
 * ONLY FOR A CARD NOT SEEN YET (the catch-up and the tools aside). A card that is no longer NEW (store/useItemsSeen.ts:
 * the BLUEPRINTS list was opened, which is looking at every card in it) has no chip and no moment: what waits for it is
 * let go (useBlueprintUnlockWatch), and the whole of it while the bag shows BLUEPRINTS. So a blueprint found while
 * the list is open, or looked at there before its turn, never plays a fanfare afterwards. A tool blueprint's moment
 * always plays (keepsItsMoment): one due while the list is open comes up once the bag shuts. A card archived is let go,
 * a tool's too, so bringing it back never replays its moment.
 *
 * OPEN. A tap or click anywhere on it but the ✕ opens that blueprint's EXAMINE sheet, the whole of it with its layout
 * (BlueprintUnlockExamine), over the bag on BLUEPRINTS at that card, lit, scrolled to and picked (terrain/openBag.ts
 * openBagOn, as the menu's tile does), and the chip goes. Closing the sheet leaves the bag on that row. With the mouse captured it cannot be
 * clicked, so the offer's key opens it too (hud/shardOffer.ts SHARD_OFFER_CODE, Y: "open what is offered"; a shard
 * offered at the same time has the key first: openOfferedByKey), printed on OPEN as a keycap, with a mouse only, and
 * only while the key is the offer's (past the tour: store/modeOrder.ts useCustomModesApply). The same key again, with
 * the sheet or the bag still on the card the chip opened, closes both and takes the mouse back, as Y closes the shard card it
 * opened (owner, 2026-12-14; hud/shardCardKey.ts). Esc puts the chip away and opens nothing; it is on the Escape
 * stack as a chip that keeps the look (hooks/useEscape.ts KEEPS_LOOK), so it never frees or takes the mouse by itself.
 *
 * HEARD. The line holds a status region that is always there, empty; the words are put in it when a chip comes up, so
 * a screen reader announces them (a region mounted with its words already in it is not announced).
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronRight } from 'lucide-react'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { KEEPS_LOOK, modalUp, useEscape, useModalUp } from '../hooks/useEscape'
import { closeAndRecapture, modeCardOpen } from '../hooks/useMouseLock'
import { sfx } from '../lib/sfx'
import type { BlueprintCard } from '../lib/blueprint/blueprintDb'
import { REVEAL_MS, REVEAL_START_MS, REVEAL_STEPS, REVEAL_STEP_MS, assembledView, firstStep } from '../lib/blueprint/unlockReveal'
import { isNewBlueprint, type ItemsSeen } from '../lib/itemsSeen'
import { dismissBlueprintBatch, dismissBlueprintUnlock, dropBlueprintUnlocks, inOneNotice, keepUnlocksOf, markUnlockPlayed, noteExamineFor, noteOpenedFor, noteUnlockHeld, noteUnlockOnScreen, runBlueprintCatchUp, useBlueprintUnlock, type BlueprintUnlock } from '../store/blueprintUnlock'
import { recordTitle } from '../lib/blueprint/format'
import { toolRank } from '../lib/blueprint/gameCard'
import { useDemo } from '../store/useDemo'
import { customModesApply, useCustomModesApply } from '../store/modeOrder'
import { useItemsSeen } from '../store/useItemsSeen'
import { useTerrain } from '../store/useTerrain'
import { useBagOpen } from '../terrain/bagOpen'
import { foundWords, useBlueprints } from '../store/useBlueprints'
import { useCyberspace } from '../store/useCyberspace'
import { tutorialCardUp, useTutorial } from '../store/useTutorial'
import { useNewcomerView } from '../newcomer/useNewcomer'
import { closeBagByHand, openBagOn } from '../terrain/openBag'
import { CardPrizeCorner } from '../terrain/PrizeIcon'
import { BlueprintModel } from './blueprint/BlueprintModel'
import { BlueprintExamine, ItemTab, cardViews, itemChamfer, type CardViews } from './blueprint/BlueprintsModal'
import { SHARD_OFFER_KEY, isShardOfferKey } from './shardOffer'
import { CARD_SIZES, useCardPlace } from './cardPlace'
import { useFinishChestHold } from './useFinishChestHold'
import { lendUnlockOpener, noteUnlockChipShown, openOfferedByKey } from './blueprintUnlockKey'
import { Chamfer, THUMB_PX } from './ui/Chamfer'

/** The words over the name. */
export const NEW_BLUEPRINT_LABEL = 'NEW BLUEPRINT'
/** The same for several earned at the same moment. */
export const newBlueprintsLabel = (count: number): string => (count > 1 ? `${count} NEW BLUEPRINTS` : NEW_BLUEPRINT_LABEL)
/** What it says under that: every name for one or two, else the first and how many more. A gift, not a list: the bag has every one, marked NEW. */
export const unlockName = (names: readonly string[]): string => (names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(', '))
/** Its one action. */
export const OPEN_LABEL = 'OPEN'
/** Its picture at each of the card's sizes (hud/cardPlace.ts CARD_SIZES). */
const CARD_THUMB = [THUMB_PX, 40, 34] as const

/**
 * The chip's tap: that blueprint's EXAMINE sheet (BlueprintUnlockExamine), over the bag on BLUEPRINTS at that card, lit
 * and picked, and the chip gone. The key closes both again (closeBagOpenedByChip). For a notice of `many`, the list at
 * the first of them, with no sheet over it, and all of them let go.
 */
export function openBlueprintUnlock(rowKey: string, many = false): void {
  // The bag first: with the list open no chip is drawn, so the next one waiting never comes up to play under it.
  openBagOn('blueprints', { focus: rowKey })
  noteOpenedFor(rowKey)
  if (many) dismissBlueprintBatch(rowKey)
  else { noteExamineFor(rowKey); dismissBlueprintUnlock(rowKey) }
  dropSeenUnlocks()
}

/** This identity's seen record once it has been read, or null while it has not (nothing is called seen meanwhile). */
function seenOf(me: string): ItemsSeen | null {
  const s = useItemsSeen.getState()
  return s.ready && !!me && s.owner === me ? s.seen : null
}

/**
 * Whether an unlock has its moment though its card was seen: one of the catch-up (cards looked at long ago), or a tool
 * blueprint's (lib/blueprint/gameCard.ts TOOL_CARD_ORDER). A tool's moment always plays (owner, 2026-12-17: "im not
 * getting a nice chip toast for the swarm pod blueprint ... its the only one im not getting"): its chip, waiting behind
 * another, was let go when that one opened the bag on BLUEPRINTS, the list counting as every card looked at.
 */
export function keepsItsMoment(u: Pick<BlueprintUnlock, 'rowKey' | 'catchUp'>): boolean {
  return !!u.catchUp || toolRank(u.rowKey) >= 0
}

/**
 * The unlock the chip stands for now: the first waiting for the identity on screen whose card is still held, not
 * archived, and still NEW by `seen` (null: the seen record not read yet, so nothing counts as seen). One of the
 * catch-up, or a tool's, has its turn seen or not (keepsItsMoment). `names`: its title and those of every other one its
 * notice stands for (store/blueprintUnlock.ts inOneNotice), by the same rules.
 */
export function unlockOnScreen(queue: readonly BlueprintUnlock[], me: string, cards: readonly BlueprintCard[], seen: ItemsSeen | null = null): { unlock: BlueprintUnlock; card: BlueprintCard; views: CardViews; names: string[] } | null {
  const due = (unlock: BlueprintUnlock): BlueprintCard | null => {
    if (unlock.owner !== me) return null
    const card = cards.find((c) => c.rowKey === unlock.rowKey)
    return !card || card.archived || (!keepsItsMoment(unlock) && seen && !isNewBlueprint(seen, card)) ? null : card
  }
  for (const unlock of queue) {
    const card = due(unlock)
    const views = card && cardViews(card)
    if (!card || !views) continue
    const others = queue.filter((u) => u !== unlock && inOneNotice(u, unlock)).map((u) => { const c = due(u); return c && recordTitle(c.record) })
    return { unlock, card, views, names: [views.record.title, ...others.filter((t): t is string => typeof t === 'string')] }
  }
  return null
}

/**
 * What waits for a card already seen, for `me`: every one of them while the bag shows BLUEPRINTS (`listOpen`: the list
 * is every card, looked at), otherwise those whose card is no longer NEW by `seen`; the catch-up's and the tools' never
 * (keepsItsMoment). And any whose card is archived, those too, so unarchiving it never replays its moment. They are
 * let go with no moment.
 */
export function seenUnlocks(queue: readonly BlueprintUnlock[], me: string, cards: readonly BlueprintCard[], seen: ItemsSeen | null, listOpen: boolean): Set<string> {
  const out = new Set<string>()
  for (const u of queue) {
    if (u.owner !== me) continue
    const card = cards.find((c) => c.rowKey === u.rowKey)
    // Archived: filed away, its moment with it.
    if (card?.archived) { out.add(u.rowKey); continue }
    // The catch-up is for cards looked at long ago, and a tool's moment always plays: never let go as seen.
    if (keepsItsMoment(u)) continue
    if (listOpen) { out.add(u.rowKey); continue }
    if (card && seen && !isNewBlueprint(seen, card)) out.add(u.rowKey)
  }
  return out
}

/** Whether the bag is open on the BLUEPRINTS list now. */
function listOpenNow(): boolean {
  return useTerrain.getState().sheet && useBagOpen.getState().tab === 'blueprints'
}

/** Let go of what waits for a card already seen, now. */
export function dropSeenUnlocks(): void {
  const me = useCyberspace.getState().identity.pubkey
  const gone = seenUnlocks(useBlueprintUnlock.getState().queue, me, useBlueprints.getState().cards, seenOf(me), listOpenNow())
  if (gone.size > 0) dropBlueprintUnlocks(gone)
}

/** How many NEW BLUEPRINT chips are drawn now: the key acts only on a chip you can see (as hud/ShardOfferChip.tsx). */
let drawnChips = 0

/**
 * The offer's key pressed with no shard offered (openOfferedByKey): the blueprint on the chip opens in the bag, as its
 * tap does. Left alone, false: no chip drawn, or a modal or a mode's own card (the bag) up. The key goes with the chip:
 * whenever it is drawn, with its Y keycap, Y opens it. The MENU open beside the scene leaves the chip drawn, so it
 * leaves the key too (owner, 2026-12-18: "Y doesn't actually open the blueprint. that's annoying": the key used to
 * stop at the menu, as the shard's does, while the chip, which hides only under a modal, still showed Y). A held key
 * opens once.
 */
export function openUnlockByKey(repeat: boolean): boolean {
  if (drawnChips <= 0 || modalUp() || modeCardOpen()) return false
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) return false
  const me = useCyberspace.getState().identity.pubkey
  const now = unlockOnScreen(useBlueprintUnlock.getState().queue, me, useBlueprints.getState().cards, seenOf(me))
  if (!now) return false
  if (!repeat) openBlueprintUnlock(now.unlock.rowKey, now.names.length > 1)
  return true
}

// The offer's key asks here through hud/blueprintUnlockKey.ts, so the key handlers never load this file.
lendUnlockOpener(openUnlockByKey)
export { openOfferedByKey }

/** Whether the bag stands open on the card the chip opened it on: BLUEPRINTS shown, and nothing else picked since. */
export function bagOpenedByChip(): boolean {
  const { openedFor } = useBlueprintUnlock.getState()
  if (!openedFor || !listOpenNow()) return false
  const { pick, focus } = useBagOpen.getState()
  // Picked as the bag opened (its row is lit and picked), or not yet drawn (the focus still waiting).
  return pick ? pick.key === openedFor : focus === null || focus === openedFor
}

/**
 * The offer's key again with the bag still on the card the chip opened: the bag closes and the mouse is taken back, as
 * I closing it does (owner, 2026-12-14, the shard card's rule). False, and nothing done, when the bag is not that one.
 */
export function closeBagOpenedByChip(): boolean {
  if (!bagOpenedByChip() || !customModesApply()) return false
  noteOpenedFor(null)
  noteExamineFor(null)
  closeAndRecapture(closeBagByHand)
  return true
}

/**
 * The offer's key while the chip's bag is up: the first press only, never from a field with the caret, and only while
 * the chip's own dialogs are the top ones (the bag, and EXAMINE over it while that is up: nothing opened over them).
 * The shard card's rule (hud/shardCardKey.ts useCloseByOfferKey), which is for one dialog; this one stands on two.
 */
function useCloseByKey(open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    const onKey = (e: KeyboardEvent): void => {
      if (!isShardOfferKey(e.code) || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      const mine = useBlueprintUnlock.getState().examineFor ? 2 : 1
      if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' && document.querySelectorAll('[aria-modal="true"]').length > mine) return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, close])
}

/**
 * For as long as App is up: what waits for a card already seen is let go (the BLUEPRINTS list opened, or its card
 * marked seen), and the offer's key closes the bag the chip opened, while it stays on that card.
 */
export function useBlueprintUnlockWatch(): void {
  const me = useCyberspace((s) => s.identity.pubkey)
  const queue = useBlueprintUnlock((s) => s.queue)
  const openedFor = useBlueprintUnlock((s) => s.openedFor)
  const cards = useBlueprints((s) => s.cards)
  const seen = useItemsSeen((s) => (s.ready && !!me && s.owner === me ? s.seen : null))
  const sheet = useTerrain((s) => s.sheet)
  const tab = useBagOpen((s) => s.tab)
  const listOpen = sheet && tab === 'blueprints'
  const picked = useBagOpen((s) => s.pick?.key ?? null)
  const keyed = useCustomModesApply()
  useEffect(() => { dropSeenUnlocks() }, [me, queue, cards, seen, listOpen])
  // The bag shut, another tab, or another row picked: the key is no longer that bag's.
  const stillThat = !!openedFor && listOpen && (picked === null || picked === openedFor)
  useEffect(() => { if (openedFor && !stillThat) noteOpenedFor(null) }, [openedFor, stillThat])
  // The bag shut under the sheet (I, or a mode change): the sheet goes with it.
  const examineFor = useBlueprintUnlock((s) => s.examineFor)
  useEffect(() => { if (examineFor && !listOpen) noteExamineFor(null) }, [examineFor, listOpen])
  // The catch-up, once for this identity on this device, in normal play: not the tour, /demo or the newcomer view.
  const loadedFor = useBlueprints((s) => s.loadedFor)
  const demo = useDemo((d) => d.active)
  const touring = useTutorial((t) => t.active)
  const newcomer = useNewcomerView()
  const quiet = demo || touring || newcomer || !keyed
  useEffect(() => {
    if (me && loadedFor === me && !quiet) runBlueprintCatchUp(me, useBlueprints.getState().cards, (c) => foundWords(recordTitle(c.record)))
  }, [me, loadedFor, quiet])
  const close = useCallback(() => { closeBagOpenedByChip() }, [])
  useCloseByKey(stillThat && keyed, close)
}

/** Every card whose words have been put in the status region on this page: each is announced once. */
const announced = new Set<string>()

/**
 * The stack's last line: the status region, always there and empty until a chip comes up, and the chip. Nothing else
 * is drawn while nothing waits, so no gap is left.
 */
export function BlueprintUnlockLine(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const queue = useBlueprintUnlock((s) => s.queue)
  const cards = useBlueprints((s) => s.cards)
  const seen = useItemsSeen((s) => (s.ready && !!me && s.owner === me ? s.seen : null))
  // Another identity on screen: what waited for the last one is let go.
  useEffect(() => { keepUnlocksOf(me) }, [me])
  const sheet = useTerrain((s) => s.sheet)
  const tab = useBagOpen((s) => s.tab)
  // The BLUEPRINTS list open: every card is being looked at, so no chip (what waits is let go by the watch).
  // A dialog up (the chest a card was just taken from, EXAMINE, the bag): the chip waits under none of them, so its
  // moment plays where it is seen, once the dialog is closed.
  const modal = useModalUp()
  // The tutorial's card up: its steps point into the scene, so the chip waits the same way, until that card is folded or gone.
  const guided = useTutorial(tutorialCardUp)
  // The tutorial's finish chest, near and not opened: it is there to be tapped, so nothing comes up beside it yet.
  const chest = useFinishChestHold()
  const now = modal || guided || chest || (sheet && tab === 'blueprints') ? null : unlockOnScreen(queue, me, cards, seen)
  const key = now?.unlock.rowKey ?? null
  // The chip drawn: nothing is put ahead of it in the queue, even before its moment has played (store/blueprintUnlock.ts orderQueue).
  useLayoutEffect(() => { noteUnlockOnScreen(key); return () => noteUnlockOnScreen(null) }, [key])
  const line = useRef<HTMLDivElement>(null)
  const { spot, dx, dy } = useCardPlace(line, now !== null)
  const many = (now?.names.length ?? 0) > 1
  const found = now ? (many ? `You found ${now.names.length} blueprints` : now.unlock.found) : ''
  // The words go into a region already on the page, after the chip is drawn: that change is what is announced.
  const [said, setSaid] = useState('')
  useEffect(() => {
    if (key === null) { setSaid(''); return }
    if (announced.has(key)) return
    announced.add(key)
    setSaid(found)
  }, [key, found])
  return (
    <>
      <span className="sr-only" role="status" data-unlock-status="">{said}</span>
      {now && (
        <div ref={line} className={`bpunlock-line${spot && !spot.home ? ' is-moved' : ''}`} style={spot && !spot.home ? { '--card-dx': `${dx}px`, '--card-dy': `${dy}px`, '--card-w': `${CARD_SIZES[spot.size]!.w}px` } as CSSProperties : undefined}>
          {/* Keyed by its card, so the next one waiting plays its own moment. */}
          {spot && <UnlockPlate key={now.unlock.rowKey} unlock={now.unlock} card={now.card} views={now.views} names={now.names} size={spot.size} />}
        </div>
      )}
    </>
  )
}

/**
 * The EXAMINE sheet the chip opened: the blueprint whole, with its layout (hud/blueprint/BlueprintsModal.tsx
 * BlueprintExamine, the one the BLUEPRINTS rows open), over the bag standing on that card. Closed by its ✕, Esc or a
 * tap outside, the bag is there on that row. Drawn from App, outside the stack, so it stays while the stack is away.
 */
export function BlueprintUnlockExamine(): JSX.Element | null {
  const examineFor = useBlueprintUnlock((s) => s.examineFor)
  const card = useBlueprints((s) => (examineFor ? s.cards.find((c) => c.rowKey === examineFor) : undefined))
  const views = card ? cardViews(card) : null
  const gone = !!examineFor && (!card || !views)
  useEffect(() => { if (gone) noteExamineFor(null) }, [gone])
  if (!card || !views) return null
  return <BlueprintExamine card={card} views={views} onClose={() => noteExamineFor(null)} />
}

/** For tests: nothing announced yet. */
export function resetUnlockAnnounced(): void {
  announced.clear()
}

/** How long after a finger lifts its tap's click may still come (ms): the card under it stays until then. */
export const TAP_DONE_MS = 450

function UnlockPlate({ unlock, card, views, names, size }: { unlock: BlueprintUnlock; card: BlueprintCard; views: CardViews; names: readonly string[]; size: number }): JSX.Element {
  const reduced = useReducedMotion()
  // Decided once, as it comes on screen: its moment plays only if it has not, and never under reduced motion.
  const [first] = useState(() => firstStep(unlock.played, reduced))
  const [step, setStep] = useState(first)
  const [revealing, setRevealing] = useState(first < REVEAL_STEPS)

  useEffect(() => {
    drawnChips += 1
    // When it came on screen, so Y answers the newest offer up (hud/portalKey.ts portalNewest).
    const shown = noteUnlockChipShown()
    return () => { drawnChips -= 1; shown() }
  }, [])
  // In somebody's hands (a finger or the pointer on it, the focus in it), nothing takes its place: a ship's card raised
  // meanwhile waits until they let go (store/blueprintUnlock.ts orderQueue). The pointer and the focus are held apart,
  // so a mouse leaving does not let go of a chip the focus is still in. A finger lifted has not let go yet: its tap's
  // click comes after, and must land on the card the finger went down on, so it is let go TAP_DONE_MS later.
  const hand = useRef({ pointer: false, focus: false, timer: undefined as ReturnType<typeof setTimeout> | undefined, downHere: false })
  const tell = (): void => noteUnlockHeld(hand.current.pointer || hand.current.focus)
  useEffect(() => () => { clearTimeout(hand.current.timer); noteUnlockHeld(false) }, [])
  const letGoLater = (): void => {
    clearTimeout(hand.current.timer)
    hand.current.timer = setTimeout(() => { hand.current.pointer = false; tell() }, TAP_DONE_MS)
  }
  const hands = {
    onPointerEnter: (e: ReactPointerEvent) => { if (e.pointerType === 'mouse') { hand.current.pointer = true; tell() } },
    onPointerDown: () => { clearTimeout(hand.current.timer); hand.current.pointer = true; hand.current.downHere = true; tell() },
    onPointerLeave: (e: ReactPointerEvent) => { if (e.pointerType === 'mouse') { hand.current.pointer = false; tell() } else if (hand.current.pointer) letGoLater() },
    onPointerCancel: (e: ReactPointerEvent) => { if (e.pointerType !== 'mouse') letGoLater() },
    // A mouse is still over it until it leaves.
    onPointerUp: (e: ReactPointerEvent) => { if (e.pointerType !== 'mouse') letGoLater() },
    onFocus: () => { hand.current.focus = true; tell() },
    onBlur: (e: ReactFocusEvent) => { const to = e.relatedTarget as Node | null; if (!to || !e.currentTarget.contains(to)) { hand.current.focus = false; tell() } },
  }
  // A tap or a click acts only on the card it began on: one that began on another card (which this one has since
  // replaced) does nothing here. A key's press (no pointer, detail 0) always acts.
  const mine = (e?: { detail?: number }): boolean => !e || !e.detail || hand.current.downHere
  // Esc puts it away, with every one waiting that was raised with it, and opens nothing; the mouse keeps looking with it up.
  useEscape('chip', true, () => dismissBlueprintBatch(unlock.rowKey), KEEPS_LOOK)

  useEffect(() => {
    // Read live, not from the render: a mount's effect may run twice (StrictMode), and the sound plays once.
    const waiting = useBlueprintUnlock.getState().queue.find((u) => u.rowKey === unlock.rowKey)
    if (waiting && !waiting.played) {
      markUnlockPlayed(unlock.rowKey)
      sfx.play('blueprint')
    }
    if (first >= REVEAL_STEPS) return
    let n = 0
    let stepper: ReturnType<typeof setInterval> | undefined
    setStep(0)
    const start = setTimeout(() => {
      const next = (): void => {
        n += 1
        setStep(n)
        if (n >= REVEAL_STEPS && stepper !== undefined) clearInterval(stepper)
      }
      next()
      stepper = setInterval(next, REVEAL_STEP_MS)
    }, REVEAL_START_MS)
    const end = setTimeout(() => setRevealing(false), REVEAL_MS)
    return () => { clearTimeout(start); clearTimeout(end); if (stepper !== undefined) clearInterval(stepper) }
  }, [unlock.rowKey, first])

  const name = views.record.title
  const many = names.length > 1
  const whole = views.full ?? views.finder
  // Reduced motion asked for while it plays: whole at once.
  const at = reduced ? REVEAL_STEPS : step
  const thumb = itemChamfer(card)
  const px = CARD_THUMB[size] ?? THUMB_PX
  // Live: the keycap comes and goes with the key (store/modeOrder.ts).
  const keyed = useCustomModesApply()
  return (
    <div className={`bp-unlock${size > 0 ? ' bp-unlock--small' : ''}${revealing && !reduced ? ' is-revealing' : ''}`} style={thumb.style} {...hands} data-unlock={unlock.rowKey} data-item={thumb.item || undefined} data-mark={thumb.mark ?? undefined} data-many={many || undefined}>
      <div className="bp-unlock__plate chamfered">
        <button type="button" className="bp-unlock__open" onClick={(e) => { if (mine(e)) openBlueprintUnlock(unlock.rowKey, many) }} aria-label={many ? `${names.length} new blueprints, ${names.join(', ')}: open them in your bag` : `${name}, a new blueprint: open it in your bag`} aria-keyshortcuts={keyed ? SHARD_OFFER_KEY : undefined}>
          <span className="bp-unlock__thumb">
            {/* Those under the first, dealt out from behind it as it comes: two edges stand for any number. */}
            {many && <span className="bp-unlock__under chamfered" aria-hidden="true" />}
            {names.length > 2 && <span className="bp-unlock__under bp-unlock__under--last chamfered" aria-hidden="true" />}
            <Chamfer size={px} className={thumb.className || undefined}>
              {/* Still once whole: drawn once, no smoke drifting and nothing cycling while the chip waits. */}
              <BlueprintModel view={assembledView(whole, at)} size={px} label={name} still={at >= REVEAL_STEPS} />
              <ItemTab mark={thumb.mark} />
              <CardPrizeCorner card={card} record={views.record} size={px} />
            </Chamfer>
          </span>
          <span className="bp-unlock__text">
            <span className="bp-unlock__kicker">{newBlueprintsLabel(names.length)}</span>
            <span className="bp-unlock__rule" aria-hidden="true" />
            <span className="bp-unlock__name">{unlockName(names)}</span>
            <span className="bp-unlock__act" aria-hidden="true">
              <span className="bp-unlock__go chamfered">{OPEN_LABEL}<ChevronRight size={12} strokeWidth={3} /></span>
              {keyed && <kbd className="bp-unlock__key">{SHARD_OFFER_KEY}</kbd>}
              {/* One of the catch-up: its place in it, a plain count. */}
              {unlock.of && <span className="bp-unlock__count">{unlock.of.n} / {unlock.of.total}</span>}
            </span>
          </span>
        </button>
        <button type="button" className="bp-unlock__close" onClick={(e) => { if (mine(e)) (many ? dismissBlueprintBatch : dismissBlueprintUnlock)(unlock.rowKey) }} aria-label={many ? `Dismiss ${names.length} new blueprints` : `Dismiss ${name}`}>✕</button>
        <span className="bp-unlock__sheen" aria-hidden="true" />
      </div>
    </div>
  )
}
