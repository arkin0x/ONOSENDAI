/**
 * buildRoute.ts: "Build something", followed one press at a time until
 * something stands in the world (owner, 2026-11-23: "this step doesnt pulse
 * anything, and shows too many things from the menu at once. it should
 * follow each step until you place something in the world").
 *
 * One tour step (tutorial/script.ts BUILD_PLACE) whose next press is worked
 * out again from what the player has really done each time anything changes
 * (buildStage), so going off script never strands them: closing the menu
 * early points back at the menu button, another shard picked is as good as
 * the first, a shard already in the workshop skips the moving. The stage's
 * line stands in place of the step's hint and its control pulses (the step
 * note and highlight; the pulse survives a control's class changing,
 * hud/TutorialCoach.tsx markPulse):
 *
 *   1. menu      the menu button, while the menu is shut;
 *   2. loot      OTHER LOOT, with ITEMS alone in the menu: the BAG opens on
 *                its ITEMS tab, OTHER LOOT chosen (unified BAG plan, PR 5:
 *                the lists live only in the bag), and the menu shuts;
 *   3. actions   ACTIONS on a shard's row in the bag; then
 *      move      MOVE TO WORKSHOP under it;
 *   4. placeit   PLACE IT on the row that now says MOVED INTO WORKSHOP: the
 *                shard is lined up at the cursor and the bag shuts (owner,
 *                2026-12-03: only MAIN and VIEW, no mode button, so the tour
 *                places from the inventory, PROPOSAL-v2.md phase 5); the same
 *                press on a touch screen and with a mouse, no key needed;
 *   5. place     HIDE on the placing bar, aimed with the arrows.
 *
 * Off script, the shard already in the workshop with no PLACE IT row (the
 * row gone, or moved before the step), everything goes through the bag
 * (unified BAG plan, PR 6: the PLACE HERE chooser and "Place an object" are
 * gone): the bag open on any tab, its SHARDS tab ('shards'); on SHARDS ›
 * FEED, its MINE chip ('mine'); on SHARDS › MINE, the shard ('pick'), then
 * PLACE on the line over the tiles ('placeshard'). The
 * bag shut: the menu button ('reopen'), then BUILD in CREATE ('build'), which
 * on the teaching list starts BUILD mode, then the BUILD bar's BUILD ('make'),
 * which opens the bag on MAKE, then SHARDS as above. The bag on another tab
 * before the shard is moved: its ITEMS tab ('items'); on KEY ITEMS, its OTHER
 * LOOT chip ('keys').
 *
 * The step waits for 'placed' (something placed since it came up) and stays
 * on its ✓ with FINISH (TutorialStep stay); BACK and SKIP stay as on every
 * step. Nothing here moves or places anything, and no event is made here: those are the
 * player's presses.
 */

import { registerTutorialEffect, registerTutorialWatcher, useTutorial } from '../store/useTutorial'
import { useBuilder } from '../store/useBuilder'
import { useShards } from '../store/useShards'
import { useWorkshop } from '../store/useWorkshop'
import { usePanelLayout } from '../store/usePanelLayout'
import { useMenuIsOpen } from '../hooks/useMenuOpen'
import { useOpenActions, usePlaceIt } from '../hud/InventoryPanel'
import { useTerrain } from '../store/useTerrain'
import { setBagPickOnly, useBagOpen, type BagTab } from '../terrain/bagOpen'
import { MENU_SHUT } from './script'

/** Where the player is in placing something. */
export type BuildStage = 'menu' | 'loot' | 'items' | 'keys' | 'actions' | 'move' | 'placeit' | 'shards' | 'mine' | 'pick' | 'placeshard' | 'reopen' | 'build' | 'make' | 'place'

/** What buildStage reads: the player's real state, nothing the tour keeps. */
export interface BuildFacts {
  menuOpen: boolean
  /** The BAG open on ITEMS: 'loot' for its OTHER LOOT chip, 'keys' for KEY ITEMS. */
  itemsOpen: 'keys' | 'loot' | null
  /** The tab the BAG is open on, or null with it shut; 'feed' for SHARDS on FEED (everyone's shards, not the one moved). */
  bagTab?: BagTab | 'feed' | null
  /** A shard picked on SHARDS, so the line over the tiles shows its PLACE. */
  shardPicked?: boolean
  /** ACTIONS open on a shard's row in OTHER LOOT. */
  shardActionsOpen: boolean
  /** A shard of the player's is in the workshop: moved there in this step, or there already. */
  inWorkshop: boolean
  /** PLACE IT stands on a row just moved into the workshop (hud/InventoryPanel.tsx TakenRow). */
  placeIt?: boolean
  /** The teaching BUILD mode on. */
  building: boolean
  /** Something lined up to place. */
  lined: boolean
}

/** The next press, from what the player has done, the latest first so any order of doing it lands right. Pure. */
export function buildStage(f: BuildFacts): BuildStage {
  // The bag's tab; ITEMS when only `itemsOpen` is told.
  const bag = f.bagTab !== undefined ? f.bagTab : f.itemsOpen !== null ? 'items' : null
  if (f.lined) return 'place'
  if (f.placeIt && f.itemsOpen === 'loot') return 'placeit'
  if (f.inWorkshop) {
    if (bag === 'shards') return f.shardPicked ? 'placeshard' : 'pick'
    if (bag === 'feed') return 'mine'
    if (bag !== null) return 'shards'
    if (f.building) return 'make'
    return f.menuOpen ? 'build' : 'reopen'
  }
  if (f.itemsOpen === 'loot') return f.shardActionsOpen ? 'move' : 'actions'
  if (f.itemsOpen === 'keys') return 'keys'
  if (bag !== null) return 'items'
  return f.menuOpen ? 'loot' : 'menu'
}

/** Each stage's line, in place of the step's hint, and the control it pulses: always a real button, on a phone too. */
export const BUILD_STAGES: Readonly<Record<BuildStage, { note: string; glow: string | null }>> = {
  menu: { note: 'Open the menu.', glow: MENU_SHUT },
  loot: { note: 'Tap OTHER LOOT.', glow: '[data-panel-id="items"] .items-kinds__go--loot' },
  // The BAG's ITEMS tab (hud/InventoryPanel.tsx BagItems): its chips, then OTHER LOOT's rows.
  keys: { note: 'Your shards are in OTHER LOOT: tap OTHER LOOT.', glow: '.bagitems__chip[data-chip="loot"]' },
  actions: { note: 'Pick a shard: tap its ACTIONS.', glow: '.terrain-sheet .items-modal--loot [data-kind="shard"] .held__acts .chest__act' },
  move: { note: 'Tap MOVE TO WORKSHOP.', glow: '.terrain-sheet .items-modal--loot .held__move' },
  placeit: { note: 'Tap PLACE IT to put it in the world.', glow: '.terrain-sheet .items-modal--loot .held__place' },
  // The bag on another tab before the shard is moved: ITEMS has it.
  items: { note: 'Your shards are in ITEMS: tap ITEMS.', glow: '.terrain-sheet__tab[data-tab="items"]' },
  // In the workshop now: the bag's SHARDS lists it, and PLACE on its line puts it in the world (terrain/BagShards.tsx, BagPick.tsx).
  shards: { note: 'It is in your workshop: tap SHARDS.', glow: '.terrain-sheet__tab[data-tab="shards"]' },
  mine: { note: 'Your shards are in MINE: tap MINE.', glow: '.bagshards__source[data-source="mine"]' },
  pick: { note: 'Tap the shard you moved.', glow: '.bagshards--mine .bagshard__hit:not(:disabled)' },
  placeshard: { note: 'Tap PLACE to put it in the world.', glow: '.terrain-sheet .bagpick__place' },
  reopen: { note: 'Open the menu: CREATE has BUILD.', glow: MENU_SHUT },
  build: { note: 'Tap BUILD in CREATE.', glow: '[data-panel-id="create"] .shards__build' },
  // The teaching BUILD bar's one BUILD (hud/BuildBar.tsx): the bag on MAKE.
  make: { note: 'Tap BUILD to open your bag.', glow: '.buildbar__make' },
  // The placing bar's own button (hud/DeployBar.tsx): HIDE (LOCAL is a tag on its title line, not on the button).
  place: { note: 'Aim with the arrows, then tap HIDE to place it.', glow: '.deploybar__deploy' },
}

/** Workshop shards that are the player's own (not the tour's copies, tutorial-...). */
function ownShards(): number {
  return useWorkshop.getState().shards.filter((s) => !s.id.startsWith('tutorial-')).length
}

/**
 * The build step's effect: ITEMS first and alone in the menu while the step
 * is up (usePanelLayout front and frontOnly, never written to the saved
 * order), CREATE in its place for BUILD off script, and the stage worked out
 * again on every change. Returns what takes it all away.
 */
registerTutorialEffect('teach-build', () => {
  const index = useTutorial.getState().index
  const layout = usePanelLayout.getState()
  layout.setFront('items')
  layout.setFrontOnly(true)
  // A bag opened from an empty slot picks here too, so the shard tapped is the one the step places.
  setBagPickOnly(true)
  const point = (): void => {
    const open = useOpenActions.getState().open
    const hasDoc = typeof document !== 'undefined'
    const sheet = useTerrain.getState().sheet
    const bagNow = useBagOpen.getState()
    const facts: BuildFacts = {
      menuOpen: useMenuIsOpen.getState().open,
      itemsOpen: sheet && bagNow.tab === 'items' ? bagNow.itemsChip : null,
      bagTab: !sheet ? null : bagNow.tab === 'shards' && bagNow.source === 'feed' ? 'feed' : bagNow.tab,
      shardPicked: sheet && bagNow.tab === 'shards' && bagNow.pick?.tab === 'shards' && !bagNow.forSlot,
      shardActionsOpen: open !== null && hasDoc && document.querySelector(`[data-actions-row="${CSS.escape(open)}"][data-kind="shard"]`) !== null,
      // A row saying MOVED INTO WORKSHOP counts at once, while the move is still fetching its pieces.
      inWorkshop: ownShards() > 0 || (hasDoc && document.querySelector('.terrain-sheet .items-modal--loot .held__row--moved') !== null),
      placeIt: usePlaceIt.getState().ready > 0,
      building: useBuilder.getState().active,
      lined: useShards.getState().pending !== null,
    }
    const at = buildStage(facts)
    const want = at === 'build' || at === 'reopen' ? 'create' : 'items'
    if (usePanelLayout.getState().front !== want) usePanelLayout.getState().setFront(want)
    const stage = BUILD_STAGES[at]
    useTutorial.getState().noteStep(index, stage.note)
    useTutorial.getState().highlightStep(index, stage.glow)
  }
  // The bag shown on ITEMS (opened there, or ITEMS tapped) while the shard is still in OTHER LOOT: ITEMS on OTHER LOOT
  // at once, so the step needs no tap on its chip (ITEMS opens on KEY ITEMS otherwise). KEY ITEMS chosen after is
  // left alone.
  const toLoot = (): void => {
    const b = useBagOpen.getState()
    if (useTerrain.getState().sheet && b.tab === 'items' && b.itemsChip === 'keys' && ownShards() === 0) useBagOpen.setState({ itemsChip: 'loot' })
  }
  toLoot()
  point()
  const offs = [
    useMenuIsOpen.subscribe(point),
    useTerrain.subscribe((s, prev) => { if (s.sheet !== prev.sheet) { if (s.sheet) toLoot(); point() } }),
    useBagOpen.subscribe((s, prev) => { if (s.tab === 'items' && prev.tab !== 'items') toLoot() }),
    useBagOpen.subscribe((s, prev) => { if (s.tab !== prev.tab || s.itemsChip !== prev.itemsChip || s.source !== prev.source || s.pick !== prev.pick || s.forSlot !== prev.forSlot) point() }),
    useOpenActions.subscribe(point),
    usePlaceIt.subscribe(point),
    useWorkshop.subscribe((s, prev) => { if (s.shards !== prev.shards) point() }),
    useBuilder.subscribe((s, prev) => { if (s.active !== prev.active) point() }),
    useShards.subscribe((s, prev) => { if (s.pending !== prev.pending) point() }),
  ]
  return () => {
    for (const off of offs) off()
    setBagPickOnly(false)
    const l = usePanelLayout.getState()
    l.setFrontOnly(false)
    if (l.front === 'items' || l.front === 'create') l.setFront(null)
  }
})

/** Something placed in the world since the step came up (useShards placedLast, set on every placement). */
registerTutorialWatcher('placed', (onDone) => {
  const before = useShards.getState().placedLast
  let fired = false
  return useShards.subscribe((s) => {
    if (fired || s.placedLast === null || s.placedLast === before) return
    fired = true
    onDone()
  })
})
