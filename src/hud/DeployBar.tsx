/**
 * DeployBar.tsx: placing a shard, or anything else, in the world.
 *
 * While this is up you are aiming, not moving: a deploy happens in BUILD mode
 * (store/useBuilder.ts), so the build cursor picks the spot (WASD, the pad,
 * the zoom, the View panel, all of it), the thing ghosts there, and the
 * action hides it at the build cursor. Nothing here moves your avatar.
 *
 * THE CARDS (owner, 2026-11-30: "each adjustable thing got its own card, and
 * scrolling would flip between the cards in the overlay - one card at a
 * time. Each setting should have a small cheap ... animated svg that visually
 * demonstrates what the setting does ... the small green text is not really
 * helpful"). The bar is one fixed height in every mode, top to bottom:
 *   - the item's icon and name, a LOCAL tag when nothing will be published,
 *     and ×N once lined up again;
 *   - the action (HIDE, EDIT, MOVE, LEAVE, PLACE CHEST, PLACE DOOR, PUT IN
 *     CHEST) and CANCEL, or HOSAKA's ask with its price and NOT NOW;
 *   - the status line (deploy/strip.ts): who can find it, or the one thing
 *     that is wrong, in place of the warning paragraphs;
 *   - the cards (deploy/DeployCards.tsx): a pager, and one card in view, each
 *     card a setting with its own small animation (deploy/cardArt.tsx), its
 *     name, its raw value (press and hold it for the size in real units), a
 *     word or two at its foot and its controls.
 * Which cards each mode shows is the approved design's table, built in
 * DeployBarOpen. The order is most used first: TURN, SCALE, HEIGHT, STEP lead
 * every mode that has them (owner, 2026-12-02), then the mode's other cards in
 * the table's order, and the bag's last.
 * What hides how is unchanged; only how the bar shows it is new.
 *
 * The one real choice is the height, which is the discovery radius (spec
 * §7.3): height 0 is a single gibson, so only someone on that exact point
 * finds it; each step up doubles the aligned cube it hides in and the work it
 * costs to find.
 *
 * A shard also has a size of its own, its `unit`, which the workshop sets as
 * PLACE SCALE MULTIPLIER. SCALE here is the same quantity for this one
 * deployment: it starts at the shard's own unit and changing it places the
 * shard at that size without editing the model on the bench, so the same shard
 * goes out as a trinket in one place and a monument in another. A message has
 * no size, so the card is not offered for one.
 *
 * SNAP TO EARTH is offered only where it means anything: in dataspace, at
 * height 27 and above (lib/pose.ts SNAP_MIN_HEIGHT). A shard is built on
 * cyberspace axes, and cyberspace Y is the planet's polar axis, so a shard
 * built upright is upright only at the poles and lies on its side at the
 * equator. The snap turns it to the ground under it: bottom to Earth, +Z
 * facing SPIN, a compass bearing in whole degrees. ORBIT on the SPIN card
 * hands SPIN to the camera, so orbiting aims the shard and the ghost shows
 * exactly what lands. Both travel inside the encrypted payload, so a finder
 * decrypts the pose along with the shape and sees it as it was placed.
 *
 * COLLISION (OFF / ALL / OPAQUE, DECK-0003 §1.12; it was WALK until the owner
 * renamed it, 2026-12-03) is the shard's constrain setting
 * for this deployment, seeded from the shard (OPAQUE for one that never
 * chose, as it publishes) and written into what is hidden like SCALE; EDIT
 * shows it too. Not for a LIVE LINK, whose setting is its author's
 * (lib/walkConstrain.ts).
 *
 * The BAG cards belong to the bag rather than to this item, because a bag is
 * one event per author and region holding everything hidden there (spec
 * §7.6) (arkinox, 2026-10-01):
 *   - HEIGHT HINT: whether the bag carries its `H` tag (spec §8.6, optional).
 *   - SECTOR HINT: a hint naming the bag's sector, heights of 30 on every
 *     axis, with its X, Y, Z and S sector tags (spec §7.7, §10). A hint must
 *     be at least the bag's height, so it is off above height 30, and comes
 *     back on at 30 or lower (useShards `deployHintHeld`).
 *   - CONTENTS HINT: what is inside, by kind and count, money and NFTs left out.
 *   - MONEY: shown whenever a cashu token or an NFT claim link is inside,
 *     with contents on or off. They are said only with it on: counted beside
 *     the rest with contents on, alone without (lib/hidden.ts
 *     bagContentsTags; owner ruling 2026-11-16: an NFT claim link is hidden
 *     by default as money is, since whoever finds it can claim it).
 *   The three hints are ON for a player who never touched them, MONEY OFF
 *   (arkinox, 2026-11-15: "money off by default"), and all four then stay
 *   what they set them, on every later hide, reload and session, for every
 *   kind of thing, into a new bag or one of yours already out, an edit or a
 *   move (store/deployHintPrefs.ts, kept per device). A room's bag behind a
 *   door carries no hint at all (lib/doors.ts ROOM_BAG_SETTINGS): in a room
 *   those cards are dimmed in their places.
 *   - HINT MESSAGE: a riddle in the bag's plaintext `content` (spec §7.7).
 * When the cursor's region already holds your bag, the riddle starts at that
 * bag's and the BAG card says these settings apply to everything you hid there.
 *
 * The bar is docked in the lower left, where the route overlay docks: over
 * the menu button, a gap short of the controls when the pad is open, and up to
 * 35% of the screen, so the center, where the ghost shows what is being
 * placed, stays clear on every screen (arkinox, 2026-10-12).
 *
 * A shard aimed into a chest (useShards `intoChest`, arkinox 2026-10-10) is
 * the same bar with the chest's cards gone: TURN, SCALE, STEP, COLLISION and the
 * snap are the shard's and stay; the height and the bag belong to the chest
 * that will hold it, and go. PUT IN CHEST signs the shard where it is and
 * hands the chest back to its composer; nothing is hidden or published. The
 * height still runs underneath, fitted automatically, because the shard's
 * point is the center of its cell at that height exactly as a hide's would be.
 *
 * Placing the chest itself, the height fits what was aimed inside (lib/deployFit
 * fitHeightAll): a content is at its own point only inside the chest's region
 * (lib/chests revealedIn), so the smallest region holding the chest and every
 * aimed shard, each with its reach, is where the height starts. Lowered by
 * hand below that, the status line says what will be left at the chest.
 *
 * A ROOM of yours under the cursor is a card of its own, right after
 * whichever of TURN, SCALE, HEIGHT and STEP the mode has, in the room's red: SEALED IN ROOM | NOT SEALED - OUTSIDE (owner rulings 2026-11-30; the words, owner 2026-12-02). OUTSIDE at the room's own
 * height moves one height up (useShards chooseRoomOutside), so nothing left
 * out lands in the public bag beside the door (DECK-0004 §3.7.4). A MOVE or
 * EDIT keeps its own bag (review of #633): from outside it starts OUTSIDE,
 * and one already sealed in the room starts SEALED IN ROOM, where a tap
 * takes it out (owner, 2026-12-02: a move may leave its room).
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Archive, AudioWaveform, Blocks, BrickWall, Cloud, Coins, Compass, Cpu, DoorClosedLocked, Eye, Globe, Grid3x3, Hash, Link, LoaderCircle, MapPin, Maximize2, MessageSquareText, Move, Package, Play, Repeat, RotateCcw, Rotate3d, RulerDimensionLine, Scaling, Scan, Scissors, Shapes, TriangleAlert, Users, Volume2, type LucideIcon } from 'lucide-react'
import { inRoom, roomOf } from '../lib/doors'
import { noCallout, useRepeatable } from '../hooks/useRepeatable'
import { MAX_UNIT, type ShardModel } from 'sno-core/shards'
import { formatCellSize, formatDistance } from 'sno-core/scale'
import { clampWhole, fadeCap, fadeEndCap, fadeEndChosen, fadeEndRange, fadeStartRange, inscribedRadius, placingSpheres, sourceLocal, typedWhole, type AudioItem, type WholeRange } from '../lib/audioItem'
import { CARDS_LOCAL_NOTE, cardsStayLocal, LINK_PROTECTED, SCAN_MAX_HEIGHT, autoRoomFor, bagRowsFor, ownDoors, deployBagMeter, plannedShard, posedForDeploy, type BagMeter, fillingChest, placedDoorHeight, movingId, placingChest, sealingDoor, lookModelOf, lookTagsFor, type LookChoice, aimedOf, atLastSpot, isProtected, pendingCorner, moneyRowShown, ownBagIn, pendingEmpty, pendingName, positionOf, regionOf, useShards, goesByReference, PORTAL_TOO_BIG, sentModel, claimableText, doorsBeside, type MyDeployment } from '../store/useShards'
import { leadsToItself, portalDraftKey, usePlacesPortal, usePortalDraft } from '../store/portalDraft'
import { useNudge } from '../store/nudge'
import { cancelPortalSelect, confirmPortalSelect } from '../store/usePortals'
import { usePortalCards } from './deploy/portalCards'
import { aimedPoint } from '../lib/chests'
import { snapOffered } from '../lib/pose'
import { MAX_RIDDLE_LENGTH } from '../lib/hidden'
import { BAG_SAFE_BYTES } from '../lib/bagSize'
import { lookTagsSize, sealedLookLimit } from '../lib/sealedLooks'
import { findCashuToken } from '../lib/cashu'
import { tuneLine } from './melody/tuneLine'
import { AXIS_BITS, SECTOR_HEIGHT, SECTOR_HINT, isSectorHint, searchExponent } from '../lib/hint'
import { MAX_SCALE_EXP, deployPoint, type Position } from '../lib/space'
import { buildAt, buildPlane, buildStepOf, moveStepOf } from '../lib/buildCursor'
import { stepBuild } from '../store/buildStep'
import { useHotbarReturn } from '../store/hotbarPlace'
// Placing past the tour opens VIEW, not BUILD: its subscriptions live there (loaded with the bar, always mounted).
import '../store/placeSession'
import { useBuilder } from '../store/useBuilder'
import { mainPlacing } from '../store/mainPlace'
import { placeToggleOff, placeToggleWay, togglePlacing } from '../store/placeToggle'
import { PlaceNudgeButton, PlaceNudgePad } from './PlaceNudge'
import { usePlaceCrossing } from '../store/placeCrossing'
import { DockBag, usePlacingLayout } from '../terrain/TerrainDock'
import { PersonEllipse } from './ui/PersonEllipse'
import { canStepCursor, stepCursor } from '../store/cursorStep'
import type { MoveName } from '../lib/moves'
import { cursorMoveKeys, type CursorMoveKey } from './cursorMoves'
import { Key } from '../terrain/TerrainKey'
import { useWorkshop } from '../store/useWorkshop'
import { ItemIcon } from './ItemIcon'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from '../store/useCyberspace'
import { useCalibration } from '../lib/calibration'
import { ratioOf, useExperience } from '../lib/experience'
import { cloudKeyQuote, deployCeiling, deployRoute, localKeySeconds, needsAsk, regionKeyLadder, waitLabel } from '../lib/deployPlan'
import { useEscape } from '../hooks/useEscape'
import { donePlacing, useStash, type DoneTo } from './stash'
import { useCover, type GuardFolds } from '../hooks/useCover'
import { useFreshPress } from '../hooks/usePressGuard'
import { fitCause, fitHeight, fitHeightAll, outsideAt, reachGibsons, type FitPoint } from '../lib/deployFit'
import { seedDraftHeight } from '../lib/seeds/plant'
import { seedSnapOffered } from '../lib/seeds/orientation'
import { CHEST_LOOKS, DOOR_LOOKS, LOOK_LABELS } from '../lib/looks'
import { LookPicker } from './LookPicker'
import { autoHeightMax, shallowBag, shallowExplain } from '../lib/shallowBag'
import { CONSTRAINS, CONSTRAIN_TIPS, type Constrain } from '../lib/walkConstrain'
import { GoArrow } from './ui/GoArrow'
import { PayTerms } from './ui/PayTerms'
import { CardControls, CardFoot, CardValue, Choice, DeployCards, type DeployCardSpec } from './deploy/DeployCards'
import { stripFor, type Strip, type StripIcon } from './deploy/strip'
import { useAskArmed } from './deploy/askGuard'

/**
 * Where a placement left OUTSIDE goes from `h` when `h` is a room's own height
 * (`avoid`, rooms holding the point): up past every such height, or down past
 * them when up would pass `ceiling`, as outsideHeight does for one room; `h`
 * when it is no room's height; null when neither way is free.
 */
export function clearOf(h: number, avoid: ReadonlySet<number>, ceiling: number): number | null {
  if (!avoid.has(h)) return h
  let up = h
  while (avoid.has(up)) up++
  if (up <= ceiling) return up
  let down = h
  while (avoid.has(down)) down--
  return down >= 0 ? down : null
}

/**
 * The bar's classes. `pad` is whether the controls pad is on screen: with it,
 * the bar stops a gap short of the controls, as the route overlay does; with
 * it closed, the bar has the bottom left up to the screen's right gutter
 * (styles.css, "Route overlay") (arkinox, 2026-10-12).
 */
export function deployBarClass(pad: boolean, main = false): string {
  return main ? 'deploybar deploybar--main' : pad ? 'deploybar deploybar--pad' : 'deploybar'
}

/**
 * Over the cards while placing anything, in GO and in VIEW, on every screen but a short one on its side (owner,
 * 2026-12-09: "lets eliminate the whole menu row altogether while placing. put the GO/VIEW toggle button top
 * right-aligned above the hide panel ... the bag button [can] go left of the VIEW toggle button"; 2026-12-18: "This nudge
 * button needs to be on the top left of the place panel in any place mode/for any place item"): NUDGE at the left
 * (hud/PlaceNudge.tsx), BAG, then VIEW at the right, lit in VIEW, which takes what is lined up across
 * (store/placeToggle.ts). The bottom row stands down meanwhile (styles.css "One placing layout").
 */
function PlacingTop({ inView }: { inView: boolean }): JSX.Element {
  // Read on every render of the bar, which re-renders with what is lined up and how it is going.
  const way = placeToggleWay()
  const off = placeToggleOff()
  return (
    <>
    <PlaceNudgePad inView={inView} />
    <div className="deploybar__over" role="toolbar" aria-label="Nudge, bag and view">
      <PlaceNudgeButton />
      <DockBag />
      <button
        type="button"
        className={`terraindock__btn terraindock__btn--view chamfered${inView ? ' is-on' : ' terraindock__btn--go'}`}
        disabled={way === null}
        title={way === 'view' ? 'View: the same piece, where you aimed' : way === 'go' ? 'Back to GO: the same piece, where it stands' : off ?? 'View'}
        aria-label={inView ? 'Back to GO' : 'View'}
        aria-pressed={inView}
        {...noCallout}
        // On click, never pointerdown: the other side's cards come up under the finger, and the tap's click would land on
        // what is there (review: VIEW's CANCEL, which ended the placement).
        onClick={(e) => { e.stopPropagation(); e.currentTarget.blur(); void togglePlacing() }}
      >
        {/* In GO it reads GO, as MAIN's mode button does (terrain/TerrainDock.tsx DockView, #1240); in VIEW, VIEW lit. */}
        {inView ? <Eye size={16} strokeWidth={2} aria-hidden /> : <PersonEllipse size={16} strokeWidth={2} aria-hidden />}
        <span className="terraindock__word">{inView ? 'VIEW' : 'GO'}</span>
      </button>
    </div>
    </>
  )
}

/**
 * E presses the main button while a placement lined up from the hotbar in VIEW is up (PLACE HERE's E), as it does over
 * MAIN (terrain/TerrainLayer.tsx placeHeldFromMain). Ahead of VIEW's own E (zoom, hooks/useKeyboard.ts), never while
 * typing or with a modifier, and never with NUDGE open: then E only zooms (owner, 2026-12-15).
 */
export function usePlaceKey(on: boolean, main: { current: HTMLButtonElement | null }): void {
  useEffect(() => {
    if (!on || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    const down = (ev: KeyboardEvent): void => {
      if (ev.code !== 'KeyE' || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return
      const t = ev.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (useNudge.getState().open) return
      ev.preventDefault(); ev.stopImmediatePropagation()
      if (!ev.repeat) pressMain(main.current)
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [on, main])
}

/** The gap between MAIN's hotbar and the cards docked over it, CSS pixels. */
export const MAIN_DOCK_GAP = 8

/**
 * Up over MAIN (store/mainPlace.ts), the cards dock just over the hotbar, where MAIN's controls stood (they step
 * aside while the cards are up: styles.css .deploybar--main), so no slot is covered: the bar's `bottom`, measured
 * from the hotbar itself, which sits differently on every screen and with the menu open (also as --main-dock, for the
 * height a short screen gives them). Null away from MAIN.
 */
function useMainDock(on: boolean, layout = false): number | null {
  const [bottom, setBottom] = useState<number | null>(null)
  useEffect(() => {
    if (!on || typeof window === 'undefined') { setBottom(null); return }
    const measure = (): void => {
      const bar = document.querySelector('.terrainview .terrain-hotbar')
      const r = bar?.getBoundingClientRect()
      setBottom(r && r.height > 0 ? Math.max(0, Math.round(window.innerHeight - r.top + MAIN_DOCK_GAP)) : null)
    }
    measure()
    // Again a frame later: a phone turned while the cards are up switches the placing layout after the resize, and the
    // hotbar moves with it (review of the layout PR: the old dock stood over slots 1 and 2).
    const raf = requestAnimationFrame(measure)
    window.addEventListener('resize', measure)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', measure) }
  }, [on, layout])
  return bottom
}


/**
 * Past SCAN_MAX_HEIGHT, the status line's tooltip (arkinox, 2026-10-19): at
 * that height or less any view that stops in the region finds the bag
 * (lib/shallowBag.ts, whose explanation is the shallow line's tooltip); past
 * it, discovery never surfaces it. The line itself says FOUND BY whoever
 * knows this spot.
 */
export const PAST_HEIGHT_LINE = `Past height ${SCAN_MAX_HEIGHT}, discovery will not surface this automatically, not even on your other devices. Only someone who already knows this spot and height can compute the region and open it.`

/** The six arrows' moves, in the MOVE card's order (hud/cursorMoves.tsx). */
const MOVE_NAMES: readonly MoveName[] = ['away', 'up', 'toward', 'left', 'down', 'right']

/** The lucide icon for each status line (deploy/strip.ts). */
const STRIP_ICONS: Record<StripIcon, LucideIcon> = { alert: TriangleAlert, door: DoorClosedLocked, users: Users, eye: Eye, device: Cpu, chest: Archive, comments: MessageSquareText, cut: Scissors, pin: MapPin }

/**
 * The status line: one line, always there, a button whose words are read out
 * as they change. With `go`, a tap flips to the card that fixes it; without,
 * a tap shows the whole sentence for a moment (a phone has no tooltips).
 */
export function StatusLine({ strip, onGo }: { strip: Strip; onGo?: (card: string) => void }): JSX.Element {
  const Icon = STRIP_ICONS[strip.icon]
  const [told, setTold] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])
  const tap = (): void => {
    if (strip.go && onGo) { onGo(strip.go); return }
    if (!strip.title) return
    setTold(true)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setTold(false), 4000)
  }
  return (
    <div className="dstrip__wrap">
      {/* The button is a finger's 40px tall; the line it shows is 22px. */}
      <button type="button" className="dstrip__hit" aria-label={`${strip.label} ${strip.text}`.trim()} onClick={tap} {...noCallout}>
        <span className={`dstrip dstrip--${strip.tone} chamfered`} title={strip.title}>
          <Icon size={13} strokeWidth={2.25} aria-hidden />
          <span className="dstrip__words" aria-live="polite">
            <b className="dstrip__label">{strip.label}</b>
            {strip.text && <span className="dstrip__text"> {strip.text}</span>}
          </span>
          {strip.go && onGo && <GoArrow />}
        </span>
      </button>
      {told && strip.title && <span className="dstrip__told chamfered" role="note">{strip.title}</span>}
    </div>
  )
}

/**
 * The second button's word: DONE once a copy is lined up after a placement
 * (useShards `placedLast`, the state the ×N count shows), CANCEL before, and
 * CANCEL while a seed's copy mines, since that press stops the mining.
 */
export function cancelLabel(placed: boolean, mining: boolean): 'DONE' | 'CANCEL' {
  return placed && !mining ? 'DONE' : 'CANCEL'
}

/** DONE's tooltip: where it goes back to. */
export function doneTitle(back: DoneTo | null): string {
  const to = back === null ? 'Stop placing copies' : back.to === 'bag' ? (back.view.tab === 'make' ? 'Back to MAKE' : 'Back to your bag') : 'Back to the workshop'
  return `${to}. Esc does the same`
}

/** HOSAKA's ask: NOT NOW where HIDE was, then the yes with its price and wait, armed only after ASK_ARM_MS. */
export function AskRow({ ask }: { ask: { sats: number | null; seconds: number | null } }): JSX.Element {
  const armed = useAskArmed(true)
  return (
    <div className="deploybar__actions deploybar__ask">
      <button className="deploybar__deploy deploybar__decline chamfered" onClick={() => useShards.getState().declineDeploy()} {...noCallout}>NOT NOW</button>
      <button
        className="deploybar__cancel deploybar__yes chamfered"
        onClick={() => { if (armed()) useShards.getState().confirmDeploy() }}
        {...noCallout}
      >
        <span>{ask.sats !== null ? `${ask.sats} SATS` : 'VIA HOSAKA'}</span>
        {ask.seconds !== null && <small>{waitLabel(ask.seconds).toUpperCase()}</small>}
      </button>
    </div>
  )
}

/**
 * The automatic height's fit (lib/deployFit.ts): a shard's own reach, a seed's
 * measured bloom (`seedFit`), or a chest's look (`wearsLook`, measured by
 * its `fitShape` when it has one) with every aimed content. Tried only up to
 * `autoMax` (lib/shallowBag.ts autoHeightMax): null when nothing up to it
 * holds the thing, and the height then stays at `autoMax`. Null too when
 * nothing is fitted (a message, a key).
 */
export function autoFitHeight(o: { shard: Pick<ShardModel, 'vertices' | 'parts'> | null; wearsLook: boolean; fitShape: Pick<ShardModel, 'vertices' | 'parts'> | null; unit: number; cursor: Position; step: number; aimed: FitPoint[]; seedFit: number | null; autoMax: number; corner?: boolean }): number | null {
  // A "corner" shard or look is fitted where it is hidden, at the block's low corner (store/useShards.ts pendingCorner; review of #988, M3).
  if (o.shard) return fitHeight(o.shard, o.unit, o.cursor, o.step, 0, o.autoMax, o.corner)
  if (o.seedFit !== null) return o.seedFit
  if (o.wearsLook || o.aimed.length > 0) return fitHeightAll(o.fitShape ? reachGibsons(o.fitShape, o.unit) : 0n, o.aimed, o.cursor, o.step, 0, o.autoMax, o.corner)
  return null
}


/**
 * Why the automatic height did not hold the whole thing, the status line's
 * CUT OFF tooltip: nothing up to `autoMax` (lib/shallowBag.ts autoHeightMax,
 * discovery's reach) holds it, so the height stays at `autoMax`. Higher holds
 * more, up to `ceiling`, but only by +, past every scan: an automatic height
 * past discovery hid a player's shards from his own laptop (owner, 2026-11-14).
 */
export function fitNoteLine(cause: 'size' | 'edge' | 'contents', autoMax: number, ceiling: number): string {
  const higher = ceiling > autoMax ? ' Press + to hide it higher; there no scan finds it, not even on your other devices.' : ''
  if (cause === 'edge') return `Sits across a region edge, so part of it will be cut off; move it to fit.${higher}`
  if (cause === 'contents') return `No region up to 2^${autoMax} holds the chest and everything aimed inside it; what falls outside is left at the chest when it opens.${higher}`
  return `At this scale the model is larger than any region up to 2^${autoMax}; part of it will be cut off. Hide it at a smaller scale, or move the cursor.${higher}`
}

/**
 * A copy lined up on the spot the last one landed on, nothing changed, where
 * a press is refused (useShards `atLastSpot`): the bar's button and the pad's
 * PLACE both say so. Subscribed to both stores, since the cursor and the
 * settings each change it.
 */
export function useAtLastSpot(): boolean {
  const a = useShards((s) => atLastSpot(s, useCyberspace.getState()))
  const b = useCyberspace((c) => atLastSpot(useShards.getState(), c))
  return a && b
}

/**
 * What a look's height fits: the model it wears. A FEED look is a wrapper with
 * nothing of its own to reach with, so the object it places is measured instead.
 */
export function lookFitShape(look: LookChoice | null, model: ShardModel | null): ShardModel | null {
  return look?.from === 'feed' ? look.object.shard : model
}

/**
 * How large a custom look is against the size limit, for the MODEL row: its
 * bytes, the limit it is held to, and how it goes out (INLINE in its tag, or BY
 * REFERENCE: sealed as its own event, DECK-0004 §3.6). Null for a built-in, a
 * FEED placement and a look MOVE keeps as it is, which carry nothing of their own to
 * measure.
 */
export function lookSizeLine(look: LookChoice, tags: readonly string[][]): string | null {
  if (look.from !== 'mine' && look.from !== 'model') return null
  const { bytes, sealed } = lookTagsSize(tags)
  return `${bytes.toLocaleString('en-US')} of ${sealedLookLimit().toLocaleString('en-US')} bytes · ${sealed ? 'BY REFERENCE' : 'INLINE'}`
}


/**
 * The MODEL card's body (chest and door design, D2, D3): the built-in looks,
 * then OTHER, any model from MINE or FEED (LookPicker). The value is the
 * chosen look; its foot is OTHER's size against the size limit
 * (lookSizeLine), or, in red, why a look cannot go.
 */
export function LookRow({ choices, look, refusal, size = null }: { choices: readonly (keyof typeof LOOK_LABELS)[]; look: LookChoice; refusal: string | null; size?: string | null }): JSX.Element {
  const [picking, setPicking] = useState(false)
  const pick = (l: LookChoice): void => { useShards.getState().setDeployLook(l); setPicking(false) }
  const other = look.from === 'mine' ? lookModelOf(look)?.name ?? 'model' : look.from === 'feed' ? look.object.shard.name : look.from === 'model' ? look.closed.name : look.from === 'kept' ? 'as it is' : null
  const value = look.from === 'builtin' ? LOOK_LABELS[look.name] : other ?? 'OTHER'
  return (
    <>
      <CardValue small>{value}</CardValue>
      <CardFoot tone={refusal ? 'red' : undefined} title={refusal ?? size ?? undefined} testId={size && !refusal ? 'look-size' : undefined}>{refusal ?? (other ? (size ?? 'OTHER') : 'BUILT IN')}</CardFoot>
      <CardControls label="Model">
        {choices.map((name) => (
          <Choice key={name} small={choices.length > 2} on={look.from === 'builtin' && look.name === name} onPick={() => pick({ from: 'builtin', name })}>{LOOK_LABELS[name]}</Choice>
        ))}
        <Choice small={choices.length > 2} on={other !== null} title="Any model from MINE or FEED" onPick={() => setPicking(true)}>OTHER</Choice>
      </CardControls>
      {picking && <LookPicker onPick={pick} onClose={() => setPicking(false)} />}
    </>
  )
}

/**
 * What to do when a shard will not fit its bag even with entries moved out
 * (store/useShards deployBagMeter, lib/bagFit.ts planUnderCap): HIDE &
 * PUBLISH is off and this line says why, in plain words (owner, 2026-11-16).
 * `others`: the bag already holds other things of yours, so another height
 * (another bag) is the way out. `room`: it is going into a door's room, whose
 * height the door sets, so the way out is the room chip's ×.
 */
export function bagTooBigLine(others: boolean, room = false): string {
  if (room) return 'This room is too full for it. Tap SEALED IN ROOM on the ROOM card to leave it outside.'
  return others ? 'This bag is too full for it. Hide it at another height.' : 'Too big for one bag. Hide part of it, and hide the rest at another height.'
}

/** What to do when the shard itself is too big to hide whole (store/useShards deployBagMeter objectRefusal): one line; the deploy's own refusal, with the numbers, is its hover. */
export const OBJECT_TOO_BIG_LINE = 'Too big to hide whole. Move part of it into its own shard and place that.'


/**
 * The BAG card's body for a shard (lib/bagSize.ts): the bag's size with the
 * shard in it, a meter, and the form it goes out in: INLINE, BY REFERENCE
 * when the shard goes out as its own object, and TOO LARGE, with the
 * deploy's own words as the tooltip, when even that does not fit. Then the
 * status line says what to do (BAG FULL).
 */
export function BagMeterRow({ meter, others = false, room = false }: { meter: BagMeter; others?: boolean; room?: boolean }): JSX.Element {
  // The shard itself too big: the bag's own numbers would read as if it fitted, so the card names the shard instead.
  const of = meter.objectRefusal ? 'THE SHARD ITSELF' : `OF ${BAG_SAFE_BYTES.toLocaleString('en-US')}`
  const form = meter.refusal || meter.objectRefusal ? 'TOO LARGE' : meter.fitted ? 'BY REFERENCE: THE BAG IS FULL' : meter.byReference ? 'BY REFERENCE' : 'INLINE'
  const full = meter.objectRefusal ? 1 : Math.min(1, meter.bytes / BAG_SAFE_BYTES)
  const bad = !!(meter.refusal || meter.objectRefusal)
  const why = meter.objectRefusal ? OBJECT_TOO_BIG_LINE : meter.refusal ? bagTooBigLine(others, room) : meter.fitted ? 'Too large to carry inline here, so it goes out as its own sealed object and the bag names it.' : undefined
  return (
    <>
      <CardValue small>{meter.objectRefusal ? 'THE SHARD' : `${meter.bytes.toLocaleString('en-US')} B`}</CardValue>
      <div className={`dcard__meter chamfered${bad ? ' is-full' : ''}`} aria-hidden="true"><span style={{ width: `${Math.max(2, Math.round(full * 100))}%` }} /></div>
      <CardFoot tone={bad ? 'red' : undefined} title={[why, meter.objectRefusal ?? meter.refusal].filter(Boolean).join(' ') || undefined} testId={meter.objectRefusal ? 'object-too-big' : meter.refusal ? 'bag-too-big' : undefined}>
        <span data-testid="bag-meter">{of} · {form}</span>
      </CardFoot>
    </>
  )
}

/**
 * The bar, only while something is being placed. It is mounted all the time
 * (App.tsx), and its body asks the store about the build cursor, your hides
 * and the bag they would land in on every change: in WALK, where the cursor
 * is the walker and moves several times a second, that was every hide you
 * have read again at each gibson (ownBagIn), for a bar that draws nothing
 * (arkinox, 2026-11-21: WALK stutters on his phone). Nothing placed, nothing
 * asked.
 */
export function DeployBar({ pad = false }: { pad?: boolean }): JSX.Element | null {
  const placing = useShards((s) => s.pending !== null)
  return placing ? <DeployBarOpen pad={pad} /> : null
}

/**
 * When the deploy bar's keys (Shift with W A S D, Ctrl+Enter; deploy/DeployCards.tsx
 * deckKey) are not its own: walking, where Shift has WALK's meanings, or with the
 * workshop open, whose bench has its own Shift with W A S D.
 */
export function deckKeysOff(): boolean {
  return useCyberspace.getState().walking || useWorkshop.getState().open
}

/** Ctrl+Enter: the bar's main button (HIDE, EDIT, MOVE, CONFIRM, PLACE CHEST), as a tap on it, and only when a tap would answer. */
export function pressMain(button: HTMLButtonElement | null): boolean {
  if (!button || button.disabled) return false
  button.click()
  return true
}

/** The deploy bar narrows as the pad folds: kept at its widest (hooks/useCover). */
const WIDEST: GuardFolds = { kind: 'widest' }

/**
 * A short screen on its side (styles.css "Placing on a phone on its side"): the cards dock at the left, MAIN's place,
 * in VIEW as over MAIN, one flow (review of #1149: across the screen they left VIEW under 30% of the height, and the
 * ghost sat under them). Not where the menu's columns open over the screen's edges (from 1101px). The same query as
 * the stylesheet's.
 */
export const SIDE_DOCK_QUERY = '(max-height: 522px) and (orientation: landscape) and (max-width: 1100px)'

/** Whether SIDE_DOCK_QUERY matches now, kept up to date. */
function useSideDock(): boolean {
  return useSyncExternalStore(
    (on) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
      const m = window.matchMedia(SIDE_DOCK_QUERY)
      m.addEventListener('change', on)
      return () => m.removeEventListener('change', on)
    },
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(SIDE_DOCK_QUERY).matches,
    () => false,
  )
}

function DeployBarOpen({ pad }: { pad: boolean }): JSX.Element | null {
  // Covers the scene from below: BUILD frames the cursor above it (hooks/useCover); docked at the left on a short
  // screen on its side, from the left, so the framing puts the ghost in the scene beside it.
  // The target markers do not dodge it: it narrows as the pad folds, and they would jump.
  // A target marker behind you stands clear of it at its widest, so the pad folding never moves it (hooks/useCover GuardFolds).
  const sideDock = useSideDock()
  const coverRef = useCover(sideDock ? 'left' : 'bottom', true, { markers: false, guard: true, folds: WIDEST })
  // The main button, for Ctrl+Enter (pressMain); none while HOSAKA's ask has its row.
  const mainRef = useRef<HTMLButtonElement | null>(null)
  const pending = useShards((s) => s.pending)
  const shard = useShards((s) => (s.pending?.type === 'shard' ? s.pendingShard() : null))
  // EDIT: a shard you hid, being moved. Its old region (a string, so the bar
  // re-renders only when it changes) says whether the move leaves its bag,
  // and whether it was published says where the move goes.
  const moving = useShards((s) => movingId(s.pending) !== null)
  // SEAL A CHEST (R18): placed first, here, then filled in its modal, which this bar steps aside for.
  const placing = useShards((s) => placingChest(s.pending))
  const filling = useShards((s) => fillingChest(s.pending))
  const movedRegion = useShards((s) => {
    const id = movingId(s.pending)
    const d = id ? s.mine.find((m) => m.eventId === id) : undefined
    return d ? regionOf(positionOf(d), d.plane, d.height) : null
  })
  const movedPublished = useShards((s) => {
    const id = movingId(s.pending)
    return !!id && !!s.mine.find((m) => m.eventId === id)?.published
  })
  // A shard being aimed into a chest: signed where it is, not hidden.
  const intoChest = useShards((s) => s.pending?.type === 'shard' && !!s.pending.intoChest)
  const chestName = useShards((s) => (s.pending?.type === 'shard' ? s.pending.intoChest?.draft.name ?? null : null))
  const height = useShards((s) => s.deployHeight)
  const unit = useShards((s) => s.deployUnit)
  const status = useShards((s) => s.deployStatus)
  const mining = useShards((s) => s.deployMining)
  const ask = useShards((s) => s.deployAsk)
  const live = useCyberspace((s) => s.live)
  const cloudMode = useCyberspace((s) => s.cloudPrefs.mode)
  const autoMaxSats = useCyberspace((s) => s.cloudPrefs.autoMaxSats)
  const cloudCap = useCyberspace((s) => s.cloud.limits?.max_hop_height ?? null)
  // A hide's key is a region key: priced from the provider's region key ladder when it has one.
  const ladder = useCyberspace((s) => regionKeyLadder(s.cloud.provider))
  // SELECT under way (store/portalDraft.ts): the cursor is out picking the
  // portal's endpoint, but the portal goes where HIDE held it. Everything the
  // bar reads from the place (its region and bag, a room, the plane) stays
  // there, so crossing a region with a bag of yours never seeds that bag's
  // riddle and switches into the portal's (review of #1013, round 3).
  const held = usePortalDraft((s) => s.selecting)
  // The plane the build cursor is in: the build view's (lib/buildCursor.ts).
  const aimedPlane = useCyberspace(buildPlane)
  const plane = held?.plane ?? aimedPlane
  const up = useShards((s) => s.deployUp)
  const spin = useShards((s) => s.deploySpin)
  const turn = useShards((s) => s.deployTurn)
  const constrain = useShards((s) => s.deployConstrain)
  const follow = useShards((s) => s.deployFollow)
  // From the Shard Feed: a copy by default, LIVE LINK by reference (ruling B1).
  const fromFeed = useShards((s) => s.pending?.type === 'shard' && !!s.pending.object)
  const link = useShards((s) => s.deployLink)
  // Protected by its author (NIP-70): only they may republish it, so no LIVE LINK.
  const guarded = useShards((s) => s.pending?.type === 'shard' && !!s.pending.object && isProtected(s.pending.object))
  const cantorMs = useCalibration((s) => s.cantorMsByHeight)
  // This machine's limit: the calibrated hop ceiling the movement panel shows.
  const hopLimit = useCalibration((s) => s.hopHeight)
  // Scroll-safe: the bar scrolls on a phone, and a scroll that starts on a
  // stepper must stay a scroll (arkinox, 2026-10-01).
  // While it hides, nothing on the cards changes what goes out: a held stepper stops (the cards are disabled too).
  const bindRaw = useRepeatable({ scrollSafe: true })
  const bind = (action: () => void): ReturnType<typeof bindRaw> => bindRaw(() => { if (useShards.getState().deployStatus !== 'working') action() })
  const bag = useShards((s) => s.deployBag)
  const mine = useShards((s) => s.mine)
  // What a chest wears (the model row), and that model, for the fit and the size limit.
  const look = useShards((s) => (s.pending?.type === 'chest' ? s.pending.look ?? null : null))
  const lookModel = useMemo(() => (look ? lookModelOf(look) : null), [look])
  const fitShape = useMemo(() => lookFitShape(look, lookModel), [look, lookModel])
  // Its size against the size limit, and whether it goes sealed as its own event (lib/sealedLooks.ts), or why it cannot go.
  const { lookRefusal, lookSize } = useMemo(() => {
    if (!look) return { lookRefusal: null, lookSize: null }
    try { return { lookRefusal: null, lookSize: lookSizeLine(look, lookTagsFor(look, { unit, turn, constrain })) } } catch (err) { return { lookRefusal: err instanceof Error ? err.message : String(err), lookSize: null } }
  }, [look, unit, turn, constrain])
  // The region the deploy would land in, as a string, so the bar re-renders
  // when the cursor crosses into another region and not on every step.
  const region = useCyberspace((s) => (held ? regionOf(held.at, held.plane, height) : regionOf(deployPoint(buildAt(s), buildStepOf(s), height), buildPlane(s), height)))
  const existing = useMemo(() => ownBagIn(mine, region), [mine, region])
  // Hidden audio (DECK-0007 §4.1): the distance to the region's nearest wall
  // where it would land, half of which is FADE START's AUTO. Both spheres
  // may reach past that wall, up to their caps (fadeCap, fadeEndCap).
  const fadeRoom = useCyberspace((s) => inscribedRadius(sourceLocal(held ? held.at : deployPoint(buildAt(s), buildStepOf(s), height), height), 2 ** height))
  // Hooks stay above the early return below. The controls take this region's
  // bag settings when the cursor's region changes (seedDeployBag decides).
  useEffect(() => {
    if (pending) useShards.getState().seedDeployBag(existing)
  }, [pending, existing])

  const inputs = { localMax: Math.min(MAX_COMPUTE_HEIGHT, hopLimit), cloudMode, cloudCap }
  const ceiling = deployCeiling(inputs)
  // What the automatic height may reach: never past discovery's reach (autoHeightMax). + still goes to `ceiling`.
  const autoMax = autoHeightMax(ceiling)
  const route = deployRoute(height, inputs)
  const localSeconds = localKeySeconds(height, cantorMs)
  const experience = useExperience((s) => ratioOf(s.samples))
  const quote = route === 'cloud' ? cloudKeyQuote(height, ladder, experience) : null
  const willAsk = route === 'cloud' && needsAsk(cloudMode, quote?.sats ?? null, autoMaxSats)
  // Placing is a chip on the Escape stack (arkinox, 2026-10-01). With the
  // HOSAKA ask up, Escape is its NOT NOW and the placing goes on; otherwise
  // it is CANCEL, as Escape was before the stack.
  // The height that holds the whole model (lib/deployFit), applied while the
  // height is still automatic: a new deploy starts there, and it follows the
  // cursor, zoom and scale until + or - is pressed (arkinox, 2026-10-01).
  const heightAuto = useShards((s) => s.deployHeightAuto)
  const liveCursor = useCyberspace(buildAt)
  const cursor = held?.cursor ?? liveCursor
  const scaleExp = useCyberspace((s) => s.scaleExp)
  // The cell the placement snaps to (store/buildStep.ts): the zoom until STEP
  // is lowered, 2^0 once a zoom holds the placement on the cursor itself.
  const step = useCyberspace(buildStepOf)
  // How far a move goes, which the row shows: the STEP, even once a zoom has
  // put the placement on the cursor itself and it snaps no more (buildExact).
  const moveStep = useCyberspace(moveStepOf)
  // Placed from the hotbar: the MOVE card says how far it is from you (store/hotbarPlace.ts).
  const fromHotbar = useHotbarReturn((r) => r.on)
  // The MOVE card, with the six arrows NUDGE's pad has (owner, 2026-12-05: "the 'move' card should have all 6 degrees
  // of movement like the nudge buttons. then we can get rid of the NUDGE button altogether during hide"): wherever the
  // cards are up past the tour, VIEW's placing session (NUDGE stands down then: hud/TouchControls.tsx) and over MAIN
  // alike, one flow; and from the hotbar, as before.
  const quietSession = useBuilder((s) => s.active && s.quiet)
  // The GO/VIEW toggle taking the cards across (store/placeToggle.ts): for those frames neither side holds them, and they
  // stay as they are, MOVE and the one placing layout kept, so nothing on them moves or starts over.
  const crossing = usePlaceCrossing((c) => c.on)
  const reachOn = useCyberspace((s) => fromHotbar || quietSession || crossing || mainPlacing(s))
  // Over MAIN an arrow that would put it into you or into a block is dimmed (store/cursorStep.ts canStepCursor): it
  // moves nothing, and nothing is said. One word, so the bar draws again only when that changes.
  const stuck = useCyberspace((s) => (reachOn && s.placeAim !== null ? MOVE_NAMES.filter((m) => !canStepCursor(m, s)).join(' ') : ''))
  // A door being placed or moved: its own rows.
  const door = useShards((s) => s.pending?.type === 'chest' && !!s.pending.door)
  // The door what is being placed seals to, at exactly its height (4.3): the
  // chip goes away with the height, and nothing locks the height.
  const me = useCyberspace((s) => s.identity.pubkey)
  const leaveOut = useShards((s) => s.deployLeaveOut)
  const chosenRoom = useShards((s) => s.deployDoorHeight)
  // Joining a room of yours on its own (syncRoomSnap): the height is the room's until the X.
  const snap = useShards((s) => s.deployRoomSnap)
  const doorHeight = placedDoorHeight({ deployHeight: height, deployDoorHeight: chosenRoom, deployRoomSnap: snap })
  const sealMove = useShards((s) => s.deploySealMove)
  const sealing = useMemo(
    () => (pending ? sealingDoor({ mine, pending, deployLeaveOut: leaveOut, deployDoorHeight: chosenRoom, deployRoomSnap: snap, deploySealMove: sealMove }, me, held ? held.at : deployPoint(cursor, step, height), plane, height) : null),
    [pending, mine, leaveOut, chosenRoom, snap, sealMove, me, cursor, step, height, plane, held],
  )
  // The bag this shard goes into, as this device knows it, with the shard in
  // the form it would go out in: by reference when it is large, or when the
  // bag would not hold it inline (lib/bagFit.ts), so the meter shows it fits.
  const editRow = useShards((s) => {
    const id = s.pending?.type === 'shard' ? s.pending.edit?.eventId : undefined
    return id ? s.mine.find((m) => m.eventId === id) ?? null : null
  })
  // Built in three parts so a step of the cursor costs nothing: the shard's
  // entry once per pose (its payload and hash are the costly part), the bag's
  // rows once per target bag (a region, or a room), and the measure from those.
  const metered = !!shard && !intoChest && !link && pending?.type === 'shard'
  // The model as the deploy sends it: a feed copy carries only what you signed (useShards sentModel).
  const sent = useMemo(() => sentModel(shard, pending, link, me || null), [shard, pending, link, me])
  const posed = useMemo(
    () => (metered && sent ? posedForDeploy(sent, false, { deployUp: up, deploySpin: spin, deployTurn: turn, deployUnit: unit, deployConstrain: constrain }, plane, height) : null),
    [metered, sent, up, spin, turn, unit, constrain, plane, height],
  )
  const planned = useMemo(() => (posed ? plannedShard(posed, me) : null), [posed, me])
  // A build holding a portal surface, itself or a part (store/portalDraft.ts): the PORTAL and PORTAL NAME cards (deploy/portalCards.tsx).
  // SELECT under way: the cursor picks the portal's endpoint, HIDE is CONFIRM, and the deck shows the PORTAL card alone.
  const selecting = held !== null
  // A portal never leads to itself: CONFIRM is off while the cursor is in the cell the portal is held in.
  const selfLoop = useCyberspace((s) => { const held = usePortalDraft.getState().selecting; return held ? leadsToItself(s, held) : false })
  // Asked again as the objects a build places arrive (a relay's answer, your workshop), so a part that makes it a portal brings the cards.
  const portalHere = usePlacesPortal(sent, pending?.type === 'shard' && !intoChest && !(fromFeed && link))
  // A portal goes inline, its destination sealed (DECK-0003 §3.6): one too big to go inline in any bag is refused before the first press.
  const portalTagged = usePortalDraft((s) => s.source === 'select' || s.to !== null)
  const portalTooBig = portalHere && portalTagged && !!posed && goesByReference(posed, editRow ?? undefined)
  const portalCards = usePortalCards({ on: portalHere, editTags: editRow?.inner?.tags, tooBig: portalTooBig })
  const deployKey = portalDraftKey(pending)
  // PASTE holding text that is not a coordinate, for this deploy, and only while the PORTAL card is there to fix it (not under LIVE LINK).
  const pasteBad = usePortalDraft((s) => s.key === deployKey && s.source === 'paste' && s.pasteBad) && portalHere
  // The PORTAL cards come after TURN, SCALE, HEIGHT, STEP and ROOM when the deck
  // opens with them. When a part that makes the build a portal arrives later,
  // they join at the end of the item cards instead, so no card moves under you
  // (deploy-redesign PROPOSAL §3.3).
  const portalOpen = useRef<{ key: string; first: boolean }>({ key: '', first: false })
  if (portalOpen.current.key !== deployKey) portalOpen.current = { key: deployKey, first: portalHere }
  const portalFirst = portalOpen.current.first
  const sealingId = sealing?.eventId ?? null
  const bagRows = useMemo(
    () => (planned ? bagRowsFor(mine, { region, door: sealing, edit: editRow ?? undefined }) : []),
    // The target bag, by name: `sealing` is the door named by `sealingId`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planned, mine, region, sealingId, editRow],
  )
  const meter: BagMeter | null = useMemo(() => {
    if (!planned) return null
    const s = useCyberspace.getState()
    const place = bagRows[0] ? { at: positionOf(bagRows[0]), plane: bagRows[0].plane } : { at: held ? held.at : deployPoint(buildAt(s), buildStepOf(s), height), plane }
    return deployBagMeter(bagRows, planned, { height, settings: bag, owner: me, room: sealingId !== null, place, edit: editRow ?? undefined })
  }, [planned, bagRows, height, bag, me, sealingId, editRow, plane, held])
  // Too big for its bag even with entries moved out: the deploy would refuse it, so the button is off and the BAG row says what to do.
  const tooBig = !!meter?.refusal || !!meter?.objectRefusal
  // The room of yours under the cursor, whether this placement goes IN ROOM or
  // OUTSIDE it: the ROOM card's (owner rulings 2026-11-30), for a MOVE or EDIT
  // too, a room it was taken out of included, so the card stays to put it back.
  // A MOVE or EDIT of something sealed in a room of yours: that room's door, while its room holds the cursor.
  const movedFrom = useMemo(() => {
    const id = movingId(pending)
    const from = id ? mine.find((m) => m.eventId === id)?.room?.doorId : undefined
    const door = from ? ownDoors(mine, me).find((d) => d.eventId === from) : undefined
    return door && door.plane === plane && inRoom(door.at, door.height, cursor) ? door : null
  }, [pending, mine, me, plane, cursor])
  const roomUnder = useMemo(() => {
    if (!pending) return null
    const under = autoRoomFor({ mine, pending, deployLeaveOut: [], deployDoorHeight: chosenRoom, deployHeight: height, deployRoomSnap: snap, deploySealMove: true }, me, cursor, plane)
    // Its own room, even one you have closed (autoRoomFor skips it, and may name
    // a room around it), so the card stays to put it back.
    return movedFrom && (!under || movedFrom.height < under.height) ? movedFrom : under
  }, [pending, mine, chosenRoom, height, snap, me, cursor, plane, movedFrom])
  // A tap on the status line flips to the card that fixes it (DeployCards `jump`).
  const [jump, setJump] = useState<{ id: string; n: number } | null>(null)
  // A chest with shards aimed inside: where each is, with its reach, in
  // the plane the chest is being placed in. One aimed in the other plane can
  // never be inside the chest's region and is counted among the outside.
  const aimed = useMemo(() => {
    if (pending?.type !== 'chest') return { points: [] as FitPoint[], elsewhere: 0 }
    const points: FitPoint[] = []
    let elsewhere = 0
    for (const { aimed: a } of aimedOf(pending)) {
      const p = aimedPoint(a.signed)
      if (p && p.plane === plane) points.push({ at: p.at, reach: p.reach })
      else elsewhere++
    }
    return { points, elsewhere }
  }, [pending, plane])
  // A seed hides where the automatic discovery finds it (owner ruling
  // 2026-11-10): the smallest height from 3 to 12 whose cube holds this DNA's
  // own bloom at its last day where it lands (SeedCompose measures it for this cursor
  // and step; anywhere else, AGAIN included, it is 12), 12 when none does, and
  // the bloom draws past its cube. + still hides it higher, by hand. It used to fit
  // the 64 units every bloom is held to, a 128-gibson span that straddles some
  // power-of-two boundary near most points, so the height climbed to wherever
  // the nearest one ended (13 at the owner's spot every time).
  const seedFit = pending?.type === 'seed' ? seedDraftHeight(pending.seed.fit, cursor, plane, step, autoMax) : null
  // What the height is fitted to: a shard's own reach, the chest's look and
  // aimed contents, so its region holds the whole model it wears, or a seed's bloom.
  const fitting = !!shard || !!lookModel || aimed.points.length > 0 || seedFit !== null
  const corner = useShards(pendingCorner)
  const fitH = useMemo(
    () => autoFitHeight({ shard, wearsLook: !!lookModel, fitShape, unit, cursor, step, aimed: aimed.points, seedFit, autoMax, corner }),
    [shard, lookModel, fitShape, unit, cursor, step, autoMax, aimed, seedFit, corner],
  )
  // A room of yours under the cursor that this placement is left OUTSIDE of:
  // its own height there is the public bag beside its door (DECK-0004
  // §3.7.4), so nothing here ever lands on it (owner ruling 2026-11-30).
  // Rooms of yours around it are stepped over too: left out of a room inside
  // another, the outer room's height is the bag beside the outer door.
  const leftOutOf = !sealing ? roomUnder : null
  const avoidKey = useMemo(() => {
    if (!leftOutOf) return ''
    const hs = ownDoors(mine, me).filter((d) => d.plane === plane && d.height >= leftOutOf.height && inRoom(d.at, d.height, cursor)).map((d) => d.height)
    return [...new Set([leftOutOf.height, ...hs])].sort((a, b) => a - b).join(',')
  }, [leftOutOf, mine, me, plane, cursor])
  const avoid = useMemo(() => new Set(avoidKey ? avoidKey.split(',').map(Number) : []), [avoidKey])
  useEffect(() => {
    // Once placed, its height is fixed with its place, whatever the cursor does while the modal is filled.
    if (!heightAuto || !fitting || filling) return
    const want = fitH ?? autoMax
    // Never past discovery's reach (autoMax, owner 2026-11-14): a room at 12 sends it to 11, not 13.
    const to = clearOf(want, avoid, autoMax) ?? want
    if (to !== useShards.getState().deployHeight) useShards.getState().setDeployHeight(to)
  }, [heightAuto, fitting, fitH, autoMax, filling, avoid])
  // A MOVE or EDIT left OUTSIDE (from outside the room, or taken out of it): at
  // a room's own height it goes up past it too (down at the limit).
  useEffect(() => {
    if (!moving || !avoid.has(height)) return
    const off = clearOf(height, avoid, ceiling)
    if (off === null) return
    useShards.setState({ deployHeightAuto: false })
    useShards.getState().setDeployHeight(off)
  }, [moving, avoid, height, ceiling])
  const fitModel = shard ?? (aimed.points.length === 0 ? fitShape : null)
  // ADD on a door (4.8): what is placed next starts at the door's height, set by hand from then on.
  const into = useShards((s) => s.deployInto)
  const lined = pending !== null
  useEffect(() => {
    if (!lined || into === null) return
    useShards.setState({ deployHeightAuto: false })
    useShards.getState().setDeployHeight(into)
  }, [lined, into])
  const fit: { auto: boolean; height: number | null; cause: 'size' | 'edge' | 'contents' } = { auto: heightAuto && fitting, height: fitH, cause: fitModel ? fitCause(fitModel, unit, fitH, autoMax) : seedFit !== null ? 'size' : 'contents' }
  // Aimed contents the region at this height does not hold: they are left at the chest when it opens (revealedIn).
  const outside = aimed.points.length + aimed.elsewhere === 0 ? 0 : outsideAt(deployPoint(cursor, step, height), height, aimed.points) + aimed.elsewhere
  // STEP changes only the build cursor: in BUILD mode, its view drivable, not
  // at your head, and not while hiding (store/buildStep.ts stepOpen).
  const building = useBuilder((s) => s.active)
  // Up over MAIN (store/mainPlace.ts): PLACE's E presses the main button, and it says so.
  const overMain = useCyberspace(mainPlacing)
  // One layout for placing anything, in MAIN and in VIEW, on every screen, a desktop with a mouse too (PlacingTop;
  // styles.css "One placing layout"; owner, 2026-12-18: "PLACE should be the same for all things"): over MAIN, VIEW's
  // placing session whatever lined it up (the hotbar, the bag, MAKE, a composer, the workshop, MOVE, EDIT, ADD, an aim
  // into a chest), and the toggle's crossing between them. A short screen on its side keeps the old dock clear of the
  // crosshair (terrain/placingLayout.ts usePlacingLayout), and the teaching list's BUILD mode keeps its own.
  const layoutFits = usePlacingLayout()
  const mainDock = useMainDock(overMain, layoutFits)
  const placingLayout = layoutFits && (overMain || fromHotbar || quietSession || crossing)
  // Lined up from the hotbar in VIEW (PLACE HERE, store/hotbarPlace.ts): the same flow as from MAIN (owner, 2026-12-05:
  // "as uniform and good-ux and intuitive as possible"), so E presses the main button there too and says so; and in any
  // VIEW placing session in the one layout, whatever lined it up (owner, 2026-12-18: "PLACE should be the same for all
  // things").
  const viewPlaceKey = fromHotbar || (quietSession && placingLayout)
  // NUDGE open: E only zooms (owner, 2026-12-15), in GO as in VIEW (terrain/TerrainView.tsx), so HIDE prints no E.
  const nudgeOpen = useNudge((n) => n.open)
  const placeKey = (overMain || viewPlaceKey) && !nudgeOpen
  usePlaceKey(viewPlaceKey && !overMain, mainRef)
  // The cards' NUDGE pad open (hud/PlaceNudge.tsx), which prints VIEW's keys: the MOVE card prints none, so no key is
  // printed twice on one screen.
  const padKeys = nudgeOpen && placingLayout
  const drivable = useCyberspace((s) => s.canDrive() && !s.atHead())
  // A placement lined up again (useShards `placedLast`): how many are placed,
  // and the spot the last one landed on, where an identical copy is refused.
  const placed = useShards((s) => (s.pending !== null && s.placedLast?.pending === s.pending ? s.placedLast : null))
  const here = useAtLastSpot()

  // A click goes only to what was pressed (hooks/usePressGuard.ts): a stepper
  // that moves the bar's layout under the finger never fires AUTO, SEAL IN
  // ROOM or the scene behind with the same tap (owner, 2026-11-29). Fresh:
  // PLACE with a typed slot opens the cards over MAIN on its pointerdown
  // (store/hotbarPlace.ts), so that finger's lift never presses a card's
  // button either (owner, 2026-12-19).
  useFreshPress('.deploybar', pending !== null)

  // Where DONE goes back to (hud/stash.ts `doneTo`), for its tooltip.
  const doneTo = useStash((s) => s.doneTo)

  // Escape is the second button: CANCEL, or on a copy lined up after a
  // placement DONE, back where the deploy came from (owner, 2026-12-02).
  useEscape('chip', pending !== null && !filling, () => {
    const s = useShards.getState()
    // SELECT picking a portal's endpoint: back to aiming the portal.
    if (usePortalDraft.getState().selecting) cancelPortalSelect()
    else if (s.deployAsk) s.declineDeploy()
    // A copy, its next placement waiting on the bag lock included (what CANCEL may still stop): DONE.
    else if (s.pending !== null && s.placedLast?.pending === s.pending) donePlacing()
    else s.cancelDeploy(true)
  })


  if (!pending || filling) return null

  // A message, a key and audio have no size or pose. A shard has them, and a
  // chest has the model it wears placed like a shard (D2): SCALE, TURN and
  // WALK, but not the snap.
  const isMessage = pending.type !== 'shard'
  const sized = pending.type === 'shard' || pending.type === 'chest'
  // A seed turns as a shard does, and is upright on Earth wherever it is planted in
  // dataspace (DECK-0008 §5.7; owner ruling 2026-11-10). Its scale is set in SEED.
  const seedStands = pending.type === 'seed'
  const snapHere = seedStands ? seedSnapOffered(plane) : !isMessage && !link && snapOffered(plane, height)
  const title = intoChest ? 'AIM' : moving ? (pending.type === 'shard' ? 'EDIT' : 'MOVE') : pending.type === 'shard' ? 'PLACE' : door ? 'HIDE DOOR' : pending.type === 'blueprint' ? 'LEAVE BLUEPRINT' : `HIDE ${pending.type.toUpperCase()}`
  // A blueprint card, or a chest with one inside, stays on this device until blueprints go live (useShards cardsStayLocal).
  const cardsLocal = cardsStayLocal(pending)
  const name = pendingName(pending, shard)
  const empty = pendingEmpty(pending, shard)
  const working = status === 'working'
  const stepOpen = building && drivable && !working
  // This machine's time is the button's tooltip; HOSAKA's time and price are
  // HEIGHT's foot. An aim does no key work: its tooltip says what PUT IN CHEST does instead.
  const localEst = intoChest
    ? `Signs it here, at this size and pose, for the chest "${chestName ?? ''}". Nothing is published until the chest is hidden.`
    : route !== 'local' ? undefined : height === 0 ? 'No key work at height 0' : localSeconds === null ? 'Computed on this machine; the benchmark has not run yet' : `Computed on this machine, ${waitLabel(localSeconds)}`
  // Lowered under what was aimed, or raised for it, or for a shard's edge: the status line and HEIGHT's tooltip.
  const outsideTip = outside > 0 ? `${outside} aimed inside ${outside === 1 ? 'is' : 'are'} left at the chest when it opens: outside this region` : null
  const fitTip = outsideTip
    ?? (fit.auto && fit.height !== null && fit.cause === 'contents'
      ? 'Raised to hold what is aimed inside. Lower it and whatever falls outside is left at the chest when it opens'
      : fit.auto && fit.height !== null && fit.cause === 'edge'
        ? 'Raised because it sits across a region edge; move it to hide lower'
        : undefined)
  // In a room both are said: why the height is the room's, and what that height leaves outside or cuts (review of #633).
  const roomTip = snap ? `The room’s height: it joins the room. A tap on SEALED IN ROOM on the ROOM card leaves it out${fitH !== null && fitH > height ? '. Larger than the room: its walls cut it' : ''}` : undefined
  const heightTip = [roomTip, fitTip].filter(Boolean).join('. ') || undefined
  // The action, one short word (owner, 2026-11-29: "make the button just say
  // HIDE"), the same while it works. An EDIT of a shard says EDIT, never MOVE,
  // and a blueprint card is left, not hidden (review of #1010). LOCAL, when
  // nothing will be published, is a tag on the title line, never on the button.
  const verb = placing ? (door ? 'PLACE DOOR' : 'PLACE CHEST') : intoChest ? 'PUT IN CHEST' : moving ? (pending.type === 'shard' ? 'EDIT' : 'MOVE') : pending.type === 'blueprint' ? 'LEAVE' : 'HIDE'
  const stays = !placing && !intoChest && route !== 'cloud' && (moving ? !(live || movedPublished) : !(live && !cardsLocal))

  // ---- The status line (deploy/strip.ts). ----
  const strip = stripFor({
    selecting,
    portalPasteBad: pasteBad,
    portalTooBig: portalTooBig ? PORTAL_TOO_BIG : null,
    lookRefusal,
    objectRefusal: meter?.objectRefusal ?? null,
    bagRefusal: meter?.refusal ? { line: bagTooBigLine(bagRows.length > 0, sealingId !== null), detail: meter.refusal } : null,
    placedHere: here && !working,
    roomName: sealing?.name ?? null,
    guessable: sealing && pending.type === 'message' && claimableText(pending.text) && byMelody(mine, sealing.eventId) ? tuneLine(findCashuToken(pending.text) !== null ? 'sats' : 'nfts') : null,
    outsideStuck: leftOutOf && avoid.has(height) ? (height === leftOutOf.height ? leftOutOf.name : ownDoors(mine, me).find((d) => d.plane === plane && d.height === height && inRoom(d.at, d.height, cursor))?.name ?? leftOutOf.name) : null,
    chestName: intoChest ? chestName ?? '' : null,
    cardsLocal: cardsLocal ? { note: CARDS_LOCAL_NOTE } : null,
    leftRegion: moving && movedRegion !== null && region !== movedRegion,
    cut: !intoChest && fit.auto && fit.height === null ? fitNoteLine(fit.cause, autoMax, ceiling) : null,
    outside: !intoChest ? outsideTip : null,
    shallow: shallowBag(height),
    shallowTitle: shallowExplain(inputs.localMax),
    pastTitle: PAST_HEIGHT_LINE,
  })

  // A dot on the pager tile of the card that fixes what the status line warns of (and on BAG and MODEL for their refusals).
  const warnFor = (id: string): 'red' | 'amber' | null => {
    if (id === 'bag' && (meter?.refusal || meter?.objectRefusal)) return 'red'
    if (id === 'model' && lookRefusal) return 'red'
    if (strip.go === id && (strip.tone === 'red' || strip.tone === 'amber')) return strip.tone
    return null
  }

  // ---- The cards, most used first (TURN, SCALE, HEIGHT, STEP, owner 2026-12-02), the bag's last (the approved design, owner 2026-11-30). ----
  const st = useShards.getState
  const room = sealing ?? roomUnder
  const roomIn = sealing !== null
  // A door moving stays in the bag that holds it (R7): its room is shown, not chosen.
  const roomFixed = door && moving
  const roomCard: DeployCardSpec | null = room && !intoChest ? {
    id: 'room', label: 'ROOM', icon: DoorClosedLocked, art: roomIn ? 'room-in' : 'room-out', room: true, warn: warnFor('room'),
    body: (
      <>
        <CardValue small room>{room.name}</CardValue>
        <CardFoot>{roomIn ? 'SEALED BEHIND THE DOOR' : `BESIDE THE DOOR · AT HEIGHT ${height}`}</CardFoot>
        <CardControls label="In the room or outside it">
          {/* One switch, the width of the card, that reads the state it is in (owner's words, 2026-12-02): the two
              longer names side by side would not fit a phone's card, and a 40px target is kept. A tap flips it. */}
          <Choice
            room
            toggle
            stateWords
            on={roomIn}
            disabled={roomFixed}
            title={roomFixed ? 'A door moving stays in the bag that holds it' : roomIn ? 'Sealed in the room: only whoever opens the door finds it. Tap to leave it outside' : 'Beside the door, in the ordinary bag: anyone viewing here can find it. Tap to seal it in the room'}
            onPick={() => {
              const key = roomOf(room.at, room.plane, room.height)
              if (!roomIn) {
                st().setDeployLeaveOut(null)
                if (!moving) return
                if (movedFrom && roomOf(movedFrom.at, movedFrom.plane, movedFrom.height) === key) {
                  // Back into the room it was taken out of: its own bag again, at the room's height, as it
                  // started (closed or not, and never the room around it).
                  if (st().deployHeight !== room.height) {
                    useShards.setState({ deployHeightAuto: false })
                    st().setDeployHeight(room.height)
                  }
                  return
                }
                // From outside, a MOVE or EDIT is sealed in only when asked.
                st().setDeploySealMove(true)
                return
              }
              // A MOVE or EDIT asked in is let go; one that already lives in this room is
              // left out of it, one height up, as any placement is (owner, 2026-12-02: a move may leave its room).
              if (moving) st().setDeploySealMove(false)
              st().chooseRoomOutside(key, room.height)
            }}
          >{roomIn ? <><DoorClosedLocked size={12} strokeWidth={2.25} aria-hidden /> SEALED IN ROOM</> : <><Users size={12} strokeWidth={2.25} aria-hidden /> NOT SEALED - OUTSIDE</>}</Choice>
        </CardControls>
      </>
    ),
  } : null

  // MOVE, first, while placing (above, reachOn): the six arrows NUDGE's pad has, the same
  // arrows in the same places (FAR, up, NEAR over left, down, right) stepping it the same way (hud/cursorMoves.tsx,
  // store/cursorStep.ts stepCursor), and the zoom: +, the scale (a press goes back to 2^0, as NUDGE's hub does) and −,
  // in NUDGE's order (owner, 2026-12-07: "remove near and far, they are useless", "add zoom -, zoom reset (2^x), and
  // zoom +"; 2026-12-11: "it should be +/scale/-"). NUDGE's pad, its + and − with it, stands down while the cards are up.
  // No distance from your avatar (owner, 2026-12-11: "We don't need the 'away from avatar' text+count, that is useless").
  // The nine keys stand as one 3 by 3 pad where the card's picture stands on the others, so the card is no taller than
  // any other.
  // Their keys are printed with a mouse in VIEW (the arrow keys, Q and E); over MAIN those keys walk, so nothing is
  // printed. FAR and NEAR print none. While the cards are up in VIEW, W and S step FAR and NEAR, A and D left and right,
  // R up, F and C down, as NUDGE's open pad does (owner, 2026-12-18; hooks/useKeyboard.ts placingInView).
  // In NUDGE's places, so the two pads match: FAR, up, NEAR over left, down, right (owner, 2026-12-19, #1263's swap undone).
  const moves = cursorMoveKeys((_letter, arrow) => arrow, { away: '', toward: '' })
  // E zooms in VIEW, except in the one placing layout (or from the hotbar), where it presses HIDE (usePlaceKey, above);
  // and not with the cards' NUDGE pad open, which prints it there.
  const zoomInKey = !overMain && !viewPlaceKey && !padKeys
  const moveHints = !overMain && !padKeys
  // Never over MAIN, which stays at 2^0 (the row is hidden there too).
  const zoomBy = (d: 1 | -1 | 'reset') => (): void => {
    const cs = useCyberspace.getState()
    if (!mainPlacing(cs)) cs.adjustScale(d === 'reset' ? -cs.scaleExp : d)
  }
  const moveKey = (k: CursorMoveKey): JSX.Element => (
    <button key={k.cell} type="button" className={`dcard__btn dmove__key dmove__key--${k.cell} chamfered`} data-cell={k.cell} {...bind(() => stepCursor(k.cell))} disabled={stuck.split(' ').includes(k.cell)} title={overMain ? k.title.replace(/ \(.*\)$/, '') : k.title} aria-label={k.title.replace(/ \(.*\)$/, '')}>
      {k.glyph}
      {moveHints && k.keyHint && <span className="dmove__keyhint" aria-hidden>{k.keyHint}</span>}
    </button>
  )
  const moveCard: DeployCardSpec | null = reachOn ? {
    id: 'reach', label: 'MOVE', icon: Move, art: 'step', className: 'dcard--moves',
    body: (
      <>
        {/* The arrows and the zoom in one group, laid out by the card's size (styles.css "MOVE while placing"). */}
        <CardControls label="Move it">
          <span className="dmove dmove--top">{moves.slice(0, 3).map(moveKey)}</span>
          <span className="dmove dmove--low">{moves.slice(3).map(moveKey)}</span>
          {/* Not over MAIN, which stays at 2^0 (store/useTerrain.ts enter): hidden in its place there. */}
          <span className={`dmove dmove--zoom${overMain ? ' dmove--away' : ''}`} aria-hidden={overMain || undefined}>
            <button type="button" className="dcard__btn dmove__key dmove__zoom dmove__zoom--out chamfered" {...bind(zoomBy(1))} disabled={overMain || scaleExp >= MAX_SCALE_EXP} title={moveHints ? 'Coarser scale (Q)' : 'Coarser scale'} aria-label="Coarser scale">
              +{moveHints && <span className="dmove__keyhint" aria-hidden>Q</span>}
            </button>
            <button type="button" className="dcard__btn dmove__key dmove__zoom dmove__zoom--reset chamfered" {...bind(zoomBy('reset'))} disabled={overMain || scaleExp <= 0} title="Reset scale to 2^0" aria-label={`Scale 2^${scaleExp}. Reset to 2^0`}>
              2<sup>{scaleExp}</sup>
            </button>
            <button type="button" className="dcard__btn dmove__key dmove__zoom dmove__zoom--in chamfered" {...bind(zoomBy(-1))} disabled={overMain || scaleExp <= 0} title={zoomInKey ? 'Finer scale (E)' : 'Finer scale'} aria-label="Finer scale">
              −{zoomInKey && <span className="dmove__keyhint" aria-hidden>E</span>}
            </button>
          </span>
        </CardControls>
      </>
    ),
  } : null

  const stepCard: DeployCardSpec = {
    id: 'step', label: 'STEP', icon: RulerDimensionLine, art: 'step',
    body: (
      <>
        {/* Finer placement than the zoom, the camera left where it is (arkinox, 2026-10-08). Comma and period on a keyboard. */}
        <CardValue tip={formatCellSize(moveStep)}>2<sup>{moveStep}</sup></CardValue>
        <CardFoot>KEYS , AND .</CardFoot>
        <CardControls>
          <button className="dcard__btn dcard__step chamfered" {...bind(() => stepBuild(-1))} disabled={!stepOpen || moveStep <= 0} aria-label="Finer step (comma)" title="Finer step (,)">−</button>
          {/* At the zoom, + zooms out (store/buildStep.ts), as MOVE's + does. */}
          <button className="dcard__btn dcard__step chamfered" {...bind(() => stepBuild(1))} disabled={!stepOpen || (moveStep >= scaleExp && scaleExp >= MAX_SCALE_EXP)} aria-label={moveStep >= scaleExp ? 'Bigger steps (period)' : 'Coarser step (period)'} title={moveStep >= scaleExp ? 'Bigger steps: zooms out (.)' : 'Coarser step (.)'}>+</button>
        </CardControls>
      </>
    ),
  }

  // Both steppers read the store inside the press rather than the value this
  // render closed over: `bind` repeats the very same callback while the button
  // is held, so a captured `height` would set the same number again and again.
  const heightFoot = route !== 'local'
    ? (quote ? `HOSAKA · ${quote.sats} SATS · ${quote.seconds !== null ? waitLabel(quote.seconds).toUpperCase() : 'TIME UNKNOWN'}${willAsk ? ' · ASKS FIRST' : cloudMode === 'auto' ? ' · AUTO' : ''}` : 'HOSAKA · PRICE NOT KNOWN YET')
    : snap ? 'THE ROOM’S HEIGHT' : door && moving ? 'A DOOR KEEPS ITS HEIGHT' : fit.auto && fit.height !== null && fit.cause === 'contents' && height > 0 ? 'RAISED TO HOLD WHAT IS INSIDE' : height === 0 ? 'THIS EXACT GIBSON' : localSeconds !== null ? `THIS DEVICE · ${waitLabel(localSeconds).toUpperCase()}` : 'THIS DEVICE'
  const heightTitle = route !== 'local'
    ? (quote ? `Computed by HOSAKA, ${quote.seconds !== null ? waitLabel(quote.seconds) : 'time unknown'} · ${quote.sats} sats from your balance${willAsk ? ', asked first' : cloudMode === 'auto' ? ', without asking (AUTO)' : ''}.` : `Computed by HOSAKA; its price for 2^${height} is not known yet.`)
    : localEst
  // In a room the room's height holds; a door moving keeps its own (R7): either way, shown with its key's price, not stepped.
  const heightFixed = !!snap || (door && moving)
  const lowest = door ? 1 : 0
  const skip = (h: number, by: number): number => { while (avoid.has(h)) h += by; return h }
  const stepHeight = (by: number): void => {
    const s = st()
    const next = skip(s.deployHeight + by, by)
    if (next < lowest || next > ceiling) return
    useShards.setState({ deployHeightAuto: false })
    s.setDeployHeight(next)
  }
  const heightCard: DeployCardSpec | null = !intoChest ? {
    id: 'height', label: 'HEIGHT', icon: Scan, art: 'height', dim: !!snap, warn: warnFor('height'),
    body: (
      <>
        <CardValue tip={height === 0 ? 'this exact gibson' : `found within ${formatCellSize(height)}`}>{height}</CardValue>
        <CardFoot title={[heightTip, heightTitle].filter(Boolean).join('. ') || undefined}>{heightFoot}</CardFoot>
        <CardControls>
          {/* In a room, the room's height holds: OUTSIDE on the ROOM card gives the steppers back. */}
          {/* OUTSIDE a room, its own height is stepped over (DECK-0004 §3.7.4). */}
          <button className="dcard__btn dcard__step chamfered" {...bind(() => stepHeight(-1))} disabled={heightFixed || skip(height - 1, -1) < lowest} aria-label="Lower height">−</button>
          <button className="dcard__btn dcard__step chamfered" {...bind(() => stepHeight(1))} disabled={heightFixed || skip(height + 1, 1) > ceiling} aria-label="Higher height">+</button>
          {/* Back to the height that holds the whole model, and following it again: only by this tap. */}
          <Choice small on={heightAuto && fitting} disabled={!fitting || heightFixed} title={fitting ? 'The smallest height that holds it, following the cursor and the scale' : 'Nothing to fit: the height is yours'} onPick={() => useShards.setState({ deployHeightAuto: true })}>AUTO</Choice>
        </CardControls>
      </>
    ),
  } : null

  // A door's own room (R6, §3.7.1): at most the height it is hidden at.
  // Lower, inside a room of yours at that room's height, it is a door behind
  // that door. + on a room as high as the door's height lifts the height with it.
  const roomSizeCard: DeployCardSpec | null = door && !moving ? {
    id: 'roomsize', label: 'ROOM SIZE', icon: Maximize2, art: 'roomsize', room: true,
    body: (
      <>
        <CardValue room tip={`a ${formatCellSize(doorHeight)} cube`}>{doorHeight}</CardValue>
        <CardFoot>{doorHeight === height ? 'HEIGHT FOLLOWS IT' : `HIDDEN AT ${height}`}</CardFoot>
        <CardControls>
          <button className="dcard__btn dcard__step chamfered" {...bind(() => { const s = st(); s.setDeployDoorHeight(Math.max(1, placedDoorHeight(s) - 1)) })} disabled={doorHeight <= 1} aria-label="Lower room height">−</button>
          {/* Inside a room of yours its own stays lower than that room's (§3.7.6), so + stops one short of it. */}
          <button className="dcard__btn dcard__step chamfered" {...bind(() => {
            const s = st()
            const next = placedDoorHeight(s) + 1
            if (s.deployRoomSnap) { s.setDeployDoorHeight(Math.min(next, s.deployHeight - 1)); return }
            if (next > s.deployHeight) { useShards.setState({ deployHeightAuto: false }); s.setDeployHeight(next); s.setDeployDoorHeight(null); return }
            s.setDeployDoorHeight(next >= s.deployHeight ? null : next)
          })} disabled={snap ? doorHeight >= height - 1 : doorHeight >= ceiling} aria-label="Higher room height">+</button>
        </CardControls>
      </>
    ),
  } : null

  const lookCard: DeployCardSpec | null = pending.type === 'chest' && look ? {
    id: 'model', label: 'MODEL', icon: Shapes, art: 'model', warn: warnFor('model'),
    body: <LookRow choices={door ? DOOR_LOOKS : CHEST_LOOKS} look={look} refusal={lookRefusal} size={lookSize} />,
  } : null

  // Someone else's object from the Shard Feed: a copy that keeps exactly as
  // placed and credits its author, or LIVE LINK, a reference to their object
  // that follows their edits (spec §7.6). Linked, the size and turns are theirs.
  const linkCard: DeployCardSpec | null = fromFeed ? {
    id: 'link', label: 'LIVE LINK', icon: Link, art: 'livelink',
    body: (
      <>
        <CardValue small>{link ? 'LIVE LINK' : 'COPY'}</CardValue>
        <CardFoot>{link ? 'FOLLOWS THE AUTHOR’S EDITS' : 'CREDITED TO ITS AUTHOR'}</CardFoot>
        <CardControls label="Copy or live link">
          <Choice on={!link} onPick={() => st().setDeployLink(false)}>COPY</Choice>
          <Choice on={link} disabled={guarded} title={guarded ? LINK_PROTECTED : undefined} onPick={() => st().setDeployLink(true)}>LIVE LINK</Choice>
        </CardControls>
      </>
    ),
  } : null

  const theirs = link || look?.from === 'feed'
  const scaleCard: DeployCardSpec | null = sized ? {
    id: 'scale', label: 'SCALE', icon: Scaling, art: 'scale', dim: link,
    body: (
      <>
        {/* How big the thing itself is, for this deployment only; the workshop's model keeps its own unit. */}
        <CardValue tip={`one unit = ${formatCellSize(unit)}`}>2<sup>{unit}</sup></CardValue>
        <CardFoot>{link ? 'THE AUTHOR’S' : 'THIS PLACEMENT ONLY'}</CardFoot>
        <CardControls>
          <button className="dcard__btn dcard__step chamfered" {...bind(() => st().setDeployUnit(st().deployUnit - 1))} disabled={link || unit <= 0} aria-label="Smaller scale">−</button>
          <button className="dcard__btn dcard__step chamfered" {...bind(() => st().setDeployUnit(st().deployUnit + 1))} disabled={link || unit >= MAX_UNIT} aria-label="Larger scale">+</button>
        </CardControls>
      </>
    ),
  } : null

  // Quarter turns about the object's own origin, for this deployment only:
  // exact on the lattice, and every reader draws them (lib/turn.ts).
  const turned = (['X', 'Y', 'Z'] as const).filter((_, axis) => turn[axis] !== 0).map((n) => `${n} ${turn[['X', 'Y', 'Z'].indexOf(n)] * 90}°`)
  const turnCard: DeployCardSpec | null = sized || seedStands ? {
    id: 'turn', label: 'TURN', icon: Rotate3d, art: 'turn', dim: link,
    body: (
      <>
        <CardValue small>{link ? 'THE AUTHOR’S' : turned.length ? turned.join(' ') : 'AS BUILT'}</CardValue>
        <CardFoot>A QUARTER AT A TIME</CardFoot>
        <CardControls>
          {(['X', 'Y', 'Z'] as const).map((n, axis) => (
            <button key={n} className={`dcard__btn dcard__choice dcard__turn chamfered is-small${turn[axis] ? ' is-on' : ''}`} disabled={link} onClick={() => st().turnDeploy(axis as 0 | 1 | 2)} aria-label={`Turn a quarter about ${n}, now ${turn[axis] * 90} degrees`} {...noCallout}>
              {n} {turn[axis] * 90}°
            </button>
          ))}
          <button className="dcard__btn dcard__choice chamfered is-small" disabled={link || turn.every((t) => t === 0)} onClick={() => st().resetDeployTurn()} aria-label="Turn back to how it was built" {...noCallout}><RotateCcw size={11} strokeWidth={2.25} aria-hidden /></button>
        </CardControls>
      </>
    ),
  } : null

  // Whether a walker can cross it in WALK (DECK-0003 §1.12), for this
  // deployment, as SCALE is. Linked, or a FEED look, it is the author's.
  const walkFoot: Record<Constrain, string> = { off: 'PASSES THROUGH', all: 'STOPS AT EVERY FACE', opaque: 'STOPS AT SOLID FACES' }
  const walkCard: DeployCardSpec | null = sized ? {
    // COLLISION, with a wall: whether WALK stops at it (owner, 2026-12-03: "rename the WALK button to COLLISION").
    id: 'walk', label: 'COLLISION', icon: BrickWall, art: `walk-${constrain}` as const, dim: theirs,
    body: (
      <>
        <CardValue small>{theirs ? 'THE AUTHOR’S' : constrain.toUpperCase()}</CardValue>
        <CardFoot title={CONSTRAIN_TIPS[constrain]}>{walkFoot[constrain]}</CardFoot>
        <CardControls label="Constrain movement in WALK mode">
          {CONSTRAINS.map((c) => <Choice key={c} on={constrain === c} disabled={theirs} title={CONSTRAIN_TIPS[c]} onPick={() => st().setDeployConstrain(c)}>{c.toUpperCase()}</Choice>)}
        </CardControls>
      </>
    ),
  } : null

  // Upright on the ground, where there is ground: dataspace, and big enough that an orientation could ever be seen.
  const earthCard: DeployCardSpec | null = snapHere ? {
    id: 'earth', label: 'SNAP TO EARTH', icon: Globe, art: 'earth',
    body: (
      <>
        <CardValue small>{up ? 'ON' : 'OFF'}</CardValue>
        <CardFoot>{up ? 'BOTTOM TO EARTH' : 'ON CYBERSPACE AXES'}</CardFoot>
        <CardControls label="Snap to Earth">
          <Choice on={!up} onPick={() => st().setDeployUp(false)}>OFF</Choice>
          <Choice on={up} onPick={() => st().setDeployUp(true)}>ON</Choice>
        </CardControls>
      </>
    ),
  } : null
  const spinCard: DeployCardSpec | null = snapHere ? {
    id: 'spin', label: 'SPIN', icon: Compass, art: 'spin', dim: !up,
    body: (
      <>
        <CardValue>{spin}°</CardValue>
        <CardFoot>{!up ? 'WITH SNAP TO EARTH' : follow ? 'ORBIT THE VIEW TO AIM' : 'COMPASS BEARING'}</CardFoot>
        <CardControls>
          <button className="dcard__btn dcard__step chamfered" {...bind(() => st().setDeploySpin(st().deploySpin - 1))} disabled={!up || follow} aria-label="Turn counterclockwise">−</button>
          <button className="dcard__btn dcard__step chamfered" {...bind(() => st().setDeploySpin(st().deploySpin + 1))} disabled={!up || follow} aria-label="Turn clockwise">+</button>
          <Choice small toggle on={follow} disabled={!up} title="Orbit the view to aim it" onPick={() => st().setDeployFollow(!st().deployFollow)}>ORBIT</Choice>
        </CardControls>
      </>
    ),
  } : null

  const audioCards = pending.type === 'audio' ? fadeCards({ audio: pending.audio, height, fadeRoom, cursor, step, bind }) : []
  const audioLead = audioCards.filter((c) => c.id === 'fade' || c.id === 'fadeend')
  const audioRest = audioCards.filter((c) => c.id !== 'fade' && c.id !== 'fadeend')
  const bagCardList = intoChest ? [] : bagCards({ height, bag, existing: existing?.count ?? 0, claimable: moneyRowShown(pending, existing), room: sealing !== null, meter, others: bagRows.length > 0 })

  // TURN, SCALE, HEIGHT, STEP lead every mode, in that order, whichever of them it has (owner, 2026-12-02: "rotation
  // needs to be first. i use it the most. rotation, scale, height, step"); the rest keep their order after them.
  // Audio alone opens on how far it carries, FADE START (TRIGGER ZONE for a one-shot) then FADE END, before the four (owner, 2026-12-02).
  const ordered: Array<DeployCardSpec | null> = intoChest
    ? [turnCard, scaleCard, stepCard, walkCard, earthCard, spinCard]
    : door && !moving
      ? [turnCard, scaleCard, heightCard, stepCard, roomCard, roomSizeCard, lookCard, walkCard]
      : door && moving
        ? [turnCard, scaleCard, heightCard, stepCard, roomCard, lookCard, walkCard]
        : pending.type === 'chest'
          ? [turnCard, scaleCard, heightCard, stepCard, roomCard, lookCard, walkCard]
          : pending.type === 'shard'
            // A portal build's PORTAL and PORTAL NAME cards after the four and ROOM (PR #1013); arriving later, at the end of the item cards (portalFirst).
            ? [turnCard, scaleCard, heightCard, stepCard, roomCard, ...(portalFirst ? portalCards : []), linkCard, walkCard, earthCard, spinCard, ...(portalFirst ? [] : portalCards)]
            : pending.type === 'audio'
              ? [...audioLead, heightCard, stepCard, roomCard, ...audioRest]
              : pending.type === 'seed'
                ? [turnCard, heightCard, stepCard, roomCard, earthCard, spinCard]
                : [heightCard, stepCard, roomCard]
  // While SELECT picks the endpoint, the other cards read the cursor, which is not where the portal goes: PORTAL alone,
  // after MOVE, which steps that cursor, and STEP, how far it steps, as placing has them (owner, 2026-12-18: "When you
  // pick where a portal leads it should just have the same controls as placing a shard or a portal in the first place.
  // It should be consistent"). SELECT keeps the STEP it began with and gives it back after (store/portalDraft.ts).
  // MOVE leads in every one of them, AIM into a chest and SELECT included (review of #1149): with NUDGE down while the
  // cards are up, its arrows are the only way to step the cursor on a phone.
  const lead = moveCard ? [moveCard] : []
  const cards = selecting && portalCards.length > 0 ? [...lead, stepCard, portalCards[0]] : [...lead, ...ordered.filter((c): c is DeployCardSpec => c !== null), ...bagCardList]

  return (
    <>
    <div ref={coverRef} className={`${deployBarClass(pad, overMain)}${placingLayout ? ' deploybar--placing' : ''} chamfered`} style={mainDock !== null && !placingLayout ? ({ bottom: mainDock, '--main-dock': `${mainDock}px` } as CSSProperties) : undefined} role="dialog" aria-label={intoChest ? 'Aim shard for chest' : pending.type === 'shard' ? 'Place shard' : door ? 'Hide door' : `Hide ${pending.type}`}>
      {/* The name and the icon on the first line, the buttons on the second
          (owner, 2026-11-29). The action is one short word at one width;
          what the hide is doing, and why it did not happen, is said in the
          toast (store/deployToast.ts). HOSAKA's ask takes the action's row. */}
      <div className="deploybar__head">
        <div className="deploybar__titleline" title={name.trim() ? `${title} ${name}` : undefined}>
          {/* A door wears the door, not the chest it is built on (the sealed-room audit). */}
          {door ? <DoorClosedLocked className="deploybar__eye" size={14} strokeWidth={2.25} aria-hidden /> : <ItemIcon className="deploybar__eye" type={pending.type} coin={pending.type === 'message' && findCashuToken(pending.text) !== null} />}
          <span className="deploybar__title">{name.trim() ? <strong>{name}</strong> : title}</span>
          {stays && <span className="deploybar__local chamfered" title="Nothing is published: LOCAL">LOCAL</span>}
          {placed && <span className="deploybar__again chamfered" aria-label={`${placed.count} placed`} title={`${placed.count} placed. Lined up again with the same settings for the next one`}>×{placed.count}</span>}
        </div>
        {!ask ? (
          <div className="deploybar__actions">
            <button
              ref={mainRef}
              className="deploybar__deploy chamfered"
              aria-keyshortcuts={placeKey ? 'E' : 'Control+Enter'}
              disabled={selecting ? working || selfLoop : empty || working || here || !!lookRefusal || tooBig || portalTooBig || pasteBad}
              aria-busy={working || undefined}
              title={selecting ? (selfLoop ? 'Move the cursor off the portal to pick where it leads' : 'Lead the portal here') : pasteBad ? 'Not a coordinate: paste its 64 hex or a /C/ link' : portalTooBig ? PORTAL_TOO_BIG : lookRefusal ?? (meter?.objectRefusal ? OBJECT_TOO_BIG_LINE : tooBig ? bagTooBigLine(bagRows.length > 0, sealingId !== null) : placing ? 'Place it here, then fill it' : here ? 'The last one is here. Move, or change how it goes out, to place another' : route === 'cloud' ? 'Its key is computed by HOSAKA' : localEst)}
              onClick={() => { if (selecting) confirmPortalSelect(); else if (placing) st().placeChest(); else void st().deploy() }}
              {...noCallout}
            >
              {working && <LoaderCircle className="deploybar__spin" size={12} strokeWidth={2.5} aria-hidden />}
              {selecting ? 'CONFIRM' : placing ? <>{verb}<GoArrow /></> : empty ? `${pending.type.toUpperCase()} IS EMPTY` : here && !working ? 'PLACED HERE' : verb}
              {placeKey && !working && <Key desktop>E</Key>}
            </button>
            {/* Once hiding, it finishes where it was placed: CANCEL would only pretend. Except while a seed's work is mining (DECK-0008 §7).
                After a placement it is DONE (owner, 2026-12-02), at the same width: back where the deploy came from. */}
            <button className="deploybar__cancel chamfered" disabled={working && !mining} title={selecting ? 'Back to aiming the portal' : mining ? 'Stop mining; nothing is hidden' : working ? 'Already hiding; it finishes where you placed it' : placed ? doneTitle(doneTo) : undefined} onClick={() => { if (usePortalDraft.getState().selecting) cancelPortalSelect(); else if (placed && !working) donePlacing(); else st().cancelDeploy(true) }}>{selecting ? 'CANCEL' : cancelLabel(placed !== null, mining)}</button>
          </div>
        ) : (
          // The ask: NOT NOW where HIDE was, so a second tap on HIDE never pays;
          // the yes, with its price and wait, beside it, and deaf for a moment
          // after it appears (review of #1030).
          <AskRow ask={ask} />
        )}
        {ask
          ? <div className="dstrip__wrap"><div className="dstrip dstrip--cyan chamfered" role="status"><Cloud size={13} strokeWidth={2.25} aria-hidden /><b className="dstrip__label">HOSAKA</b><PayTerms className="deploybar__terms" /></div></div>
          : <StatusLine strip={strip} onGo={(id) => setJump({ id, n: (jump?.n ?? 0) + 1 })} />}
      </div>
      <DeployCards cards={cards} locked={working} jump={jump} onHide={() => { pressMain(mainRef.current) }} keysOff={deckKeysOff} />
    </div>
    {/* Outside the bar, which clips what overflows it: over its top right corner (styles.css "One placing layout"). */}
    {placingLayout && <PlacingTop inView={!overMain} />}
    </>
  )
}

/**
 * Hidden audio's lined-up deploy as the steppers act on it, read fresh from
 * the stores at each press, since a held stepper repeats one callback (`bind`):
 * the item, both spheres as the deploy will write them (lib/audioItem
 * placingSpheres), the room to the nearest wall where it lands (half of it is
 * FADE START's AUTO), FADE START's cap (fadeCap), FADE END's (fadeEndCap), and
 * the height.
 */
function audioNow(): { a: AudioItem; inner: number; outer: number; room: number; cap: number; endCap: number; height: number } | null {
  const s = useShards.getState()
  if (s.pending?.type !== 'audio') return null
  const cs = useCyberspace.getState()
  const step = buildStepOf(cs)
  const at = deployPoint(buildAt(cs), step, s.deployHeight)
  const { inner, outer } = placingSpheres(s.pending.audio, at, s.deployHeight, step)
  const source = sourceLocal(at, s.deployHeight)
  return { a: s.pending.audio, inner, outer, room: inscribedRadius(source, 2 ** s.deployHeight), cap: fadeCap(s.deployHeight), endCap: fadeEndCap(s.deployHeight), height: s.deployHeight }
}

/**
 * FADE START to `next` whole gibsons, held inside its range. FADE END as shown
 * stays where it is: an automatic one is one step past FADE START and would
 * follow it, so it is written out at the value on screen first (owner,
 * 2026-11-29: "don't make them change the other's value").
 */
export function setFadeStart(next: (shown: number) => number): void {
  const now = audioNow()
  if (!now) return
  const range = fadeStartRange(now.cap, now.outer)
  if (!range) return
  const v = clampWhole(next(Math.round(now.inner)), range)
  const s = useShards.getState()
  if (!fadeEndChosen(now.a.fadeEnd, now.inner)) s.setDeployFadeEnd(Math.round(now.outer))
  s.setDeployFade(v)
}

/**
 * Whether FADE START's AUTO may be taken: the automatic sphere, half the way
 * to the nearest wall, must stay short of FADE END as shown, or AUTO would
 * push FADE END out to one step past it and a FADE END set by hand would be
 * lost (review of #1010).
 */
export function fadeStartAutoFits(room: number, outer: number): boolean {
  return Math.round(room / 2) + 1 <= Math.round(outer)
}

/**
 * FADE START back to automatic, only where that leaves FADE END where it is
 * (fadeStartAutoFits): an automatic FADE END is written out at the value on
 * screen first, as setFadeStart does, so it does not follow.
 */
export function setFadeStartAuto(): void {
  const now = audioNow()
  if (!now || now.a.fade === undefined || !fadeStartAutoFits(now.room, now.outer)) return
  const s = useShards.getState()
  if (!fadeEndChosen(now.a.fadeEnd, now.inner)) s.setDeployFadeEnd(Math.round(now.outer))
  s.setDeployFade(undefined)
}

/** FADE END to `next` whole gibsons, held inside its range; FADE START is never touched. */
export function setFadeEnd(next: (shown: number) => number): void {
  const now = audioNow()
  if (!now) return
  useShards.getState().setDeployFadeEnd(clampWhole(next(Math.round(now.outer)), fadeEndRange(now.inner, now.endCap)))
}


/**
 * Hidden audio's cards (owner, 2026-11-29: "make it so I can independently
 * adjust the fade start and fade end by units of 1. Make it so the fade end
 * can't be decremented below the fade start and vice versa, but don't make
 * them change the other's value"; 2026-11-30: the play settings as cards).
 *
 * FADE START (TRIGGER ZONE for a one-shot) and FADE END: each tap is one
 * gibson, a hold repeats, and a tap on the number types one in. FADE START
 * stops one short of FADE END, and FADE END one past FADE START. Each stops at
 * its cap, wherever the item lands (owner, 2026-12-03): FADE START at the
 * distance from the region's centre to a corner (fadeCap), so the whole region
 * can hear it at full volume, and FADE END a tenth past that (fadeEndCap). The
 * reader holds every item to the same caps; the typing tip shows both ends.
 * AUTO is lit
 * while a value is automatic (FADE START half the way to the nearest wall,
 * FADE END one step past FADE START) and a tap on it goes back to that;
 * nothing else changes a value set by hand. The ghost shows FADE START as blue
 * rings and FADE END as red ones, each the radius on its card in gibsons, and
 * the two cards carry the same blue and red (`tint`: their pager tiles' icons,
 * their art and the line under their numbers).
 *
 * START (BY ITSELF or ON TAP: AUTOPLAY), REPEAT (LOOP, ONCE, or a one-shot's
 * EVERY ENTRY) and WALK ONLY are the item's play settings, set here rather
 * than in the compose modal so they can be tried with the spheres on screen.
 */
function fadeCards({ audio: a, height, fadeRoom, cursor, step, bind }: { audio: AudioItem; height: number; fadeRoom: number; cursor: Position; step: number; bind: ReturnType<typeof useRepeatable> }): DeployCardSpec[] {
  const oneShot = a.autoplay && !a.loop
  const { inner: r, outer: end } = placingSpheres(a, deployPoint(cursor, step, height), height, step)
  const startRange = fadeStartRange(fadeCap(height), end)
  const endRange = fadeEndRange(r, fadeEndCap(height))
  const shownStart = r < 1 ? 0 : Math.round(r)
  const shownEnd = Math.round(end)
  const startAuto = a.fade === undefined
  const endAuto = !fadeEndChosen(a.fadeEnd, r)
  // Each value as wide as the largest it can take, from what a press never
  // changes, so nothing moves as the number grows: FADE END's cap at this height.
  const digits = String(fadeEndCap(height)).length
  const radius = (v: number): string => `${formatDistance(BigInt(Math.max(1, Math.round(v))))} radius`
  const set = useShards.getState().setDeployAudioPlay
  const repeat = a.loop ? 'LOOP' : a.retrigger === 'auto' ? 'EVERY ENTRY' : 'ONCE'
  return [
    {
      id: 'fade', label: oneShot ? 'TRIGGER ZONE' : 'FADE START', icon: Volume2, art: oneShot ? 'trigger' : 'fade-start', tint: 'fade-start',
      body: (
        <>
          <CardValue tip={radius(r)}>
            <FadeValue value={shownStart} digits={digits} range={startRange} label={oneShot ? 'Trigger zone' : 'Fade start'} onCommit={(v) => setFadeStart(() => v)} />
          </CardValue>
          <CardFoot title={oneShot ? 'Entering this sphere starts it. Full volume inside' : 'Full volume inside this sphere'}>{oneShot ? 'ENTERING IT STARTS IT' : 'FULL VOLUME INSIDE'}</CardFoot>
          <CardControls>
            <button className="dcard__btn dcard__step chamfered" {...bind(() => setFadeStart((v) => v - 1))} disabled={!startRange || shownStart <= startRange.min} aria-label="Smaller sphere">−</button>
            <button className="dcard__btn dcard__step chamfered" {...bind(() => setFadeStart((v) => v + 1))} disabled={!startRange || shownStart >= startRange.max} aria-label="Larger sphere">+</button>
            {/* Off while the automatic sphere would reach FADE END: AUTO never moves FADE END. */}
            <Choice small on={startAuto} disabled={!startAuto && !fadeStartAutoFits(fadeRoom, end)} onPick={() => { if (!startAuto) setFadeStartAuto() }} title={startAuto || fadeStartAutoFits(fadeRoom, end) ? 'Half the way to the nearest wall' : 'Half the way to the nearest wall: past FADE END here, so raise FADE END first'}>AUTO</Choice>
          </CardControls>
        </>
      ),
    },
    {
      id: 'fadeend', label: 'FADE END', icon: AudioWaveform, art: 'fade-end', tint: 'fade-end',
      body: (
        <>
          <CardValue tip={radius(end)}>
            <FadeValue value={shownEnd} digits={digits} range={endRange} label="Fade end" onCommit={(v) => setFadeEnd(() => v)} />
          </CardValue>
          <CardFoot title="Silent from this sphere out. It may reach past the region’s walls">SILENT FROM HERE OUT</CardFoot>
          <CardControls>
            <button className="dcard__btn dcard__step chamfered" {...bind(() => setFadeEnd((v) => v - 1))} disabled={shownEnd <= endRange.min} aria-label="Smaller fade end">−</button>
            <button className="dcard__btn dcard__step chamfered" {...bind(() => setFadeEnd((v) => v + 1))} disabled={shownEnd >= endRange.max} title={shownEnd >= endRange.max ? 'As far as it goes at this height' : undefined} aria-label="Larger fade end">+</button>
            <Choice small on={endAuto} onPick={() => { if (!endAuto) useShards.getState().setDeployFadeEnd(undefined) }} title="One step past FADE START">AUTO</Choice>
          </CardControls>
        </>
      ),
    },
    {
      id: 'start', label: 'START', icon: Play, art: 'play-start',
      body: (
        <>
          <CardValue small>{a.autoplay ? 'BY ITSELF' : 'ON TAP'}</CardValue>
          <CardFoot title={a.autoplay ? 'Plays by itself where it is heard' : 'Plays only when tapped on its card'}>{a.autoplay ? 'WHERE IT IS HEARD' : 'FROM ITS CARD'}</CardFoot>
          <CardControls label="Start">
            <Choice on={a.autoplay} onPick={() => set({ autoplay: true })}>BY ITSELF</Choice>
            {/* EVERY ENTRY is started by walking in: never by a tap. Nothing changes REPEAT for you; ON TAP waits for ONCE or LOOP. */}
            <Choice on={!a.autoplay} disabled={a.autoplay && repeat === 'EVERY ENTRY'} title={a.autoplay && repeat === 'EVERY ENTRY' ? 'Only with ONCE or LOOP' : undefined} onPick={() => set({ autoplay: false })}>ON TAP</Choice>
          </CardControls>
        </>
      ),
    },
    {
      id: 'repeat', label: 'REPEAT', icon: Repeat, art: 'repeat',
      body: (
        <>
          <CardValue small>{repeat}</CardValue>
          <CardFoot>{repeat === 'LOOP' ? 'OVER AND OVER' : repeat === 'ONCE' ? (a.autoplay ? 'THE FIRST TIME IN' : 'ONCE THROUGH') : 'EACH TIME IN'}</CardFoot>
          <CardControls label="Repeat">
            <Choice small on={repeat === 'LOOP'} onPick={() => set({ loop: true })}>LOOP</Choice>
            <Choice small on={repeat === 'ONCE'} onPick={() => set({ loop: false, retrigger: 'once' })}>ONCE</Choice>
            {/* A one-shot's trigger: only something that starts by itself is started by walking in. */}
            <Choice small on={repeat === 'EVERY ENTRY'} disabled={!a.autoplay} title={a.autoplay ? 'Every time its sphere is entered' : 'Only with START BY ITSELF'} onPick={() => set({ loop: false, retrigger: 'auto' })}>EVERY ENTRY</Choice>
          </CardControls>
        </>
      ),
    },
    {
      id: 'walkonly', label: 'WALK ONLY', icon: Eye, art: 'walkonly',
      body: (
        <>
          <CardValue small>{a.walkOnly ? 'ON' : 'OFF'}</CardValue>
          <CardFoot title="Can only be heard while in First Person (WALK mode)">HEARD ONLY IN WALK</CardFoot>
          <CardControls label="Walk only">
            <Choice on={!a.walkOnly} onPick={() => set({ walkOnly: false })}>OFF</Choice>
            <Choice on={!!a.walkOnly} onPick={() => set({ walkOnly: true })}>ON</Choice>
          </CardControls>
        </>
      ),
    },
  ]
}

/**
 * A FADE value, tap to type (as GRID SIZE's in the workshop): any whole
 * number, held inside `range` when it is committed with Enter or by leaving
 * the field; Escape puts the field away. Its width is `digits` wide, typing or
 * not, so nothing beside it moves.
 */
function FadeValue({ value, digits, range, label, onCommit }: { value: number; digits: number; range: WholeRange | null; label: string; onCommit: (v: number) => void }): JSX.Element {
  const [typing, setTyping] = useState<string | null>(null)
  // Escape can be followed by a blur while the field is removed, with the old text in its closure: that must not commit.
  const cancelled = useRef(false)
  const width = { width: `${digits + 0.5}ch` }
  const commit = (): void => {
    if (cancelled.current) return
    const v = typing === null || !range ? null : typedWhole(typing, range)
    setTyping(null)
    if (v !== null && v !== value) onCommit(v)
  }
  if (typing === null) {
    return (
      <button className="dcard__typed" style={width} disabled={!range} onClick={() => { cancelled.current = false; setTyping(String(value)) }} aria-label={`Type ${label.toLowerCase()}`} title={range ? `Tap to type, ${range.min} to ${range.max}` : undefined} {...noCallout}>
        {value}
      </button>
    )
  }
  return (
    <input
      className="dcard__typed"
      style={width}
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={digits}
      autoFocus
      aria-label={label}
      placeholder={range ? `${range.min}-${range.max}` : undefined}
      value={typing}
      onChange={(e) => setTyping(e.target.value.replace(/[^\d]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit() }
        // Escape puts the field away and nothing else; stopPropagation keeps the bar open (useEscape).
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelled.current = true; setTyping(null) }
      }}
    />
  )
}

/** 2 to a power, the power raised, legible at the bar's small type. */
function Pow({ e }: { e: number }): JSX.Element {
  return <>2<sup>{e}</sup></>
}


/** Whether a room of yours opens to a melody, by this door of it or another. */
function byMelody(mine: readonly MyDeployment[], doorId: string): boolean {
  const door = mine.find((m) => m.eventId === doorId)
  return !!door && [door, ...doorsBeside(mine, door)].some((d) => !!d.chest?.melody)
}

/**
 * The bag's cards (lib/hidden.ts BagSettings), for every kind of thing, after
 * the pager's BAG divider: BAG (what is already there, and for a shard the
 * meter, BagMeterRow), HEIGHT HINT, SECTOR HINT, CONTENTS HINT, MONEY (only with
 * cashu or an NFT inside) and HINT MESSAGE. `existing` is how many of your
 * things the cursor's region already holds: the settings are that bag's, and
 * BAG says so. In a room (`room`) the bag says nothing in public (§3.7.2):
 * the hint cards keep their places, dimmed.
 */
export function bagCards({ height, bag, existing, claimable, room = false, meter = null, others = false }: { height: number; bag: ReturnType<typeof useShards.getState>['deployBag']; existing: number; claimable: boolean; room?: boolean; meter?: BagMeter | null; others?: boolean }): DeployCardSpec[] {
  const set = (patch: Partial<typeof bag>): void => useShards.getState().setDeployBag(patch)
  // The sector hint your saved switch has ON, which this height took off, to come back on lower down.
  const held = useShards.getState().deployHintHeld !== null
  // A hint must be at least the bag's height (spec §7.7); a sector is 2^30.
  const sectorFits = height <= SECTOR_HEIGHT
  // A finer box another client wrote is kept as it is while the switch is on.
  const otherBox = bag.hint && !isSectorHint(bag.hint) ? bag.hint : null
  const roomFoot = 'IN A ROOM: NONE'
  const onOff = (id: string, label: string, on: boolean, flip: (v: boolean) => void, disabled = false, offTitle?: string): JSX.Element => (
    <CardControls>
      <div className="dcard__seg" id={id} role="group" aria-label={label}>
        <Choice on={!on} disabled={disabled} title={offTitle} onPick={() => flip(false)}>OFF</Choice>
        <Choice on={on} disabled={disabled} onPick={() => flip(true)}>ON</Choice>
      </div>
    </CardControls>
  )
  const scope = existing > 0
    ? `You already hid ${existing === 1 ? 'one thing' : `${existing} things`} in this region. These settings are its bag's, so they apply to everything you hid here as well as this.`
    : `These settings belong to this region's bag: anything else you hide in this region later shares them.`
  const cards: DeployCardSpec[] = [
    {
      id: 'bag', label: 'BAG', icon: Package, art: 'bag', group: 'BAG', warn: meter && (meter.refusal || meter.objectRefusal) ? 'red' : null,
      body: meter
        ? <BagMeterRow meter={meter} others={others} room={room} />
        : (
          <>
            <CardValue small>{room ? 'ROOM BAG' : existing > 0 ? `${existing} HERE` : 'NEW BAG'}</CardValue>
            <CardFoot title={room ? 'Behind the door: only whoever opens it reads this bag' : scope}>{room ? 'BEHIND THE DOOR' : existing > 0 ? 'SHARED WITH WHAT YOU HID HERE' : 'ITS SETTINGS ARE THIS REGION’S'}</CardFoot>
          </>
        ),
    },
    {
      id: 'heighthint', label: 'HEIGHT HINT', icon: Hash, art: 'heighthint', group: 'BAG', dim: room,
      body: (
        <>
          <CardValue small>{room ? 'NONE' : bag.heightTag ? 'ON' : 'OFF'}</CardValue>
          <CardFoot title="Publish height hint: tells seekers what height they must calculate to in order to find this.">{room ? roomFoot : 'THE BAG SAYS ITS HEIGHT'}</CardFoot>
          {onOff('deploy-height-hint', 'Publish height hint', bag.heightTag, (v) => set({ heightTag: v }), room)}
        </>
      ),
    },
    {
      id: 'sectorhint', label: 'SECTOR HINT', icon: Grid3x3, art: 'sectorhint', group: 'BAG', dim: room || (!otherBox && !sectorFits),
      body: (
        <>
          <CardValue small>{room ? 'NONE' : bag.hint !== null ? 'ON' : 'OFF'}</CardValue>
          <CardFoot title={otherBox
            ? `This bag already carries a hint box of heights ${otherBox.join(', ')}, written by another client. On keeps it as it is; off removes it.`
            : sectorFits
              ? `Publish sector hint: tells seekers which sector this is hidden in, one cube 2^${SECTOR_HEIGHT} gibsons on a side, instead of all of cyberspace at 2^${AXIS_BITS} on a side. That cuts their search from 2^${searchExponent(height, AXIS_BITS)} regions of this size to 2^${searchExponent(height, SECTOR_HEIGHT)}.`
              : `Not available at height ${height}: a sector is 2^${SECTOR_HEIGHT} gibsons on a side, smaller than this region, so no sector can contain it.${held ? ` It turns back on at height ${SECTOR_HEIGHT} or lower.` : ''}`}
          >
            {room ? roomFoot : otherBox ? 'ANOTHER CLIENT’S BOX, KEPT' : sectorFits ? <>SEARCH <Pow e={searchExponent(height, SECTOR_HEIGHT)} /> REGIONS, NOT <Pow e={searchExponent(height, AXIS_BITS)} /></> : `OFF ABOVE HEIGHT ${SECTOR_HEIGHT}`}
          </CardFoot>
          {onOff('deploy-sector-hint', 'Publish sector hint', bag.hint !== null, (v) => set({ hint: v ? SECTOR_HINT : null }), room || (!otherBox && !sectorFits))}
        </>
      ),
    },
    {
      id: 'contents', label: 'CONTENTS HINT', icon: Blocks, art: 'contents', group: 'BAG', dim: room,
      body: (
        <>
          <CardValue small>{room ? 'NONE' : bag.contents ? 'ON' : 'OFF'}</CardValue>
          <CardFoot title="Publish contents: tells seekers what is inside, how many shards, messages, keys and chests. Not where, and not what they say. Money and NFTs stay secret unless you publish them.">{room ? roomFoot : 'HOW MANY OF EACH KIND'}</CardFoot>
          {onOff('deploy-contents-hint', 'Publish contents', bag.contents, (v) => set({ contents: v }), room)}
        </>
      ),
    },
  ]
  // What is inside, by kind and count, on the bag's face (arkinox, 2026-10-18);
  // money and NFTs only when their own card is on, which starts off and shows
  // whenever a cashu token or an NFT claim link is inside (arkinox, 2026-11-15:
  // "money off by default"; owner ruling 2026-11-16: NFTs the same way).
  if (claimable) cards.push({
    id: 'money', label: 'MONEY', icon: Coins, art: 'money', group: 'BAG', dim: room,
    body: (
      <>
        <CardValue small>{room ? 'NONE' : bag.money ? 'ON' : 'OFF'}</CardValue>
        <CardFoot title={bag.contents
          ? 'Publish that money or NFTs are inside: tells seekers how many cashu tokens and NFTs are in this bag, not what they hold. Off, the contents leave them out.'
          : 'Publish that money or NFTs are inside: tells seekers there is cashu or an NFT in this bag, without saying how many.'}
        >{room ? roomFoot : bag.contents ? 'SAYS HOW MANY CASHU OR NFTS' : 'SAYS CASHU OR NFTS ARE INSIDE'}</CardFoot>
        {onOff('deploy-money-hint', 'Publish that money or NFTs are inside', bag.money, (v) => set({ money: v }), room)}
      </>
    ),
  })
  cards.push({
    id: 'riddle', label: 'HINT MESSAGE', icon: MessageSquareText, art: 'riddle', group: 'BAG', dim: room,
    body: (
      <>
        <CardFoot title="Leave an optional hint for seekers to help them find this so they don't have to search all of cyberspace. Public: anyone can read it without finding this.">{room ? roomFoot : <>PUBLIC: READ WITHOUT FINDING IT <span className="dcard__count">{bag.riddle.length}/{MAX_RIDDLE_LENGTH}</span></>}</CardFoot>
        <CardControls>
          {/* A field draws no ::before, so the chamfered line is its frame's. */}
          <div className="dcard__fieldframe chamfered">
            <textarea
              id="deploy-riddle"
              className="dcard__field"
              rows={1}
              aria-label="Hint message"
              maxLength={MAX_RIDDLE_LENGTH}
              value={bag.riddle}
              disabled={room}
              onChange={(e) => set({ riddle: e.target.value })}
              placeholder="A riddle, a landmark, a clue"
            />
          </div>
        </CardControls>
      </>
    ),
  })
  return cards
}
