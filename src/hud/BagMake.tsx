/**
 * BagMake.tsx - the BAG's MAKE tab (unified BAG plan, PR 6; owner, 2026-12-05: "I want the Bag modal to replace the
 * BUILD overlay. You should be able to see all of the things you have, and you should be able to create new things
 * (message, forge, seal, etc.)").
 *
 * A grid of tiles in the 80px chamfered frames every picture in the bag wears: SHARD (the bag's SHARDS tab, where NEW
 * makes one: owner, 2026-12-10), MESSAGE, AUDIO, ITEM (forge), CHEST (seal), DOOR (seal), SEED, BLUEPRINT, CASHU, and
 * AGAIN while there is a last placement to repeat. Beside the last of them OPEN WORKSHOP, across the rest of that
 * row: the workshop as you left it, as the menu's OPEN WORKSHOP opens it (owner, 2026-12-10: "let's put a large 3-col
 * 'Open Workshop' button where the red scribble is. make it white. Use the shard symbol icon."; 2026-12-11: dark like the
 * other tiles, white icon and word). Under them, PLACED BY
 * YOU with how many things you have placed: the Stashed bags list. Tiles that need TERRAIN or blueprints are not
 * offered on the teaching list (newcomers, the tour), as the BUILD bar left them out (store/modeOrder.ts
 * TEACHING_MODES): BLUEPRINT.
 *
 * Each tile opens today's composer for it, unchanged inside (hud/StashModals.tsx), over the bag; its last button
 * places. A tile whose thing is lined up at once (CHEST, DOOR, AGAIN) goes through the bag's own PLACE
 * (terrain/bagPlace.ts placeFromBag). Either way the thing is placed where its own PLACE always placed it: in MAIN at
 * the spot the crosshair points at (store/mainPlace.ts), in VIEW at VIEW's cursor (store/placeSession.ts), in the
 * teaching BUILD mode at the build cursor, through the same cards.
 *
 * The way back (terrain/bagOpen.ts `returnTo`, hud/stash.ts): when a composer's thing is lined up the bag closes, so
 * the cards have the screen, and keeps MAKE; CANCEL, or DONE on the copy lined up after a placement, brings MAKE back.
 * A door sealed brings MAKE back too: what is placed next goes into its room, as the PLACE HERE chooser stayed up for
 * it before. Closing the bag by hand then (✕, Esc, I) ends the room, as the chooser's ✕ did. A chest's AIM still goes
 * back to the chest composer (hud/stash.ts `returnToChest`). Escape closes the composer first, then the bag.
 *
 * /demo builds nothing (store/tourBuilds.ts): a tile says so in the line over the grid, the same guard every PLACE asks
 * (store/hotbarPlace.ts busy), and nothing opens.
 *
 * Lent to the bag (terrain/bagPanels.ts), so the light modules that import the bag never load a composer. Nothing here
 * is written anywhere: what is made is kept by its own per-npub stores.
 */

import { CopyPlus, DoorClosedLocked, PackageOpen } from 'lucide-react'
import { useBlueprintTool } from '../store/useBlueprintTool'
import { useBuilder } from '../store/useBuilder'
import { copyLinedUp, useAgainName, useShards } from '../store/useShards'
import { useTerrain } from '../store/useTerrain'
import { useWorkshop } from '../store/useWorkshop'
import { busy } from '../store/hotbarPlace'
import { beginMainPlacing, mainRefusal } from '../store/mainPlace'
import { currentPadMode } from '../store/padMode'
import { customModesApply, TEACHING_MODES, useEffectiveModes } from '../store/modeOrder'
import { lendBagPanel } from '../terrain/bagPanels'
import { bagView, noteRefused, showSource, showTab, useBagOpen } from '../terrain/bagOpen'
import { placeFromBag } from '../terrain/bagPlace'
import { sealAChest, sealADoor } from './ShardsPanel'
import { useStash } from './stash'
import { ItemIcon } from './ItemIcon'
import { ItemThumb, THUMB_ICON_PX } from './ItemThumb'
import { Chamfer } from './ui/Chamfer'
import { GoArrow } from './ui/GoArrow'
import type { HiddenType } from '../lib/hidden'

/** What MAKE can make. */
export type MakeId = 'shard' | 'message' | 'audio' | 'key' | 'chest' | 'door' | 'seed' | 'blueprint' | 'cashu' | 'again'

interface MakeTile {
  id: MakeId
  word: string
  /** What it does, in the tooltip. */
  title: string
  /** The kind whose picture the tile wears (hud/ItemIcon.tsx), else its own lucide icon. */
  kind?: HiddenType
  /** A message's picture as a coin: lucide's Bitcoin in the coin's orange (hud/ItemIcon.tsx). */
  coin?: true
  /** Not on the teaching list: it needs TERRAIN or blueprints, which the teaching list leaves out. */
  teaching?: false
}

/** The tiles, in the order the BUILD bar had its makers (arkinox, 2026-11-09: each in the same cell every time); AGAIN last. */
export const MAKE_TILES: readonly MakeTile[] = [
  { id: 'shard', word: 'SHARD', kind: 'shard', title: 'Your shards: place one where you aim, or make a new one' },
  { id: 'message', word: 'MESSAGE', kind: 'message', title: 'Write a message and hide it where you aim' },
  { id: 'audio', word: 'AUDIO', kind: 'audio', title: 'Hide an audio file where you aim, encrypted: only finders can play it' },
  { id: 'key', word: 'ITEM', kind: 'key', title: 'Forge an item: a keypair whoever finds it can TAKE, and a chest can be sealed to it' },
  { id: 'chest', word: 'CHEST', kind: 'chest', title: 'Place a chest, then seal a message, a shard or an item in it' },
  { id: 'door', word: 'DOOR', title: 'Place a door: whatever you place in its red cube at its height is sealed to it' },
  { id: 'seed', word: 'SEED', kind: 'seed', title: 'Pick a DNA, see what it grows, and plant it where you aim' },
  { id: 'blueprint', word: 'BLUEPRINT', kind: 'blueprint', title: 'Blueprint: an air gapped build that compiles into a prize when smashed', teaching: false },
  // Last (owner, 2026-12-05: "lets add cashu as a final option here").
  { id: 'cashu', word: 'CASHU', kind: 'message', coin: true, title: 'Paste a cashu token and hide it where you aim: whoever finds it can claim the sats' },
]

/** The line over the grid with nothing to say. */
export const MAKE_LINE = 'Cyberspace is what you make it! Put something new into the world:'

/** The tiles offered: all of them past the tour, the teaching list's on it. */
export function makeTiles(teaching: boolean): readonly MakeTile[] {
  return teaching ? MAKE_TILES.filter((t) => t.teaching !== false) : MAKE_TILES
}

/** Why nothing can be made now (the tour, a hide sending, something lined up; in MAIN, a spot your body takes), or null. */
export function makeRefusal(): string | null {
  return busy() ?? mainRefusal()
}

/** A copy lined up after a placement is no work of yours to lose: it stands down before something new is made, as the hotbar's PLACE does. */
function standCopyDown(): void {
  const sh = useShards.getState()
  if (copyLinedUp(sh)) sh.cancelDeploy()
}

/** A composer over the bag (MESSAGE, CASHU, AUDIO, ITEM, SEED): its last button places, and the bag keeps MAKE for the way back. */
function openComposer(open: () => void): string | null {
  const why = makeRefusal()
  if (why) return why
  standCopyDown()
  open()
  return null
}

/** Something lined up at once (CHEST, DOOR, AGAIN), through the bag's PLACE: why not, or null. */
function lineUp(start: () => void): string | null {
  return placeFromBag('make', () => {
    standCopyDown()
    start()
    return useShards.getState().pending !== null ? null : 'That could not be placed.'
  })
}

/** OPEN WORKSHOP: the workshop on the shard you had on the bench, as the menu's OPEN WORKSHOP opens it (hud/ShardsPanel.tsx), never a new one. */
export function openWorkshop(): void {
  useWorkshop.getState().openWorkshop()
}

/** A tile tapped: its composer, its maker, or why not, said in the line over the grid. */
export function makeTile(id: MakeId): void {
  let why: string | null = null
  switch (id) {
    // SHARD: the bag's SHARDS tab on your own (MINE), where a shard is placed or equipped and NEW makes one (owner,
    // 2026-12-10: the only tile that started no flow to put something in the world).
    case 'shard': showTab('shards'); showSource('mine'); break
    case 'message': why = openComposer(() => useStash.getState().openMessage()); break
    case 'cashu': why = openComposer(() => useStash.getState().openCashu()); break
    case 'audio': why = openComposer(() => useStash.getState().openAudio()); break
    case 'key': why = openComposer(() => useStash.getState().openKey()); break
    case 'seed':
      why = openComposer(() => {
        // In MAIN, aimed first: SEED's composer measures its seed for the spot it will land on (store/hotbarPlace.ts).
        if (customModesApply() && currentPadMode() === 'terrain') beginMainPlacing()
        useStash.getState().openSeed()
      })
      break
    case 'chest': why = lineUp(sealAChest); break
    case 'door': why = lineUp(sealADoor); break
    case 'again': why = lineUp(() => useShards.getState().placeAgain()); break
    case 'blueprint':
      // The Blueprint tool places nothing where you aim (it captures a build), so a crosshair on your body never refuses it.
      why = busy()
      if (!why) useBlueprintTool.getState().openTool()
      break
  }
  noteRefused(why)
}

/** A tile's picture: its kind's, or its own icon in the same frame. */
function TilePicture({ t }: { t: MakeTile }): JSX.Element {
  if (t.kind) return <ItemThumb type={t.kind} coin={t.coin} />
  const Icon = t.id === 'door' ? DoorClosedLocked : CopyPlus
  return <Chamfer className="itemthumb"><Icon className={`itemthumb__icon itemthumb__icon--${t.id}`} size={THUMB_ICON_PX} strokeWidth={1.75} aria-hidden /></Chamfer>
}

function Tile({ t }: { t: MakeTile }): JSX.Element {
  return (
    <li className="bagmake__cell">
      <button type="button" className="terrain-kind bagmake__tile" data-make={t.id} title={t.title} onClick={(ev) => { ev?.currentTarget?.blur?.(); makeTile(t.id) }}>
        <TilePicture t={t} />
        <span className="terrain-kind__name bagmake__word">{t.word}</span>
      </button>
    </li>
  )
}

/**
 * OPEN WORKSHOP, after the last tile: across what is left of that row, or the whole of the next row when the last tile
 * ends one (styles.css .bagmake__ws, by how many columns the grid has), as tall as a tile's picture and level with it.
 */
function OpenWorkshop(): JSX.Element {
  return (
    <li className="bagmake__cell bagmake__ws">
      <button type="button" className="bagmake__wsbtn chamfered" title="Open the workshop where you left it" onClick={(ev) => { ev?.currentTarget?.blur?.(); openWorkshop() }}>
        <span className="bagmake__wsin">
          <ItemIcon type="shard" size={THUMB_ICON_PX} strokeWidth={1.75} className="bagmake__wsicon" />
          <span className="bagmake__wsword">OPEN WORKSHOP</span>
        </span>
      </button>
    </li>
  )
}

export function BagMake(): JSX.Element {
  const teaching = useEffectiveModes() === TEACHING_MODES
  const again = useAgainName()
  const placed = useShards((s) => s.mine.length)
  const said = useBagOpen((s) => s.refusal)
  const tiles = makeTiles(teaching)
  return (
    <>
      {/* The line every tab has over its list, its height kept: what MAKE does, or why a tile did nothing. */}
      <div className="terrain-sheet__sub bagpick" role="status"><span className="bagpick__words">{said ?? MAKE_LINE}</span></div>
      {/* What scrolls: the tiles, then PLACED BY YOU under them. */}
      <div className="bagmake">
        <ul className="bagmake__grid" aria-label="Make">
          {tiles.map((t) => <Tile key={t.id} t={t} />)}
          {/* After the tiles, so no tile moves as it comes and goes; OPEN WORKSHOP takes what is left of its row. */}
          {again !== null && <Tile t={{ id: 'again', word: 'AGAIN', title: `Place "${again}" again, with the same settings` }} />}
          <OpenWorkshop />
        </ul>
        <button type="button" className="bagmake__placed chamfered" onClick={() => useStash.getState().openBags()} title="Everything you have placed, by bag: tap one to fly to it">
          <PackageOpen size={15} strokeWidth={2} aria-hidden />
          <span className="bagmake__placedword">PLACED BY YOU</span>
          <span className="bagmake__count">{placed}</span>
          <GoArrow />
        </button>
      </div>
    </>
  )
}

lendBagPanel('make', BagMake)

// What a composer opened from MAKE lines up (its last button), or a MOVE from PLACED BY YOU: the bag closes for the
// cards and keeps MAKE, so CANCEL or DONE comes back to it. Read from the live state: a placement refused as it lined up
// (store/placeSession.ts beginOrRefuse) is gone again by now, and the bag stays.
useShards.subscribe((s, prev) => {
  if (s.pending === null || prev.pending !== null || useShards.getState().pending === null) return
  const b = useBagOpen.getState()
  if (!useTerrain.getState().sheet || b.tab !== 'make' || b.returnTo !== null) return
  useBagOpen.setState({ returnTo: bagView('make'), menuBack: false })
  useTerrain.getState().setSheet(false)
})

// A door's room ends when the bag that came back for it is closed with nothing lined up (past the tour, where the
// PLACE HERE chooser's ✕ ended it): a placing session in VIEW ends, and in MAIN the next placement starts at its own
// height again. The teaching BUILD mode keeps its room until EXIT, as before.
useTerrain.subscribe((s, prev) => {
  if (s.sheet || !prev.sheet) return
  queueMicrotask(() => {
    if (useTerrain.getState().sheet || useBagOpen.getState().returnTo !== null || !customModesApply()) return
    const sh = useShards.getState()
    if (sh.deployInto === null || sh.pending !== null || sh.deployStatus === 'working') return
    const b = useBuilder.getState()
    if (!b.active) useShards.setState({ deployInto: null })
    else if (b.quiet) b.exit()
  })
})

// CAPTURE FROM TERRAIN in the blueprint tool opened from MAKE: the bag goes, so the build can be aimed at.
useBlueprintTool.subscribe((s, prev) => {
  if (s.capturing && !prev.capturing && useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
})
