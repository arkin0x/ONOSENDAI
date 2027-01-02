/**
 * TerrainView.tsx - TERRAIN's tools on screen. TERRAIN is WALK with block
 * tools (owner, 2026-11-24: "a normal WALK mode, but it has tools to survey
 * and interact with blocks"), so WALK's pad, LOOK, camera and keys stay as
 * they are, and the scene is cyberspace's own; this adds only the tools:
 *
 * - SURVEY (G) fills the chunk you stand in, or the next one in reach the way
 *   you look, with its generated ground. Standing in a surveyed chunk, its
 *   slot is CARD: the chunk's survey card (SurveyCard.tsx), what it holds.
 *   While SURVEY is held on a chunk nobody claimed, DEVELOP rises out of it
 *   into SMASH's place (SMASH fades away): slide the finger up to it (or
 *   hold Shift with G) and the hold becomes DEVELOP's 10 seconds; complete,
 *   the chunk is an open plot (DECK-0009 §3.10a), flashes bright and keeps a
 *   blue outline (scene/PlotOutline.tsx).
 * - MINE (Q, a click or a tap on a block) and PLACE (E, a right click or a
 *   act on the block under the cross, or under the pointer: a tap mines, PLACE places.
 * - The hotbar, 1 to 9, and the bag (I): what you carry, on this device, and
 *   your Crew (CrewPanel.tsx). The bag lists no keys: each is printed on its
 *   own button (owner, 2026-11-25: "get rid of the control hints on the
 *   inventory bag modal").
 * - The prize strip's TAKE ALL (K) and the RECORD strip's RECORD and
 *   BACK (T), in the hint's slot. RECORD is its button only, the mouse
 *   freed. SMASH is held on F (owner, 2026-12-15: "F should be smash. C should
 *   be down. R - unmapped."; it was R's from 2026-12-12); C is down, and its quick double press gravity
 *   (hooks/useKeyboard.ts walkKeyDown).
 * - T or Esc goes back to the mode you came from (to the blueprint tool
 *   while recording one); the mode button goes on round the ring.
 *
 * The owner's taste: white text with a dark shadow over the scene, no
 * jargon, no layout jumps (every slot kept), lucide icons, chamfered frames,
 * key hints, the shared ✕, colons in copy.
 */

import { WellPlaceCard } from '../hud/WellPlaceCard'
import { MarkerPlaceCard } from '../hud/MarkerChip'
import { Fragment, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { HARDPOINT_MENU, UTILITY_MENU, seatButtonStyle, splitWay, type SeatButtonTheme, type SplitWay } from '../lib/ships/splitMenu'
import { Asterisk, Award, Backpack, BookOpen, Box, Cloud, CloudOff, Crosshair, FileChartColumn, Gem, Grid3x3, Hammer, LandPlot, Magnet, Music, Rocket, Radar, RotateCcwSquare, SatelliteDish, ScrollText, SlidersHorizontal, Star, Users, Wrench } from 'lucide-react'
import { HeldCharge } from './HeldCharge'
import { HeldLaunchPanel } from './HeldLaunchPanel'
import { SwarmTuningPanel } from './SwarmTuningPanel'
import { SwarmProfileChips } from './SwarmProfileChips'
import { useSwarmProfile } from '../lib/swarm/swarmProfiles'
import { holdLaunch, useSwarm } from '../store/useSwarm'
import '../store/seatGun'
import { closeUtilityMenu, foldUtilityOnTap, holdGather, holdUltra, holdWorkPad, openReportHere, releaseGather, releaseUltra, releaseWorkPad, stowWorkPad, toggleUtilityMenu, useGather, usePadHold, useUltra, useUtilityMenu, useWorkPad } from '../store/useSeatUtility'
import type { SeatHold, UtilityHold } from '../lib/ships/shipDef'
import { keyLabel, pressSeatKey, seatHoldOfKey, releaseSeatKey, releaseSeatKeys, useSeatKeys } from '../store/seatKeys'
import { UltraHud } from '../hud/UltraHud'
import { GUN_SPINUP_MS, escapeSeatMenu, foldWeaponOnTap, holdFire, releaseFire, seatPodReady, toggleWeaponMenu, useSeatGun, useWeaponMenu } from '../store/useSeatWeapon'
import { holdPrism, releasePrism, usePrism } from '../store/seatPrism'
import { PRISM_FOCUS_S } from '../lib/ships/triarch/prism'
import { useBlueprintsUnseen } from '../store/blueprintsUnseen'
import { LAUNCH_SPINUP_MS } from '../lib/swarm/swarmRules'
import { HeldFlare } from './HeldFlare'
import { HeldAurora } from './HeldAurora'
import { HeldMarker } from './HeldMarker'
import { HeldShard } from './HeldShard'
import { HeldGenesis, genesisInHand } from './HeldGenesis'
import { craftInHand, HeldCraft } from './HeldCraft'
import { crafted } from '../lib/materials/craft/cells'
import { DIP_MS, useThrottledBump } from './heldDip'
import { GOLD_BLOCK_ID, GOLD_TILE } from './terrainMaterial'
import quarryIcon from '../assets/quarry-charge.png'
import hammerIcon from '../assets/default-hammer-head.png'
import quarryPlusIcon from '../assets/quarry-charge-plus.png'
import { compilerArt, podArt, salvageArt } from './salvageArt'
import { SalvageCard, openSalvageCard, salvageFace } from './SalvageCard'
import { salvageName } from '../lib/salvage/salvage'
import auroraIcon from '../assets/aurora.png'
import { markerIconOf } from '../lib/marker/markerIcons'
import { markerFreeBySize, markerSlotSize } from '../lib/marker/markerItems'
import { markerItemName } from '../lib/marker/markerRecipe'
import { markerTierName } from '../lib/marker/markerEntry'
import { SURVEY_WAITS, cardChunkHere, cellInReach, developOffered, headNow, offsetOf, podInHand, strikerInHand, surveyTarget as targetNow, surveyWaits, terrainSession, useTerrain } from '../store/useTerrain'
import { backToLatest, inMainHistory } from '../store/mainHistory'
import { useWalk } from '../store/useWalk'
import { mossLetGo, useMossCaught } from '../store/mossCaught'
import { mossWallsOn } from '../lib/materials/mossWalls'
import { MossVines } from '../hud/MossVines'
import { terrainCursor } from '../scene/TerrainLayer'
import { crossToy } from '../scene/toySpots'
import { DEVELOP_HOLD_MS, SURVEY_HOLD_MS, cancelSurveyHold, flashSurvey, startSurveyHold, switchSurveyHold, useSurveyHold } from './surveyHold'
import { forgetHoldLooks, holdLook, holdLookHeld, holdLookLooking, holdLooks, type HoldLookPress } from './holdLook'
import { HoldRing } from './HoldRing'
import { virtualCursorOn } from '../hooks/virtualCursor'
import { claimMouseLock, closeAndRecapture, escFreedMouse, LOCKED_HINT, lockWanted, mouseLocked, recapture, useMouseLock, watchMouseFree } from '../hooks/useMouseLock'
import { escapeTop, topEscape, useEscape } from '../hooks/useEscape'
import { isShardOfferKey } from '../hud/shardOffer'
import { openOfferedByKey } from '../hud/blueprintUnlockKey'
import { leaveTerrain } from '../store/padMode'
import { customModesApply } from '../store/modeOrder'
import { useTutorial } from '../store/useTutorial'
import { useDemo } from '../store/useDemo'
import { usePad } from '../store/usePad'
import { resetTerrainInput, slotKey, terrainInput } from './terrainInput'
import { blockKind, blockName, isMade } from '../lib/terrain/blocks'
import { tileUrl } from '../lib/terrain/tiles'
import { tapTarget } from '../lib/terrain/hotbarSlots'
import { placingOverBar } from '../store/hotbarPlace'
import { ModalClose } from '../hud/ui/ModalClose'
import { Chamfer } from '../hud/ui/Chamfer'
import { noCallout } from '../hooks/useRepeatable'
import { useGuard } from '../hooks/useCover'
import { ShareLine } from './ShareLine'
import { TerrainCrew, crewChipAsking } from './TerrainCrew'
import { CrewLayer, CrewPanel, closeCrewLayer } from './CrewPanel'
import { QUARRY_PLUS_NAME } from '../lib/blueprint/gameCard'
import { AURORA_ID, MARKER_ID, COMPILER_ID, HAMMER_ID, POD_ID, QUARRY_ID, QUARRY_PLUS_ID, aurorasHeld, markersHeld, markersOfTier, MARKER_ITEM_TIERS, isMarker, isAurora, isCompiler, isHammer, ownsHammer, isPod, isQuarry, isShip, missilesHeld, ownsPod as ownsPodOf, ownsShip, shipsHeld, voidsirensHeld } from '../lib/terrain/terrainDb'
import { SHIP_KEYS, VEHICLE_KINDS, type WeaponHold } from '../lib/ships/shipDef'
import { ShipFace } from './ShipFace'
import { ShipCockpit } from './ShipCockpit'
import { useShip, useShipAccel } from '../store/useShip'
import { ShipSpeed } from './ShipSpeed'
import { ShipScreenHud } from './ShipScreenHud'
import { TrackLapHud } from './TrackLapHud'
import { ShipRefuel } from '../hud/ShipRefuel'
import { aurorasFree, useAuroras } from '../store/useAuroras'
import { useMarkers } from '../store/useMarkers'
import { flareSlotOf } from '../lib/flare/flareItem'
import { VOIDSIREN_ID, isVoidsiren, voidsirenLent } from '../lib/voidsiren/item'
import voidsirenIcon from '../assets/voidsiren.png'
import ammoCanIcon from '../assets/ammo-can.png'
import { AMMO_CAN_NAME } from '../lib/ships/ammoCan'
import { raiseVoidsiren, voidsirenPlaying } from '../store/useVoidsiren'
import { VoidsirenHand } from './voidsiren/VoidsirenHand'
import { flaresHeld, heldFlareBlocks } from '../lib/flare/flareGrant'
import { FlareFace } from '../hud/flare/FlareFace'
import { useFlares } from '../store/useFlares'
import { inventorySyncLine, localFor as inventoryLocalFor, nudgeInventory, useInventorySync } from '../store/inventorySync'
import { useCyberspace } from '../store/useCyberspace'
import { closeFollow, following, toolsRest, useFollowView, weaponsRest, zoomFollow } from '../store/followView'
import { letGo } from '../store/viewToggle'
import { stepCursor } from '../store/cursorStep'
import { VIEW_ARROW_KEYS } from '../hooks/viewArrows'
import { FOLLOW_ZOOM_NOTCH } from '../lib/followSettings'
import { HeldCompiler, HeldHammer } from './HeldCompiler'
import { HeldHalo, HeldVignette, useHeldGlow } from './HeldGlow'
import { useSmashHold } from './smashHold'
import { cancelSmashHold, holdSmash } from '../lib/blueprint/smashRun'
import { dropSmashAsk } from '../lib/blueprint/smashConfirm'
import { useSmashFx } from '../store/useSmashFx'
import { BARE_HOLD_MS, COMPILER_HOLD_MS, RESOLVE_AFTER_MS } from '../lib/blueprint/smash'
import { PrizeCard, PrizeFlights, PrizePicker, PrizeStrip, takeAllByKey, TAKE_ALL_CODE, usePrizesHere } from './PrizePanel'
import { Key } from './TerrainKey'
import { useBlueprintTool } from '../store/useBlueprintTool'
import { useWorkshop } from '../store/useWorkshop'
import { useGame } from '../store/useGame'
import { recordAtCursor } from '../lib/blueprint/capture'
import { previewColor, previewLine, useSmashPreview } from '../lib/blueprint/smashPreview'
import { CAUSE_WORDS } from '../lib/blueprint/nearMiss'
import { SCENE_CANVAS } from '../scene/sceneCanvas'
import { SmashConfirm } from './SmashConfirm'
import { useAirPlace } from '../store/useAirPlace'
import { AirStepper } from './AirStepper'
import { toggleAirPlacing } from '../store/airSwitch'
import { Swatch } from './Swatch'
import { SurveyCard } from './SurveyCard'
import { UltraReport } from './UltraReport'
import { UNLOCK_CODE, carriedAcross, unlockByKey } from './chunkStay'
import { ChunkLockSaid } from './ChunkLockChip'
import { autoOpenSurveyCard, closeSurveyCard, openSurveyCard, reportShown, surveyCardUp } from './surveyCardState'
import { useStarredChunks } from '../store/starredChunks'
import { closeSavedChunks, toggleSavedChunks, useSavedChunksUi } from './savedChunksUi'
import { TerrainDock } from './TerrainDock'
import { HotbarSlots, tapSlot } from './Hotbar'
import { ShipThrottle, useStowPulse } from '../hud/ShipThrottle'
import { mainPlacing } from '../store/mainPlace'
import { useNudge } from '../store/nudge'
import { HudLine } from './HudLine'
import { BagShards } from './BagShards'
import { BagCodex } from './BagCodex'
import { BagBadges, useBadgesUnseen } from '../hud/BadgesPanel'
import { escapeBagDrag, useBagDragGuards } from './bagDrag'
import { holdCardProps } from './holdCard'
import { MiningCard, openMiningCard } from './MiningCard'
import { BagDragGhost } from './BagDragGhost'
import { bagClosed, noteFilled, noteRefused, showTab, useBagOpen, type BagTab, type FillTab } from './bagOpen'
import { pulseSlot } from './slotPulseState'
import { buildKey, closeBagByHand } from './openBag'
import { useBagPanels, type LentTab } from './bagPanels'
import { forgetSlotPick, useSlotPick } from './SlotStrip'
import { useLeftWith } from '../hud/modalStack'

/** Space then G within this many ms, Space still down, is the G + Space chord (terrainKeys). */
export const CHORD_MS = 250

/** A press held this long without moving places (a long press). */
export const LONG_PRESS_MS = 420
/** How far a press may wander, CSS pixels, and still be a tap or a long press. */
const TAP_SLOP = 8

/** The chunk you stand in, or null. */
function hereKey(): string | null {
  const s = terrainSession
  if (!s) return null
  const w = offsetOf(s, headNow())
  return s.world.slotAtCs(w[0], w[1], w[2])?.key ?? null
}

/** The chunk SURVEY would fill now (store/useTerrain.ts surveyTarget). */
export function surveyTarget(): string | null {
  return targetNow()
}

/**
 * The chosen block, carried (owner, 2026-11-24: "whatever item you have
 * selected, can we carry a small tilted version of it on the lower right side
 * of the screen?", and "the block is meant to be in the bottom right of the
 * whole screen under all ui elements. make it a little bigger too like we're
 * holding it"): a cube of its own tiles, tilted as if held in the right
 * hand, partly off the bottom right corner of the screen, under every
 * control and the menu, never taking a tap. CSS 3D, so it never clips into
 * the world and never blooms. It sways while a walk is under way and dips
 * when a block is mined or placed. Hidden with an empty slot or none left.
 * A glowing block glows in hand, and tints the screen's edges (HeldGlow.tsx).
 * The Genesis shard's cube is drawn as the placed block is instead (HeldGenesis.tsx), and a crafted material as its own
 * piece (HeldCraft.tsx).
 */
export function HeldBlock(): JSX.Element | null {
  const inv = useTerrain((s) => s.inventory)
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const id = inv.hotbar[inv.slot]
  const k = id && !isCompiler(id) && (inv.counts[id] ?? 0) > 0 ? blockKind(id) : null
  // A dip each time what you carry changes by a mine or a place (the counts change; choosing a slot does not), at most
  // one each DIP_MS so a stream of pickups lets each play out. Its two names take turns, so it starts again without the
  // cube being made again.
  const dip = useThrottledBump(inv.counts, DIP_MS)
  const glow = useHeldGlow(k ? k.id : null)
  if (!k) return null
  // The Genesis shard: its gold strips reflect the sky, which a picture cannot, so its canvas draws it as the placed
  // block is (HeldGenesis.tsx, mounted by TerrainView while you own one); here only its glow.
  if (k.index === GOLD_TILE || crafted(k.id)) return <>{glow && <HeldVignette look={glow} />}{glow && <HeldHalo look={glow} />}</>
  const face = (f: number): CSSProperties => ({ backgroundColor: k.color, backgroundImage: `url(${tileUrl(k, f)})` })
  return (
    <>
    {glow && <HeldVignette look={glow} />}
    {glow && <HeldHalo look={glow} />}
    <div className={`terrain-held${walking ? ' is-walking' : ''}`} aria-hidden>
      <div className={`terrain-held__dip${dip ? (dip % 2 ? ' is-dipping' : ' is-dipping-b') : ''}`}>
        <div className="terrain-held__cube">
          <span className="terrain-held__face terrain-held__face--top" style={face(0)} />
          <span className="terrain-held__face terrain-held__face--front" style={face(1)} />
          <span className="terrain-held__face terrain-held__face--right" style={face(1)} />
          <span className="terrain-held__face terrain-held__face--left" style={face(1)} />
          <span className="terrain-held__face terrain-held__face--back" style={face(1)} />
          <span className="terrain-held__face terrain-held__face--bottom" style={face(2)} />
        </div>
      </div>
    </div>
    </>
  )
}

/** Wheel steps: a notch (this many pixels or more in one event) or small scrolls adding up to it choose the next slot. */
export const WHEEL_STEP = 40

/**
 * The wheel chooses the hotbar slot in TERRAIN (owner, 2026-11-24: "can the
 * scroll wheel change the hotbar selection?"): down the next, up the one
 * before, round the nine, while the pointer is over the scene or captured.
 * Over a menu or a panel the wheel scrolls as ever. The scene's own wheel
 * zoom is already off while walking (scene/Scene.tsx enableZoom), so nothing
 * else hears it here. While the ghost block shows (no block in reach, one in
 * hand, air placing on: lib/terrain/airPlace.ts, store/airSwitch.ts), the
 * wheel sets how far along the look it stands instead: up farther, down
 * nearer, a block a notch. While LAUNCH is held, it picks the swarm pod's
 * profile: up SCATTER, down FOCUS (owner, 2026-12-18). Returns what stops it.
 */
export function terrainWheel(on: EventTarget): () => void {
  let acc = 0
  const wheel = (ev: Event): void => {
    const e = ev as WheelEvent
    // Over a card the triangle shows (hooks/virtualCursor.ts): the wheel scrolls the card, never the hotbar.
    if (virtualCursorOn() || (!mouseLocked() && !onScene(e))) return
    const st = useTerrain.getState()
    if (st.sheet) return
    // Behind you in VIEW the wheel is the camera's: nearer, farther, and past the farthest it lets go of you.
    if (following()) { acc = 0; if (e.deltaY !== 0 && !zoomFollow(FOLLOW_ZOOM_NOTCH ** Math.max(-1, Math.min(1, (e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1)) / 100)))) letGo(); return }
    // While the placing cards are up the wheel does nothing: a stray turn never swaps the piece being placed or ends it
    // (owner, 2026-12-11: "i imagine an errant scrollwheel would kick you out unexpectedly too").
    if (placingOverBar()) { acc = 0; return }
    const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1)
    // A mouse's notch is one slot, however many pixels it says; a trackpad's small deltas add up to one.
    acc = Math.abs(d) >= WHEEL_STEP ? Math.sign(d) * WHEEL_STEP : acc + d
    // LAUNCH held: up picks SCATTER, down picks FOCUS (terrain/SwarmProfileChips.tsx), never the slot (which would end
    // it). A pick, not a toggle, so a trackpad's momentum running on lands where it points, never on a random one.
    if (useSwarm.getState().phase !== 'idle') {
      if (Math.abs(acc) >= WHEEL_STEP) { useSwarmProfile.getState().choose(acc < 0 ? 'scatter' : 'focus'); acc = 0 }
      return
    }
    // In a ship the wheel never picks a slot: that would get you out mid flight (store/useShip.ts). Its slot's tap does.
    if (useShip.getState().seated) { acc = 0; return }
    // The ghost at arm's length showing: the wheel moves it along the look. Air placing switched off (store/airSwitch.ts,
    // ghost 'hidden'), it never touches the distance: it picks slots, as it does when the look meets a block.
    const air = useAirPlace.getState()
    if (air.ghost === 'ok' || air.ghost === 'bad') {
      if (acc >= WHEEL_STEP) { air.nudge(-1); acc = 0 }
      else if (acc <= -WHEEL_STEP) { air.nudge(1); acc = 0 }
      return
    }
    const n = st.inventory.hotbar.length
    let slot = st.inventory.slot
    if (acc >= WHEEL_STEP) { slot = (slot + 1) % n; acc = 0 }
    else if (acc <= -WHEEL_STEP) { slot = (slot + n - 1) % n; acc = 0 }
    if (slot !== st.inventory.slot) st.selectSlot(slot)
  }
  on.addEventListener('wheel', wheel, { passive: true })
  return () => on.removeEventListener('wheel', wheel)
}

// The carried block's dip and its throttle, in a module of their own so HeldGenesis.tsx shares them without importing this file.
export { DIP_MS, useThrottledBump } from './heldDip'

/** A count's bump, ms (styles.css terrain-count-bump). */
const BUMP_MS = 280

/**
 * A slot's count, bumping up a moment each time it grows (a block mined, a
 * drop carried: owner, 2026-11-28, the drops flying to you), so a stream of
 * pickups is seen landing (one bump at a time, each played out). A slot given another kind starts again, unbumped.
 */
export function SlotCount({ id, n }: { id: number; n: number | null }): JSX.Element {
  const was = useRef({ id, n })
  const [bump, setBump] = useState(0)
  /** When the last bump began: a stream of pickups bumps once each BUMP_MS, so each bump plays out and is seen. */
  const bumpedAt = useRef(-Infinity)
  useEffect(() => {
    const w = was.current
    const t = performance.now()
    if (w.id === id && n !== null && w.n !== null && n > w.n && t - bumpedAt.current >= BUMP_MS) { bumpedAt.current = t; setBump((b) => b + 1) }
    was.current = { id, n }
  }, [id, n])
  return <span key={bump} className={`terrain-slot__count${bump ? ' is-bump' : ''}`}>{n ?? ''}</span>
}

/**
 * In a ship, with a mouse: the throttle beside the hotbar, where GRAVITY stands on foot (gravity is held off in the
 * seat). A pip a step, lit up to the one you are on, amber on the afterburner, and each key printed by what it does
 * (hooks/useKeyboard.ts walkKeyDown). Hidden with a finger, as GRAVITY is: the lever is the throttle there
 * (hud/ShipThrottle.tsx).
 */
/**
 * A kind's throttle panel with a mouse and keys (ShipKind deskThrottle): the touch pad's own lever (hud/ShipThrottle.tsx),
 * at the bottom left where a thumb would have it, beside the key strip; a touch screen has it in its pad already.
 */
function DeskThrottle(): JSX.Element | null {
  // A racer's lever stands in its pads' cluster on the right on every device (hud/RacerPads.tsx): none here.
  const desk = useShip((s) => !!s.seated?.deskThrottle && !s.seated.racerPads)
  if (!desk) return null
  return <span className="ship-throttle-desk"><ShipThrottle finger terrain /></span>
}

export function ShipKeysChip(): JSX.Element | null {
  const kind = useShip((s) => s.seated)
  const step = useShip((s) => s.step)
  // ACCEL held (a ground vehicle's, store/useShip.ts holdAccel) lights the pips as the afterburner does.
  const accel = useShipAccel((s) => s.on)
  const burn = useShip((s) => s.burn) || accel
  // An empty tank: the steps go dark in the gauge's red, those up to the step asked for a little less dark.
  const empty = useShip((s) => s.empty)
  // Its WORK PAD set down (store/workPadStore.ts): the chip, its shape and size as ever, is STOW WORKPAD (E), and a click stows it.
  const padOut = useWorkPad((s) => !!kind && s.placed?.kind === kind.id)
  // W or S pressed meanwhile: a short pulse, as on the plate in the throttle's place (hud/ShipThrottle.tsx).
  const pulse = useStowPulse(padOut)
  // A racer prints its keys on its own pads (hud/RacerPads.tsx; owner, 2027-01-01): no strip.
  if (!kind || kind.racerPads) return null
  const keys = kind.keys ?? SHIP_KEYS
  // Four controls or more (the Cyber Hornet's THROTTLE, STEER, ACCEL and JUMP) do not fit a row beside the hotbar in the
  // room a ship's three take: each name then stands over its keys, so the chip is no wider than a ship's (styles.css).
  const stacked = keys.length > SHIP_KEYS.length
  const inside = (
    <>
      <span className="terrain-shipkeys__pips" aria-hidden>{kind.steps.slice(1).map((_, i) => <span key={i} className={empty ? (i < step ? 'is-kept' : '') : i < step || burn ? 'is-lit' : ''} />)}</span>
      {/* The key names: all of them where the chip has room beside the hotbar, none where it stands over it (styles.css). */}
      <span className="terrain-shipkeys__keys">
        {keys.map((k, i) => stacked ? (
          <span key={k.label} className="terrain-shipkeys__group"><span className="terrain-shipkeys__name">{k.label}</span><span className="terrain-shipkeys__caps">{k.keys.map((c) => <Key key={c}>{c}</Key>)}</span></span>
        ) : (
          <Fragment key={k.label}>{i > 0 && <span className="terrain-shipkeys__gap" />}{k.label}{k.keys.map((c) => <Key key={c}>{c}</Key>)}</Fragment>
        ))}
      </span>
      <ShipRefuel chip />
    </>
  )
  // The throttle's own insides held unseen, so the chip keeps its size exactly, with STOW WORKPAD over them.
  if (padOut) return (
    <button
      key={pulse.key} type="button" className={`terrain-gravity terrain-shipkeys terrain-shipkeys--stow chamfered${stacked ? ' terrain-shipkeys--stacked' : ''}${pulse.on ? ' is-pulse' : ''}`} aria-keyshortcuts="E" aria-label="Stow work pad (E)" title="Stow work pad (E)"
      onClick={(e) => { e.currentTarget.blur(); stowWorkPad() }}
    >
      <span className="terrain-shipkeys__ghost" aria-hidden>{inside}</span>
      <span className="terrain-shipkeys__stow"><Grid3x3 size={14} strokeWidth={2.25} aria-hidden />STOW WORKPAD<Key>E</Key></span>
    </button>
  )
  return (
    <span className={`terrain-gravity terrain-shipkeys chamfered${stacked ? ' terrain-shipkeys--stacked' : ''}${burn ? ' is-burn' : ''}${empty ? ' is-empty' : ''}`} role="status" aria-label={`Throttle ${burn ? 'afterburner' : step}`}>
      {inside}
    </span>
  )
}

/** Beside the hotbar with a mouse: the ship's throttle while you sit in one, else GRAVITY. */
function ShipOrGravityChip(): JSX.Element {
  const seated = useShip((s) => s.seated !== null)
  return seated ? <ShipKeysChip /> : <GravityChip />
}

/** GRAVITY, Z, beside the hotbar with a mouse: lit while on, a click turns it on or off; CAUGHT while Mossweave has you, a click lets go (not at rest mid-ride: hud/RideDock.tsx). Its own component, so a gravity change renders only it. */
export function GravityChip({ resting = false }: { resting?: boolean } = {}): JSX.Element {
  const gravity = useWalk((w) => w.gravity)
  // Caught by Mossweave (owner, 2026-12-25; store/mossCaught.ts): it reads CAUGHT, and a click lets go; gravity stays on.
  const caught = useMossCaught((m) => m.caught) && gravity
  // Its vines (hud/MossVines.tsx), with walls and ceilings on: kept in the chip, so their pulling back is seen too.
  const vines = mossWallsOn()
  return (
    <button
      type="button"
      className={`terrain-gravity chamfered${gravity ? ' is-on' : ''}${vines ? ' has-vines' : ''}${vines && caught ? ' is-caught' : ''}`}
      aria-pressed={gravity}
      aria-keyshortcuts="Z"
      title={caught ? 'Mossweave has you. Click to let go (Z)' : 'Gravity (Z)'}
      disabled={resting}
      onClick={(e) => { e.currentTarget.blur(); if (backToLatest()) return; if (mossLetGo()) return; useWalk.getState().setGravity(!gravity) }}
    >{vines && <MossVines on={caught} />}<span className="terrain-gravity__word">{caught ? 'CAUGHT' : 'GRAVITY'}</span><Key>Z</Key></button>
  )
}

/** The bag's quiet line on syncing it (store/inventorySync.ts): synced across your devices, saved here only, or failed. */
function InventorySync(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const live = useCyberspace((s) => s.live)
  // A key held on this device writes within seconds, so the line says so (store/inventorySync.ts LOCAL_QUIET_MS).
  const cheap = useCyberspace((s) => s.signerKind === 'local')
  useInventorySync((s) => s.flips)
  const enabled = useInventorySync((s) => s.enabled)
  const status = useInventorySync((s) => s.status)
  const note = useInventorySync((s) => s.note)
  // The bag opened: what your other devices did, read in (never a write; at most once a minute).
  useEffect(() => { nudgeInventory('read') }, [])
  const syncedAt = /^[0-9a-f]{64}$/.test(me) ? inventoryLocalFor(me, undefined, false).syncedAt : 0
  const line = inventorySyncLine({ me, enabled, live, status, syncedAt, note, cheap })
  const Icon = line.synced ? Cloud : CloudOff
  // Why it is not synced, as words a tap shows (a phone has no hover).
  const [asked, setAsked] = useState(false)
  const why = !line.synced && line.why ? line.why : ''
  return (
    <div className="terrain-sheet__foot terrain-invsync-wrap" role="status">
      <p className="terrain-invsync" title={line.why || undefined}>
        <Icon size={13} strokeWidth={2} aria-hidden />
        <span>{line.words}</span>
        {why && (
          <button type="button" className="terrain-invsync__why" aria-expanded={asked} onClick={() => setAsked((a) => !a)}>
            Why?
          </button>
        )}
      </p>
      {why && asked && <p className="terrain-invsync__reason">{why}</p>}
    </div>
  )
}

/**
 * A section's heading in the bag (MINING's TOOLS, BLOCKS and MATERIALS): its word and a thin line running on to the card's edge,
 * in the house look. `status` stands at the line's end for a moment: why a tap did not go in a slot (a tool's slot,
 * the hotbar still loading), in the heading's own height, so nothing under it moves.
 */
export function BagSection({ word, status }: { word: string; status?: string | null }): JSX.Element {
  return (
    <h3 className="bagsection" data-section={word.toLowerCase()}>
      <span className="bagsection__word">{word}</span>
      <span className="bagsection__rule" aria-hidden="true" />
      {status !== undefined && <span className="bagsection__status" role="status">{status ?? ''}</span>}
    </h3>
  )
}

/** MINING's sections, in their order (owner, 2026-12-29: "Mining tab: Tools first, then Vehicles, then Materials, then blocks"). */
export const MINING_TOOLS = 'TOOLS'
export const MINING_VEHICLES = 'VEHICLES'
export const MINING_MATERIALS = 'MATERIALS'
export const MINING_BLOCKS = 'BLOCKS'

/** The blocks held, by id: those the ground gives, and the materials (isMade), each held kind in exactly one. */
export function heldKinds(counts: Readonly<Record<number, number>>): { blocks: Array<readonly [id: number, n: number]>; materials: Array<readonly [id: number, n: number]> } {
  const held = Object.entries(counts).map(([id, n]) => [Number(id), n] as const).filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0])
  return { blocks: held.filter(([id]) => !isMade(id)), materials: held.filter(([id]) => isMade(id)) }
}

/** Held kinds as tiles, in BLOCKS and in MATERIALS alike: a tap equips one, a hold shows its card (MiningCard.tsx). */
function KindTiles({ kinds }: { kinds: ReadonlyArray<readonly [id: number, n: number]> }): JSX.Element {
  const chosen = useTerrain((s) => s.inventory.hotbar[s.inventory.slot])
  return (
    <div className="terrain-sheet__grid">
      {kinds.map(([id, n]) => (
        <button key={id} className={`terrain-kind${chosen === id ? ' is-on' : ''}`} onClick={() => blockToSlot(id)} {...holdCardProps(() => openMiningCard({ name: blockName(id), prize: { type: 'block', block: id } }))} aria-label={`${blockName(id)}, ${n}: equip it`}>
          {/* A crafted piece is dark on a dark tile: it fills the tile as it fills its hotbar slot (28 of 34). */}
          <Chamfer size={64}><Swatch id={id} size={isMade(id) ? 52 : 34} /></Chamfer>
          <span className="terrain-kind__name">{blockName(id)}</span>
          <span className="terrain-kind__count">{n}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * MINING (owner, 2026-12-05 evening: "RESOURCES should be renamed MINING"; "The Compiler and Quarry Charge should
 * always be at the top of the RESOURCES tab so you can put them into your hotbar again later"; "could use a nice
 * separation between TOOLS and BLOCKS"): TOOLS, the Compiler and the Quarry Charges, always shown, on the hotbar or
 * not; then VEHICLES, every ship you own (the ship registry's vehicles, lib/ships/shipDef.ts VEHICLE_KINDS; owner,
 * 2026-12-29: "it's time to separate the vehicles from tools. In the bag, Mining tab: Tools first, then Vehicles, then
 * Materials, then blocks"); then MATERIALS while you hold any (owner, 2026-12-23: "Materials should get their own
 * separate category"); then BLOCKS, the blocks you carry; then where they are kept. A tap on a tool on the bar chooses its slot, on a
 * tool off the bar puts it back on (the charges at 0 too), a tap on a block puts it in the bag's slot, never pushing a
 * tool off the bar by surprise (tileToSlot), and the slot's outline closes in on it (terrain/SlotPulse.tsx). Touched
 * and held, or right clicked, any of them shows its card, the one a freshly made prize shows (terrain/MiningCard.tsx,
 * terrain/holdCard.ts; owner, 2026-12-25); none is picked up for the hotbar any more, the tap being the way on.
 */
function BagResources(): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  const { blocks, materials } = heldKinds(inv.counts)
  const refusal = useBagOpen((s) => s.refusal)
  const compiler = !!inv.compiler
  const hammer = ownsHammer(inv)
  const charges = inv.charges !== undefined
  const plus = inv.chargesPlus !== undefined
  // Beacon flares, one tile per colour held (lib/flare/flareItem.ts), with a preview's granted ones (lib/flare/flareGrant.ts).
  const flareBlocks = heldFlareBlocks(inv)
  const me = useCyberspace((s) => s.identity.pubkey)
  const burningNow = useFlares((s) => (s.own?.owner === me ? s.own.block : null))
  const pod = ownsPodOf(inv)
  const salvage = salvageFace(inv.salvage)
  // The Aurora's tile once any are held (store/useAuroras.ts): those in the bag, the ones standing in a room not counted.
  useAuroras((st) => st.version)
  const auroraHeld = aurorasHeld(inv)
  const auroraFree = aurorasFree(auroraHeld, useCyberspace.getState().identity.pubkey)
  // The Region Marker's the same, only while it is on (store/useMarkers.ts).
  useMarkers((st) => st.version)
  const markerHeld = markersHeld(inv)
  const markerFreeSizes = markerFreeBySize(inv, useCyberspace.getState().identity.pubkey)
  const ships = VEHICLE_KINDS.filter((k) => ownsShip(inv, k.id))
  const sirens = voidsirensHeld(inv), siren = sirens > 0
  // Ammo Cans once any was made (lib/ships/ammoCan.ts): a count, at 0 too, with no slot of its own; a tap shows its card.
  const cans = inv.ammoCans !== undefined
  const tools = compiler || hammer || charges || plus || pod || !!salvage || flareBlocks.length > 0 || auroraHeld > 0 || markerHeld > 0 || siren || cans
  // Why a tap did not go in a slot: on the first heading shown.
  const statusAt = tools ? 'tools' : ships.length > 0 ? 'vehicles' : materials.length > 0 ? 'materials' : 'blocks'
  return (
    <>
      {tools && (
        <>
          <BagSection word={MINING_TOOLS} status={statusAt === 'tools' ? refusal : undefined} />
          <div className="terrain-sheet__grid terrain-sheet__grid--tools">
            {compiler && (
              <button className={`terrain-kind terrain-kind--compiler${isCompiler(inv.hotbar[inv.slot]) ? ' is-on' : ''}`} onClick={() => chooseCompiler()} {...holdCardProps(() => openMiningCard({ name: 'Compiler', prize: { type: 'tool', tool: 'compiler' } }))} aria-label={inv.hotbar.some(isCompiler) ? 'The Compiler: choose it' : 'The Compiler: equip it'}>
                <Chamfer size={64}><img className="compiler-art" src={compilerArt(inv)} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">Compiler</span>
                <span className="terrain-kind__count" aria-hidden="true">{'\u00a0'}</span>
              </button>
            )}
            {hammer && (
              <button className={`terrain-kind terrain-kind--compiler terrain-kind--hammer${isHammer(inv.hotbar[inv.slot]) ? ' is-on' : ''}`} onClick={() => tileToSlot(HAMMER_ID)} aria-label={inv.hotbar.some(isHammer) ? 'The Hammer: choose it' : 'The Hammer: equip it'}>
                <Chamfer size={64}><img className="compiler-art" src={hammerIcon} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">Hammer</span>
                <span className="terrain-kind__count" aria-hidden="true">{'\u00a0'}</span>
              </button>
            )}
            {charges && (
              <button className={`terrain-kind terrain-kind--quarry${inv.charges === 0 ? ' is-out' : ''}${inv.hotbar[inv.slot] === QUARRY_ID ? ' is-on' : ''}`} onClick={() => chooseCharges()} {...holdCardProps(() => openMiningCard({ name: 'Quarry Charge', prize: { type: 'tool', tool: 'quarry-charge', count: inv.charges } }))} aria-label={`Quarry Charges, ${inv.charges}: ${inv.hotbar.includes(QUARRY_ID) ? 'choose them' : 'equip them'}`}>
                <Chamfer size={64}><img className="terrain-kind__charge" src={quarryIcon} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">Quarry Charge</span>
                <span className="terrain-kind__count">{inv.charges}</span>
              </button>
            )}
            {plus && (
              <button className={`terrain-kind terrain-kind--quarry${inv.chargesPlus === 0 ? ' is-out' : ''}${inv.hotbar[inv.slot] === QUARRY_PLUS_ID ? ' is-on' : ''}`} onClick={() => chooseChargesPlus()} {...holdCardProps(() => openMiningCard({ name: QUARRY_PLUS_NAME, prize: { type: 'tool', tool: 'quarry-charge-plus', count: inv.chargesPlus } }))} aria-label={`${QUARRY_PLUS_NAME}, ${inv.chargesPlus}: ${inv.hotbar.includes(QUARRY_PLUS_ID) ? 'choose them' : 'equip them'}`}>
                <Chamfer size={64}><img className="terrain-kind__charge" src={quarryPlusIcon} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">{QUARRY_PLUS_NAME}</span>
                <span className="terrain-kind__count">{inv.chargesPlus}</span>
              </button>
            )}
            {pod && (
              <button className={`terrain-kind terrain-kind--quarry terrain-kind--pod${missilesHeld(inv) === 0 ? ' is-out' : ''}${isPod(inv.hotbar[inv.slot]) ? ' is-on' : ''}`} onClick={() => tileToSlot(POD_ID)} {...holdCardProps(() => openMiningCard({ name: 'Swarm Pod', prize: { type: 'tool', tool: 'swarm-pod' } }))} aria-label={`The Swarm Pod, ${missilesHeld(inv)} missiles: ${inv.hotbar.some(isPod) ? 'choose it' : 'equip it'}`}>
                <Chamfer size={64}><img className="terrain-kind__pod-art" src={podArt(inv)} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">Swarm Pod</span>
                <span className="terrain-kind__count">{missilesHeld(inv)}</span>
              </button>
            )}
            {cans && (
              <button className={`terrain-kind terrain-kind--quarry terrain-kind--ammo${inv.ammoCans === 0 ? ' is-out' : ''}`} onClick={() => openMiningCard({ name: AMMO_CAN_NAME, prize: { type: 'tool', tool: 'ammo-can', count: inv.ammoCans } })} {...holdCardProps(() => openMiningCard({ name: AMMO_CAN_NAME, prize: { type: 'tool', tool: 'ammo-can', count: inv.ammoCans } }))} aria-haspopup="dialog" aria-label={`${AMMO_CAN_NAME}s, ${inv.ammoCans}`}>
                <Chamfer size={64}><img className="terrain-kind__charge" src={ammoCanIcon} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">{AMMO_CAN_NAME}</span>
                <span className="terrain-kind__count">{inv.ammoCans}</span>
              </button>
            )}
            {siren && (
              <button className={`terrain-kind terrain-kind--aurora${isVoidsiren(inv.hotbar[inv.slot]) ? ' is-on' : ''}`} onClick={() => tileToSlot(VOIDSIREN_ID)} {...holdCardProps(() => openMiningCard({ name: 'Voidsiren', prize: { type: 'tool', tool: 'voidsiren' } }))} aria-label={`The Voidsiren${sirens > 1 ? `, ${sirens} of them` : ''}: ${inv.hotbar.includes(VOIDSIREN_ID) ? 'choose it' : 'equip it'}`}>
                <Chamfer size={64}><img className="terrain-kind__aurora-art" src={voidsirenIcon} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">Voidsiren</span>
                <span className="terrain-kind__count" aria-hidden="true">{sirens > 1 ? sirens : '\u00a0'}</span>
              </button>
            )}
            {salvage && (
              <button className="terrain-kind terrain-kind--salvage" onClick={openSalvageCard} {...holdCardProps(() => openMiningCard({ name: salvage.count ? salvageName(salvage.tier) : 'Salvage', prize: { type: 'tool', tool: 'salvage', tier: salvage.tier } }))} aria-haspopup="dialog" aria-label={salvage.count ? `${salvageName(salvage.tier)}, ${salvage.count} to fit` : 'Salvage'} title="Salvage: on the Compiler and the Swarm Pod">
                <Chamfer size={64}><img className="terrain-kind__salvage-art" src={salvageArt(salvage.tier)} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">{salvage.count ? salvageName(salvage.tier) : 'Salvage'}</span>
                <span className="terrain-kind__count">{salvage.count || '\u00a0'}</span>
              </button>
            )}
            {auroraHeld > 0 && (
              <button className={`terrain-kind terrain-kind--aurora${auroraFree === 0 ? ' is-out' : ''}${isAurora(inv.hotbar[inv.slot]) ? ' is-on' : ''}`} onClick={() => tileToSlot(AURORA_ID)} {...holdCardProps(() => openMiningCard({ name: 'Aurora', prize: { type: 'tool', tool: 'aurora' } }))} aria-label={`The Aurora, ${auroraFree} free: ${inv.hotbar.some(isAurora) ? 'choose it' : 'equip it'}`}>
                <Chamfer size={64}><img className="terrain-kind__aurora-art" src={auroraIcon} alt="" aria-hidden draggable={false} /></Chamfer>
                <span className="terrain-kind__name">Aurora</span>
                <span className="terrain-kind__count">{auroraFree}</span>
              </button>
            )}
            {/* One tile for each size held (lib/marker/markerItems.ts), all of them the one slot: the placing card picks the size. */}
            {markerHeld > 0 && MARKER_ITEM_TIERS.filter((t) => markersOfTier(inv, t) > 0).map((t) => {
              const free = markerFreeSizes[t] ?? 0
              const name = t === 12 ? 'Region Marker' : `${markerTierName(t)} Marker`
              return (
                <button key={`marker-${t}`} className={`terrain-kind terrain-kind--aurora${free === 0 ? ' is-out' : ''}${isMarker(inv.hotbar[inv.slot]) ? ' is-on' : ''}`} onClick={() => tileToSlot(MARKER_ID)} {...holdCardProps(() => openMiningCard({ name: markerItemName(t).replace(/^The /, ''), prize: t === 12 ? { type: 'tool', tool: 'region-marker' } : { type: 'tool', tool: 'region-marker', tier: t } }))} aria-label={`${markerItemName(t)}, ${free} free: ${inv.hotbar.some(isMarker) ? 'choose it' : 'equip it'}`}>
                  <Chamfer size={64}><img className="terrain-kind__aurora-art" src={markerIconOf(t)} alt="" aria-hidden draggable={false} /></Chamfer>
                  <span className="terrain-kind__name">{name}</span>
                  <span className="terrain-kind__count">{free}</span>
                </button>
              )
            })}
            {flareBlocks.map((block) => {
              const id = flareSlotOf(block)
              const free = Math.max(0, flaresHeld(inv, block) - (burningNow === block ? 1 : 0))
              return (
                <button key={id} className={`terrain-kind terrain-kind--flare${free === 0 ? ' is-out' : ''}${inv.hotbar[inv.slot] === id ? ' is-on' : ''}`} onClick={() => tileToSlot(id)} {...holdCardProps(() => openMiningCard({ name: `${blockName(block)} Flare`, prize: { type: 'tool', tool: 'beacon-flare', block } }))} aria-label={`${blockName(block)} Beacon Flare, ${free}: ${inv.hotbar.includes(id) ? 'choose it' : 'equip it'}`}>
                  <Chamfer size={64}><FlareFace block={block} size={44} lit={burningNow === block} /></Chamfer>
                  <span className="terrain-kind__name">{blockName(block)} Flare</span>
                  <span className="terrain-kind__count">{free}</span>
                </button>
              )
            })}
          </div>
        </>
      )}
      {ships.length > 0 && (
        <>
          <BagSection word={MINING_VEHICLES} status={statusAt === 'vehicles' ? refusal : undefined} />
          <div className="terrain-sheet__grid terrain-sheet__grid--tools">
            {ships.map((k) => (
              <button key={k.id} className={`terrain-kind terrain-kind--quarry terrain-kind--ship${inv.hotbar[inv.slot] === k.itemId ? ' is-on' : ''}`} onClick={() => tileToSlot(k.itemId)} {...holdCardProps(() => openMiningCard({ name: k.name.replace(/^The /, ''), prize: { type: 'tool', tool: 'ship', ship: k.id } }))} aria-label={`${k.name}${shipsHeld(inv, k.id) > 1 ? `, ${shipsHeld(inv, k.id)} of them` : ''}: ${inv.hotbar.includes(k.itemId) ? 'choose it' : 'equip it'}`}>
                <Chamfer size={64}><ShipFace id={k.itemId} size={40} /></Chamfer>
                <span className="terrain-kind__name">{k.name.replace(/^The /, '')}</span>
                <span className="terrain-kind__count" aria-hidden="true">{shipsHeld(inv, k.id) > 1 ? shipsHeld(inv, k.id) : '\u00a0'}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {materials.length > 0 && (
        <>
          <BagSection word={MINING_MATERIALS} status={statusAt === 'materials' ? refusal : undefined} />
          <KindTiles kinds={materials} />
        </>
      )}
      <BagSection word={MINING_BLOCKS} status={statusAt === 'blocks' ? refusal : undefined} />
      {blocks.length === 0 ? <p className="terrain-sheet__empty">Nothing yet: mine a block to carry it.</p> : <KindTiles kinds={blocks} />}
      <InventorySync />
    </>
  )
}

/** A tab lent by the module that draws it (terrain/bagPanels.ts); nothing until it is. */
function lent(tab: LentTab): () => JSX.Element | null {
  return function Lent(): JSX.Element | null {
    const Panel = useBagPanels((s) => s[tab])
    return Panel ? <Panel /> : null
  }
}

/**
 * The bag's tabs, as data (owner, 2026-12-03 and 2026-12-05; unified BAG plan, PR 5 and PR 6): what you have, then
 * what you can make, in one row of worded tabs that fits a 360px phone, each as wide as its word needs. Their
 * order is the owner's (2026-12-05 evening: "So, MINING, BLUEPRINTS, SHARDS, ITEMS"), MAKE (hud/BagMake.tsx) last:
 * the blocks and tools (MINING; its id stays 'resources', never shown), the blueprints, the shards, the items. The
 * first four fill a slot (`fills`): SHARDS, ITEMS and BLUEPRINTS draw EQUIP and PLACE over their list
 * (terrain/BagPick.tsx), and MINING's tap equips. CODEX is not among them: it is an icon on the title line (BAG_ICON_TABS).
 */
export const BAG_TABS: ReadonlyArray<{ id: FillTab | 'make'; word: string; Panel: () => JSX.Element | null; fills: boolean }> = [
  { id: 'resources', word: 'MINING', Panel: BagResources, fills: true },
  { id: 'blueprints', word: 'BLUEPRINTS', Panel: lent('blueprints'), fills: true },
  { id: 'shards', word: 'SHARDS', Panel: BagShards, fills: true },
  { id: 'items', word: 'ITEMS', Panel: lent('items'), fills: true },
  { id: 'make', word: 'MAKE', Panel: lent('make'), fills: false },
]

/**
 * The CODEX (terrain/BagCodex.tsx; owner, 2026-12-14: "the codex lives as a tab in the Bag"; 2026-12-19: "the codex tab
 * should instead be a button up where the red line is drawn"), BADGES beside it (hud/BadgesPanel.tsx; owner, 2026-12-19:
 * "badges should go in the bag modal as a badge icon button next to the codex button"), then the block settings few will
 * need, the Crew and the builder key, as icon tabs on the title line beside the ✕ (the plan's icon-only tabs, there
 * rather than at the row's end so the worded tabs keep their room): their words in the tooltip and the accessible name.
 * BADGES carries a dot while a badge was earned that it has not shown yet.
 */
export const BAG_ICON_TABS: ReadonlyArray<{ id: Extract<BagTab, 'codex' | 'badges' | 'crew' | 'advanced'>; word: string; title: string; Icon: typeof Users; Panel: () => JSX.Element | null }> = [
  { id: 'codex', word: 'CODEX', title: 'Codex: what you have found', Icon: BookOpen, Panel: BagCodex },
  { id: 'badges', word: 'BADGES', title: 'Badges: your milestones', Icon: Award, Panel: BagBadges },
  { id: 'crew', word: 'CREW', title: 'Crew: who builds with you', Icon: Users, Panel: CrewPanel },
  { id: 'advanced', word: 'ADVANCED', title: 'Advanced: your builder key', Icon: SlidersHorizontal, Panel: ShareLine },
]

export function InventorySheet(): JSX.Element | null {
  const open = useTerrain((s) => s.sheet)
  // A fresh card each time the bag opens, so it opens on its tab (terrain/bagOpen.ts) with no frame of the last one (review of #1097).
  return open ? <BagCard /> : null
}

/**
 * A block into the bag's slot (the chosen one), or into `slot` (the one it was dropped on: terrain/bagDrag.ts); a slot
 * that took it remembers MINING as the tab that fills (terrain/bagOpen.ts).
 */
function blockToSlot(id: number, slot?: number): void {
  tileToSlot(id, slot)
}

/**
 * A MINING tile (a block kind, the Compiler, the Quarry Charges) into the slot it was dropped on, or for a tap where
 * lib/terrain/hotbarSlots.ts tapTarget sends it: the slot asked for (the bag opened for it, or a slot tapped while it
 * is open), else never pushing a tool off the bar (a tool on the bar is only chosen). A slot that took it remembers
 * MINING (its id is still 'resources') as the tab that fills (terrain/bagOpen.ts); a refusal is said in the bag's line.
 */
function tileToSlot(id: number, slot?: number): void {
  const st = useTerrain.getState()
  const picked = useSlotPick.getState().slot
  const asked = slot ?? (picked ?? (useBagOpen.getState().forSlot ? st.inventory.slot : null))
  const go = tapTarget(st.inventory, id, asked)
  // A slot only chosen gets its outline here; one that takes it gets it from the store (useTerrain assignSlot).
  if (go.select) { st.selectSlot(go.at); pulseSlot(go.at) } else st.assignSlot(id, go.at)
  const inv = useTerrain.getState().inventory
  if (inv.hotbar[go.at] === id) {
    noteFilled('resources')
    noteRefused(null)
    if (slot === undefined) forgetSlotPick()
  } else noteRefused(useTerrain.getState().message)
}

/**
  * The Quarry Charges' tile, as a block's (tileToSlot): dropped on a slot, into it (owner, 2026-12-05: "we should be
 * able to put anything in hotbar slot 1 and 2"), the slot they were in left empty; tapped while on the bar, their slot
 * is chosen and nothing moves; tapped while off it, into the chosen slot when empty, else the first empty one. At 0
 * charges they can still go back on the bar (shown greyed, at 0). Either way the slot's outline closes in on it.
 */
function chooseCharges(slot?: number): void {
  tileToSlot(QUARRY_ID, slot)
}
/** Quarry Charge+'s, the same way. */
function chooseChargesPlus(slot?: number): void {
  tileToSlot(QUARRY_PLUS_ID, slot)
}

/** The Compiler's tile, the same way (tileToSlot): its slot chosen while on the bar, back on the bar while off it. */
function chooseCompiler(slot?: number): void {
  tileToSlot(COMPILER_ID, slot)
}

/**
 * The bag, open: the title line (BAG, CODEX, BADGES, CREW and ADVANCED, the ✕), the five tabs and the tab shown, its own sub-tabs
 * first, right under them. The card keeps its height whichever tab is shown (styles.css), so nothing jumps. It opens on MINING, or
 * for an empty slot tapped on the tab last used to fill one, or from the menu on ITEMS or BLUEPRINTS
 * (terrain/bagOpen.ts). While it is open nothing of the HUD shows but the hotbar, which stays on top, under the card
 * (styles.css .app--bag): the bag's row of slots.
 */
/** What scrolls the bag's list: the body itself on a short screen, else the list inside it (SHARDS' tiles or FEED, ITEMS' rows, MAKE's tiles). */
function listScroller(body: HTMLElement | null): HTMLElement | null {
  if (!body || typeof getComputedStyle === 'undefined') return null
  if (getComputedStyle(body).overflowY === 'auto') return body
  return body.querySelector<HTMLElement>('.bagshards__scroll, .items-modal__scroll, .bagmake')
}

function BagCard(): JSX.Element {
  const tab = useBagOpen((s) => s.tab)
  // Closed, the next opening is a plain one again (the BAG button, I), and a slot tapped under it is spent.
  useEffect(() => () => { bagClosed(); forgetSlotPick() }, [])
  // A tile held or dragged onto the hotbar (terrain/bagDrag.ts): the page's listeners while open, any drag put down on close.
  useBagDragGuards()
  // An open window, as every dialog is (hooks/useEscape.ts): Tab and the mode keys stand down behind it, and Esc closes
  // what is on top first (a card opened from a row, a row's ACTIONS, the Crew picker, what is picked, then the
  // bag), from a focused field too. Closed by hand it gives the menu back when it came from there.
  useEscape('modal', true, closeBagByHand)
  // An action going out into the world (PLACE, VIEW on where an item was found) puts it away, as it does every window.
  useLeftWith(true, shutBag)
  const body = useRef<HTMLDivElement | null>(null)
  // Back from a placement, the list scrolled where it was (terrain/bagOpen.ts restoreView): once, as the bag opens.
  useEffect(() => {
    const top = useBagOpen.getState().scroll
    if (top > 0) { const el = listScroller(body.current); if (el) el.scrollTop = top }
  }, [])
  // A badge earned that BADGES has not shown yet: a dot on its button (hud/BadgesPanel.tsx).
  const badgesNew = useBadgesUnseen()
  const blueprintsNew = useBlueprintsUnseen()
  const shown = BAG_TABS.find((t) => t.id === tab)
  const Panel = shown?.Panel ?? BAG_ICON_TABS.find((t) => t.id === tab)?.Panel ?? BagResources
  return (
    <div className="terrain-sheet" role="dialog" aria-modal="true" aria-label="Bag" onPointerDown={(e) => { if (e.target === e.currentTarget) closeBagByHand() }}>
      <div className="terrain-sheet__card terrain-sheet__card--bag">
        <div className="terrain-sheet__head">
          <Backpack size={16} strokeWidth={2} aria-hidden />
          {/* BAG over its tabs, so MINING is not said twice (review of #1097). */}
          <h2>BAG</h2>
          <span className="terrain-sheet__icontabs" role="tablist" aria-label="Codex, badges and settings">
            {BAG_ICON_TABS.map(({ id, word, title, Icon }) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} data-tab={id} className={`terrain-sheet__icontab${tab === id ? ' is-on' : ''}`} title={title} onClick={() => showTab(id)}>
                <Icon size={15} strokeWidth={2} aria-hidden />
                <span className="sr-only">{word}</span>
                {/* The plate is its own piece, as the NEXT chip's: its cut corners would cut the dot off (owner, 2026-12-20). */}
                <span className="terrain-sheet__iconplate chamfered" aria-hidden />
                {id === 'badges' && badgesNew && <span className="notif__dot terrain-sheet__icondot" role="img" aria-label="New" />}
              </button>
            ))}
          </span>
          <ModalClose onClose={closeBagByHand} title="Close (I or Esc)" />
        </div>
        <div className="terrain-sheet__tabs" role="tablist" aria-label="Bag">
          {BAG_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} data-tab={t.id} className={`terrain-sheet__tab${tab === t.id ? ' is-on' : ''}`} onClick={() => showTab(t.id)} title={t.id === 'make' ? 'Make something new (B)' : undefined}>
              {t.word}
              {t.id === 'blueprints' && blueprintsNew && <span className="notif__dot terrain-sheet__icondot terrain-sheet__tabdot" role="img" aria-label="New" />}
              {/* MAKE's key, B, printed with a mouse (a touch screen shows none). */}
              {t.id === 'make' && <kbd className="terrain-key terrain-key--desktop terrain-sheet__tabkey" aria-hidden>B</kbd>}
            </button>
          ))}
        </div>
        {/* What scrolls, under a title line and tabs that stay: the card's frame and fill stand still around it. */}
        <div ref={body} className={`terrain-sheet__body terrain-sheet__body--${tab}`} role="tabpanel" onScrollCapture={(e) => { if (e.target === listScroller(body.current)) useBagOpen.setState({ scroll: (e.target as HTMLElement).scrollTop }) }}>
          <Panel />
        </div>
      </div>
      <CrewLayer />
      <BagDragGhost />
      {/* A MINING tile's card, over the bag wherever the bag is open (MiningCard.tsx). */}
      <MiningCard />
    </div>
  )
}

/** Whether a window stands over the open bag (a MAKE composer, the Stashed bags list, a card): its keys, not the bag's. */
export function overBag(): boolean {
  return typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector('.modal[aria-modal="true"], .modal[role="dialog"]') !== null
}

/** The bag put away by something else (PLACE, VIEW out into the world): no menu comes back. */
function shutBag(): void {
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
}

/** The status line's words: where you stand, in plain words (messages have their own slot under the cross). */
function standingWords(loading: boolean, surveying: boolean, target: string | null, waits = false): string {
  if (loading) return 'Loading your blocks'
  if (surveying) return 'Surveying'
  if (waits) return 'Checking with the relays'
  if (target) return target === hereKey() ? 'Empty here: SURVEY' : 'Empty ahead: SURVEY'
  return 'Build near your avatar'
}

/** COMPILING under the cross while a smash's answer is late (design page 4.3): past the shatter, still pending. */
function useCompiling(): boolean {
  const show = useSmashFx((s) => s.show)
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    if (!show || show.outcome !== 'pending') return
    const t = window.setTimeout(() => setLate(true), Math.max(0, show.struck + RESOLVE_AFTER_MS + 200 - performance.now()))
    return () => clearTimeout(t)
  }, [show])
  return late && show?.outcome === 'pending'
}

/**
 * What a smash at the cross would do, in one line just over the hold ring's place (scene/SmashPreview.tsx pulses the
 * blocks): the preview's label (lib/blueprint/smashPreview.ts previewLabel), with a mark in the pulse's colour: a known
 * build's "COMPILES: <name>" in mint, a recipe built wrong in the warning red ("MISSING A BLOCK", "NOT AIR GAPPED"),
 * UNKNOWN RESULT in grey for any other construction, BREAKS and the count for anything else. Its slot is always there, whether a ring is up or
 * not, so nothing moves when it or a hold comes and goes (styles.css --terrain-over-cross). Over the cross (beside the
 * ring on a screen on its side) it never covers SMASH or LOOK.
 */
export function SmashPreviewLabel(): JSX.Element {
  const state = useSmashPreview((s) => s.state)
  const count = useSmashPreview((s) => s.count)
  const cause = useSmashPreview((s) => s.cause)
  const label = useSmashPreview((s) => s.label)
  const color = useSmashPreview((s) => s.color)
  return (
    <div className="terrain-smash-preview" aria-live="off">
      {state && (
        <span className={`terrain-smash-preview__text terrain-smash-preview__text--${state}${cause ? ' terrain-smash-preview__text--near' : ''}`}>
          <span className="terrain-smash-preview__mark" style={{ background: color }} aria-hidden />
          {cause === 'big' ? <>{previewLine(state, count)}<span className="terrain-smash-preview__why" style={{ color: previewColor(state, cause) }}>{' · '}{CAUSE_WORDS[cause]}</span></>
            : cause ? <span className="terrain-smash-preview__why" style={{ color: previewColor(state, cause) }}>{label}</span> : label}
        </span>
      )}
    </div>
  )
}

/** The survey target, and the surveyed chunk you stand in (its card), looked at a few times a second (they follow the body and the look). */
function useSurveyTarget(): { target: string | null; card: string | null; waits: boolean } {
  const [now, setNow] = useState<{ target: string | null; card: string | null; waits: boolean }>({ target: null, card: null, waits: false })
  useEffect(() => {
    const t = window.setInterval(() => {
      const target = surveyTarget(), card = cardChunkHere(), waits = surveyWaits(target)
      setNow((was) => (was.target === target && was.card === card && was.waits === waits ? was : { target, card, waits }))
    }, 250)
    return () => clearInterval(t)
  }, [])
  return now
}

export function TerrainView({ covered = false }: { covered?: boolean }): JSX.Element | null {
  const active = useTerrain((s) => s.active)
  const compiler = useTerrain((s) => isCompiler(s.inventory.hotbar[s.inventory.slot]))
  const charge = useTerrain((s) => isQuarry(s.inventory.hotbar[s.inventory.slot]))
  const owns = useTerrain((s) => !!s.inventory.compiler)
  const hammer = useTerrain((s) => isHammer(s.inventory.hotbar[s.inventory.slot]))
  const ownsHammerNow = useTerrain((s) => ownsHammer(s.inventory))
  const ownsCharges = useTerrain((s) => s.inventory.charges !== undefined || s.inventory.chargesPlus !== undefined)
  const pod = useTerrain((s) => isPod(s.inventory.hotbar[s.inventory.slot]))
  const ownsPod = useTerrain((s) => ownsPodOf(s.inventory))
  // The Genesis shard in hand (HeldGenesis.tsx): mounted from the first time you own one this visit, only hidden for
  // another slot (or the last one placed), so its canvas is not made again on every pass of the wheel; it lets its
  // canvas go after a while hidden (scene/canvasKeep.ts). After HeldBlock, which draws its glow (the halo and the
  // edges' tint, added light): drawn before the block, the halo stays behind it, as with the carried cube.
  const ownsNow = useTerrain((s) => (s.inventory.counts[GOLD_BLOCK_ID] ?? 0) > 0)
  const [ownsGenesis, setOwnsGenesis] = useState(ownsNow)
  useEffect(() => { if (ownsNow) setOwnsGenesis(true) }, [ownsNow])
  const genesis = useTerrain((s) => genesisInHand(s.inventory))
  // A ship in the chosen slot holds nothing in the hand; seated, its cockpit is drawn over the scene (ShipCockpit.tsx).
  const ship = useTerrain((s) => isShip(s.inventory.hotbar[s.inventory.slot]))
  // A Voidsiren of your own, or one lent for the visit.
  const siren = useTerrain((s) => s.inventory.voidsiren === 'made') || voidsirenLent()
  // The Aurora in hand (HeldAurora.tsx) reads its own slot, as a flare does; its model is read when first chosen.
  // A crafted material in hand (HeldCraft.tsx), from the first one held this visit.
  const craft = useTerrain((s) => craftInHand(s.inventory))
  return active ? <><ShipCockpit />{owns && <HeldCompiler shown={compiler} />}{ownsHammerNow && <HeldHammer shown={hammer} />}{ownsCharges && <HeldCharge shown={charge} />}{ownsPod && <HeldLaunchPanel shown={pod} />}{!charge && !compiler && !hammer && !pod && !ship && <HeldBlock />}{ownsGenesis && <HeldGenesis shown={genesis} />}<HeldCraft id={craft} /><HeldFlare /><HeldAurora /><HeldMarkerSized /><HeldShard />{siren && <VoidsirenHand covered={covered} />}<TerrainScreen covered={covered} /></> : null
}

/** A press held longer than this is not a tap: it does not mine. */
const LONG_MS = LONG_PRESS_MS

/** PLACE, E or a right click: what is in hand goes where you look (`at` the pointer, for a free mouse); the Voidsiren is opened to be played. */
function placeInHand(at: { x: number; y: number } | null = null): void {
  const { hotbar, slot } = useTerrain.getState().inventory
  if (isVoidsiren(hotbar[slot])) raiseVoidsiren()
  else terrainInput.action = { kind: 'place', at }
}

/** Whether an event is on the cyberspace scene's canvas (not the compass's, not a HUD's). */
function onScene(e: Event): HTMLCanvasElement | null {
  const t = e.target as HTMLElement | null
  // The main scene's canvas only (scene/Scene.tsx marks it): a tap on any other canvas, such as a blueprint's drawing in
  // a menu or the examine sheet, never mines the block that happens to lie at that point of the view behind it (owner,
  // 2026-11-28: "a block is missing and I feel like it's getting toggled when I'm going to menus").
  if (!t || t.tagName !== 'CANVAS' || t.dataset?.scene !== SCENE_CANVAS || t.closest('.compass-3d, .benchorb, .orbsquare')) return null
  return t as HTMLCanvasElement
}

/**
 * The mouse captured for looking (owner, 2026-11-24: "Can we capture the
 * mouse when we enter terrain mode for proper mouse looking?"), shared with
 * WALK (hooks/useMouseLock.ts): on a desktop pointer only, never on touch.
 * Entering TERRAIN asks for the lock on the scene's canvas; Esc frees it;
 * a click on the scene takes it again; leaving TERRAIN frees it. The bag, a
 * card, a menu or a panel opening keeps it, and the yellow triangle works
 * them (hooks/virtualCursor.ts). A refused lock is no harm: the mouse drags
 * to look as in WALK.
 */
export { canLockMouse, escFreedMouse, mouseLocked } from '../hooks/useMouseLock'

/** Capture the mouse for TERRAIN's visit; returns what lets it go. */
/**
 * Whether TERRAIN leaves the mouse free now: the cards of a placement up over MAIN (store/mainPlace.ts), whose mouse
 * it is; looking back along your chain from MAIN too (store/mainHistory.ts), where it is free for the CHAIN chip and
 * the scene's drag. The bag is not here: it keeps the mouse captured, worked by the triangle (terrainMouseLock).
 */
export function terrainMouseBusy(): boolean {
  return mainPlacing() || inMainHistory() || voidsirenPlaying()
}

export function terrainMouseLock(): () => void {
  return claimMouseLock({
    // The bag keeps the mouse captured, worked by the triangle (hooks/virtualCursor.ts).
    card: () => useTerrain.getState().sheet,
    busy: terrainMouseBusy,
    onLocked: (first) => { if (first) useTerrain.getState().say(LOCKED_HINT) },
  })
}

/**
 * Whether a click with the mouse captured would take a block: one under the cross, in reach (the reach a click's mine
 * asks, store/useTerrain.ts mine).
 */
export function blockToTake(): boolean {
  const s = terrainSession
  const hit = terrainCursor.hit
  return !!s && !!hit && cellInReach(s, hit.cell)
}

/**
 * Whether the left button held now is LAUNCH (owner, 2026-12-17: "holding left mouse button should act like F to
 * activate the launch"): the mouse captured, the swarm pod the chosen slot, no block under the cross to take, no prize
 * toy there (the click picks it: scene/toySpots.ts crossToy, the press's own pick), and no modifier held. Otherwise the click does
 * what it always has.
 */
export function clickLaunches(e: Pick<MouseEvent, 'button' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>): boolean {
  if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return false
  return podInHand() && !blockToTake() && crossToy() === null
}

/**
 * The scene's pointer in TERRAIN, heard on `on` (the window, in capture)
 * alongside WALK's, which still looks on a drag: a tap or a click mines at
 * the point, the mouse's second button places, the mouse resting aims the
 * cursor (owner: "Tap to mine, place with a button"). With the mouse captured
 * and the swarm pod in hand, the left button held with no block to take is
 * LAUNCH, as F is (clickLaunches): let go, or the mouse let go of, and it
 * ends, as F's let-go does. A tap never folds the controls here (usePad
 * takeSceneTaps). Returns what stops it.
 */
export function terrainPointer(on: EventTarget): () => void {
  let press: { id: number; x: number; y: number; moved: number; t: number; canvas: HTMLCanvasElement } | null = null
  /**
   * The left button holding LAUNCH (clickLaunches), until it is let go of, or the launch ends some other way (F let
   * go, another slot chosen, the window left): then a later release of the button ends nothing someone else started.
   */
  let launching = false
  const stopLaunch = (): void => { if (!launching) return; launching = false; cancelSmashHold() }
  const unwatch = useSwarm.subscribe((st) => { if (st.phase === 'idle') launching = false })
  /** The left button up in a mouse event (`buttons`, which a release of either button, or a move, carries). */
  const leftUp = (e: PointerEvent): boolean => e.pointerType === 'mouse' && ((e.buttons ?? 0) & 1) === 0
  const ndc = (c: HTMLCanvasElement, x: number, y: number): { x: number; y: number } => {
    const r = c.getBoundingClientRect()
    return { x: ((x - r.left) / r.width) * 2 - 1, y: -(((y - r.top) / r.height) * 2 - 1) }
  }
  const end = (): void => { press = null }
  const down = (ev: Event): void => {
    const e = ev as PointerEvent
    terrainInput.swallowTap = false
    const c = onScene(e)
    // The triangle up over a card: a press is the card's, never a mine or a place (hooks/virtualCursor.ts).
    if (!c || useTerrain.getState().sheet || virtualCursorOn()) return
    // Looking back along your chain from MAIN (store/mainHistory.ts): the scene is the past, and nothing is mined or
    // placed there, nor is the mouse taken. A drag looks round it and a tap on a shard opens it, as anywhere else.
    if (inMainHistory()) return
    // Behind you in VIEW the tools rest: a press on the scene is a tap on what is there, or the drag that lets go of you
    // (scene/Scene.tsx). With the mouse free a click only captures it again, as in GO.
    if (following()) { if (e.pointerType === 'mouse' && lockWanted() && !mouseLocked()) terrainInput.swallowTap = true; return }
    // The wheel pressed (owner: "clicking the mouse wheel should toggle off/on air placement"), captured or not: the number
    // under PLACE flips, and where it is hidden (no ghost belongs) a short word says so. Scrolling is a wheel event, not this.
    if (e.pointerType === 'mouse' && e.button === 1) {
      e.preventDefault()
      const on = toggleAirPlacing()
      if (useAirPlace.getState().ghost === 'off') useTerrain.getState().say(on ? 'AIR PLACEMENT ON' : 'AIR PLACEMENT OFF')
      return
    }
    // The cards up over MAIN (store/mainPlace.ts): a tap or a click of either button on the scene does nothing (review of
    // #1135: a tap mined, and in LIVE a mine publishes), nor opens a shard under it, nor takes the mouse back from the
    // cards. E and the cards' own button place.
    if (mainPlacing()) { terrainInput.swallowTap = true; return }
    // The Voidsiren being played has the screen (store/useVoidsiren.ts): no press is the scene's.
    if (voidsirenPlaying()) { terrainInput.swallowTap = true; return }
    // The camera still on its way back into your eye from VIEW: a press mines and places nothing (store/followView.ts toolsRest).
    const rests = toolsRest()
    // The mouse captured (terrainMouseLock): a click mines and a right click places at the cross.
    if (e.pointerType === 'mouse' && mouseLocked()) {
      if (rests) return
      // The swarm pod in hand and no block to take: held, the left button is F (smashRun.ts holdSmash: LAUNCH).
      // Not a tap: nothing under the cross opens (a shard's card) as it fires.
      // Its own only if it started one (not one F already holds).
      if (clickLaunches(e)) {
        terrainInput.swallowTap = true
        const was = useSwarm.getState().phase
        holdSmash()
        launching = was === 'idle' && useSwarm.getState().phase !== 'idle'
        return
      }
      if (e.button === 0) terrainInput.action = { kind: 'mine', at: null }
      else if (e.button === 2) placeInHand()
      return
    }
    // Freed with Esc: a click on the scene captures the mouse again, and does nothing else.
    // R3F hears the same press below the window: it is swallowed there, so no shard under the pointer opens (scene/TapOccluder.tsx).
    if (e.pointerType === 'mouse' && e.button === 0 && lockWanted() && !mouseLocked()) { terrainInput.swallowTap = true; recapture(c); return }
    if (rests) return
    if (e.pointerType === 'mouse' && e.button === 2) { placeInHand(ndc(c, e.clientX, e.clientY)); return }
    if (e.pointerType === 'mouse' && e.button !== 0) return
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, t: performance.now(), canvas: c }
  }
  const move = (ev: Event): void => {
    const e = ev as PointerEvent
    // The left button let go while the other is still down: no pointerup for it (one comes only for the last button),
    // only this move without it. LAUNCH ends.
    if (launching && leftUp(e)) stopLaunch()
    // Captured, the mouse looks (hooks/useMouseLock.ts, as a drag does in WALK), and the cross aims.
    if (e.pointerType === 'mouse' && mouseLocked()) { terrainInput.hover = null; return }
    const c = onScene(e)
    if (e.pointerType === 'mouse') terrainInput.hover = c ? ndc(c, e.clientX, e.clientY) : null
    if (!press || press.id !== e.pointerId) return
    press.moved += Math.abs(e.movementX ?? 0) + Math.abs(e.movementY ?? 0)
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) press.moved = TAP_SLOP + 1
  }
  const up = (ev: Event): void => {
    const e = ev as PointerEvent
    // Let go anywhere (on the scene or not): LAUNCH ends, as F's let-go ends it; also when this release is another
    // button's, the left one let go before it (`buttons` no longer has it).
    if (launching && leftUp(e)) { stopLaunch(); if (e.button === 0) return }
    const p = press
    if (!p || p.id !== e.pointerId) return
    if (p.moved <= TAP_SLOP && performance.now() - p.t < LONG_MS && !mainPlacing()) terrainInput.action = { kind: 'mine', at: ndc(p.canvas, p.x, p.y) }
    end()
  }
  const cancel = (): void => { stopLaunch(); end() }
  // The mouse let go of (Esc, another window): LAUNCH ends with it. Heard through useMouseLock's own record of the
  // capture (hooks/useMouseLock.ts), which alone listens to the browser for it.
  const unwatchLock = useMouseLock.subscribe((st, was) => { if (was.locked && !st.locked) stopLaunch() })
  const menu = (e: Event): void => { if (onScene(e)) e.preventDefault() }
  // The wheel's press starts the browser's autoscroll on mousedown: stopped there.
  const mid = (ev: Event): void => { if ((ev as MouseEvent).button === 1 && onScene(ev)) ev.preventDefault() }
  on.addEventListener('mousedown', mid, true)
  on.addEventListener('auxclick', mid, true)
  on.addEventListener('pointerdown', down, true)
  on.addEventListener('pointermove', move, true)
  on.addEventListener('pointerup', up, true)
  on.addEventListener('pointercancel', cancel, true)
  on.addEventListener('contextmenu', menu, true)
  return () => {
    end()
    stopLaunch()
    unwatch()
    unwatchLock()
    // Leaving TERRAIN never leaves a press swallowed.
    terrainInput.swallowTap = false
    on.removeEventListener('mousedown', mid, true)
    on.removeEventListener('auxclick', mid, true)
    on.removeEventListener('pointerdown', down, true)
    on.removeEventListener('pointermove', move, true)
    on.removeEventListener('pointerup', up, true)
    on.removeEventListener('pointercancel', cancel, true)
    on.removeEventListener('contextmenu', menu, true)
  }
}

/**
 * Survey the chunk `key`, or say there is none to survey. Returns whether the
 * survey took the chunk: store/useTerrain.ts survey checks the chunk before
 * its first wait and marks it `surveying` only when it goes ahead (past the
 * edge, out of reach, already yours or under way, it says why or does nothing).
 */
export function surveyChunk(key: string | null): boolean {
  const st = useTerrain.getState()
  if (!key) { st.say('Everything here is surveyed.'); return false }
  const before = st.surveying.includes(key)
  const done = Promise.resolve(st.survey(key))
  const taken = !before && useTerrain.getState().surveying.includes(key)
  // The survey done, its card opens by itself, once (surveyCardState.ts): not after a failure, nor once TERRAIN has closed.
  if (taken) {
    void done.then(() => {
      const s = terrainSession
      if (useTerrain.getState().active && s?.surveyedKeys.has(key) && s.world.slotByKey(key)?.blocks) autoOpenSurveyCard(key)
    })
  }
  return taken
}

/**
 * Develop the chunk `key` (DECK-0009 §3.10a). Returns whether the develop
 * took the chunk, as surveyChunk does: store/useTerrain.ts develop asks the
 * offer again before its first wait and marks it `surveying` only when it
 * goes ahead. No card opens: the plot is there to build on.
 */
export function developChunk(key: string | null, taken?: () => void): boolean {
  const st = useTerrain.getState()
  if (!key) return false
  const before = st.surveying.includes(key)
  void st.develop(key, taken)
  return !before && useTerrain.getState().surveying.includes(key)
}

/**
 * Whether DEVELOP is offered on a SURVEY hold of `key`: where the offer rule
 * allows it (store/useTerrain.ts developOffered), and never during a tour
 * run, which teaches SURVEY alone and must not be turned aside by a button
 * it never mentions.
 */
export function developHere(key: string | null): boolean {
  return !useTutorial.getState().active && developOffered(key)
}

/**
 * Start the 5 second hold that surveys when it completes (surveyHold.ts), on
 * the chunk SURVEY offers as it starts: that chunk is lit while it is held
 * (scene/SurveyGlow.tsx) and is the one surveyed, whatever the look does meanwhile.
 * Where DEVELOP is offered on it (store/useTerrain.ts developOffered), the
 * hold can switch to DEVELOP's 10 seconds (switchSurveyHold); complete, it
 * develops the chunk instead, and the flash is the bright one.
 */
export function holdSurvey(): void {
  if (toolsRest()) return
  if (useSurveyHold.getState().since !== null) return
  const key = surveyTarget()
  // Drawn from the device's copy alone: SURVEY waits for the relay's answer (store/useTerrain.ts surveyWaits), no hold.
  if (surveyWaits(key)) { useTerrain.getState().say(SURVEY_WAITS); return }
  // A hold that began as CARD is over when it completes: its press goes with it, so the next tap on CARD opens the card (review of #956).
  const endCard = (): void => { if (cardPress?.surveying) cardPress = null }
  // The glow flashes only once the claim has taken the chunk, never over one it turned down.
  startSurveyHold((k) => {
    endCard()
    if (surveyChunk(k) && k) flashSurvey(k)
  }, performance.now(), key, developHere(key) ? (k) => {
    endCard()
    // The bright flash only once the develop has asked the offer again and goes ahead, never over one it turned down.
    if (k) developChunk(k, () => flashSurvey(k, performance.now(), true))
  } : null)
}

/** How far outside SURVEY and DEVELOP a finger may stray, CSS pixels, and still hold them. */
export const FINGER_SLOP = 14
/** How far into a button a finger must be, as a share of its height past the edge it came over, before the hold becomes that button's. */
export const FINGER_DEPTH = 0.3

/** A button's box on screen, as getBoundingClientRect gives it. */
type Box4 = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

/**
 * Which hold a finger at (x, y) asks for, the hold being `now` (owner,
 * 2026-11-28: "sliding your finger up switches the DEVELOP button to be
 * active"): with DEVELOP up over SURVEY, anywhere in their column (a little
 * either side) from DEVELOP's top to SURVEY's bottom keeps one or the other.
 * It becomes DEVELOP only once the finger is well inside DEVELOP (at least
 * FINGER_DEPTH of its height above its bottom edge), so a thumb rolling on
 * SURVEY never develops by accident; and it goes back to SURVEY only once
 * the finger is as far inside SURVEY. Anywhere between keeps the hold as it
 * is. Without DEVELOP, SURVEY's box (and a little round it). Anywhere else
 * is 'off': the finger slid away, and the hold is cancelled.
 */
export function fingerZone(x: number, y: number, survey: Box4, develop: Box4 | null, now: 'survey' | 'develop' = 'survey', slop: number = FINGER_SLOP): 'survey' | 'develop' | 'off' {
  if (develop) {
    const left = Math.min(survey.left, develop.left) - slop
    const right = Math.max(survey.right, develop.right) + slop
    if (x < left || x > right || y < develop.top - slop || y > survey.bottom + slop) return 'off'
    if (y <= develop.bottom - FINGER_DEPTH * (develop.bottom - develop.top)) return 'develop'
    if (y >= survey.top + FINGER_DEPTH * (survey.bottom - survey.top)) return 'survey'
    return now
  }
  return x >= survey.left - slop && x <= survey.right + slop && y >= survey.top - slop && y <= survey.bottom + slop ? 'survey' : 'off'
}

/** The last move's zone (surveyZone), kept for the other listener that hears the same move. */
let zoneOf: { e: object; zone: 'survey' | 'develop' | 'off' | null } | null = null

/**
 * Where a finger at this move (`e`) is over SURVEY (`surveyEl`) and DEVELOP,
 * as fingerZone reads it for the hold as it is now; null while no hold
 * DEVELOP is offered on runs (only such a hold is followed past SURVEY's
 * box). Worked out once per move: followFinger and surveyFinger both ask.
 */
export function surveyZone(e: { clientX: number; clientY: number }, surveyEl: HTMLElement): 'survey' | 'develop' | 'off' | null {
  if (zoneOf?.e === e) return zoneOf.zone
  const st = useSurveyHold.getState()
  let zone: 'survey' | 'develop' | 'off' | null = null
  if (st.since !== null && st.offer) {
    const dev = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.terrain-act--develop') : null
    zone = fingerZone(e.clientX, e.clientY, surveyEl.getBoundingClientRect(), dev ? dev.getBoundingClientRect() : null, st.mode)
  }
  zoneOf = { e, zone }
  return zone
}

/**
 * The finger that pressed SURVEY (or CARD) drags to look until it lifts
 * (holdLook.ts; owner, 2026-12-17). Its lift ends the hold as SURVEY's own
 * lift does, and a cancel as SURVEY's cancel. While DEVELOP is offered, a
 * finger that has not begun to look chooses in their column as ever: sliding
 * up and down switches between them (followFinger), turning nothing. Once it
 * has left the column and looks, it only looks, and the hold stays the one it
 * was (owner: "I'm still counted as holding that button"). A CARD press whose
 * finger dragged past HOLD_LOOK_DRAG_PX opens no card as it lifts
 * (lookedCard): it was a drag, not a tap; a sloppy tap still opens it.
 * Called before the press starts its hold, so a missed lift's hold ends first.
 * A mouse is left alone.
 */
export function surveyFinger(press: HoldLookPress, surveyEl: HTMLElement): boolean {
  return holdLook(press, surveyEl, {
    up: () => { stopFinger(); if (!releaseCard()) cancelSurveyHold() },
    cancel: () => { stopFinger(); abandonCard(); cancelSurveyHold() },
    choosing: (e) => { const z = surveyZone(e, surveyEl); return z === 'survey' || z === 'develop' },
    looked: lookedCard,
  })
}

/** The finger that pressed SURVEY, followed over the whole window while DEVELOP is offered (followFinger), or null. */
let finger: { id: number; stop: () => void } | null = null

/** Stop following the finger on SURVEY. */
export function stopFinger(): void {
  const f = finger
  finger = null
  f?.stop()
}

/**
 * Follow the finger that pressed SURVEY (`id`) wherever it slides, while its
 * hold runs: over DEVELOP the hold is DEVELOP's, back over SURVEY it is
 * SURVEY's (each switch starts the timer again: surveyHold.ts
 * switchSurveyHold), off both it is cancelled; lifted, it ends (cancelled
 * unless complete), and a tap on CARD opens the card as ever. `surveyEl` is
 * SURVEY's button; DEVELOP's is found by its class while it shows.
 */
export function followFinger(id: number, surveyEl: HTMLElement, keep: boolean = false): void {
  stopFinger()
  const move = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerId !== id) return
    const zone = surveyZone(e, surveyEl)
    if (zone === null) return
    // A finger (`keep`, holdLook.ts) that has begun to look only looks: the hold stays the one it was, wherever it goes.
    if (keep && holdLookLooking(id)) return
    // Off both: a mouse cancels; a finger holds on, and looks from here, until it lifts.
    if (zone === 'off') { if (keep) return; stopFinger(); abandonCard(); cancelSurveyHold(); return }
    switchSurveyHold(zone)
  }
  const up = (ev: Event): void => {
    if ((ev as PointerEvent).pointerId !== id) return
    stopFinger()
    if (!releaseCard()) cancelSurveyHold()
  }
  const cancel = (ev: Event): void => {
    if ((ev as PointerEvent).pointerId !== id) return
    stopFinger()
    abandonCard()
    cancelSurveyHold()
  }
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', cancel, true)
  finger = {
    id,
    stop: () => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', cancel, true)
    },
  }
}

/**
 * CARD, in SURVEY's slot while you stand in a surveyed chunk (owner,
 * 2026-11-27: "Inside the already-surveyed region, the survey button should
 * change to Card and pressing it shows the card"). A tap (or G) opens the
 * card at once as it lifts. Held past a tap (LONG_PRESS_MS) while a chunk
 * ahead the way you look is open to survey, it becomes SURVEY's 5 second
 * hold for that chunk, ring, glow and all, so surveying onward from your own
 * ground still works; let go before the end and nothing is surveyed.
 */
let cardPress: { timer: ReturnType<typeof setTimeout> | null; surveying: boolean; looked?: boolean } | null = null

/** CARD pressed (the button, or G). */
export function pressCard(now: number = performance.now()): void {
  // A press left over (its lift landed elsewhere, on a card that opened over the button) never swallows this one.
  abandonCard()
  const press: { timer: ReturnType<typeof setTimeout> | null; surveying: boolean } = { timer: null, surveying: false }
  press.timer = setTimeout(() => {
    press.timer = null
    if (cardPress !== press || !surveyTarget()) return
    // Carried across into another chunk while held (a walk out of the chunk you were digging): it never surveys there (chunkStay.ts).
    if (carriedAcross(now)) return
    press.surveying = true
    holdSurvey()
  }, LONG_PRESS_MS)
  cardPress = press
}

/** CARD let go: a tap opens the card; a hold that turned into SURVEY's ends it (cancelled unless complete). True when a CARD press was under way. */
export function releaseCard(): boolean {
  const press = cardPress
  if (!press) return false
  cardPress = null
  if (press.timer !== null) clearTimeout(press.timer)
  if (press.surveying) { cancelSurveyHold(); return true }
  // The finger dragged to look (surveyFinger): no tap, no card.
  if (press.looked) return true
  const key = cardChunkHere()
  if (key) openSurveyCard(key)
  return true
}

/** The finger on CARD has turned the view: its lift opens no card; held on, it still becomes SURVEY's hold. */
export function lookedCard(): void {
  if (cardPress) cardPress.looked = true
}

/** A finger sliding off CARD (with a mouse), a lost focus or the fold: nothing opens and a survey hold it started is cancelled. */
export function abandonCard(): void {
  const press = cardPress
  if (!press) return
  cardPress = null
  if (press.timer !== null) clearTimeout(press.timer)
  if (press.surveying) cancelSurveyHold()
}

/** The RECORD strip's BACK: recording ends, the blueprint tool opens again, and TERRAIN is left. */
export function recordBack(): void {
  useBlueprintTool.getState().set({ capturing: false, open: true })
  leaveTerrain()
}

/** T or Esc leaving TERRAIN: BACK to the blueprint tool while recording one (the strip prints T), else back to the mode you came from. */
function leaveOrBack(): void {
  if (useBlueprintTool.getState().capturing) { recordBack(); return }
  // Behind you in VIEW, Esc is the way back to first person, as from any VIEW.
  if (useFollowView.getState().on) { closeFollow(); return }
  // MAIN, past the tour (owner, 2026-12-03: only MAIN and VIEW): nothing to leave for. T and Escape change nothing and
  // MAIN stays (T is to open SAVED). The teaching list keeps TERRAIN's way back.
  if (customModesApply()) return
  leaveTerrain()
}

// Into MAIN's history (store/mainHistory.ts): a SMASH hold, the smash confirm, a SURVEY or DEVELOP hold and a CARD press
// begun at your head let go, so none of them finishes, and publishes, while you look back.
let lookedBack = false
useCyberspace.subscribe(() => {
  const now = inMainHistory()
  if (now && !lookedBack) dropHolds()
  lookedBack = now
})
function dropHolds(): void { stopFinger(); abandonCard(); cancelSurveyHold(); cancelSmashHold(); dropSmashAsk() }
// VIEW opened behind you: the tools rest, so what they were holding is let go the same way.
// A blueprint being recorded ends, as VIEW has always ended it: its RECORD is at the cross.
useFollowView.subscribe((s, was) => {
  if (!s.on || was.on) return
  dropHolds()
  terrainInput.action = null
  if (useBlueprintTool.getState().capturing) useBlueprintTool.getState().set({ capturing: false })
})

/**
 * TERRAIN's keys that act on the blocks where you stand: in MAIN's history each comes back to the latest instead
 * (store/mainHistory.ts). F is SMASH (owner, 2026-12-15), and comes back as the SMASH button does.
 */
/** TERRAIN's tool keys that do nothing while the tools rest (store/followView.ts toolsRest): SMASH, PLACE, a mine. SURVEY's G keeps what else it does. */
const RESTING_CODES = new Set(['KeyF', 'KeyE', 'KeyQ'])
const HISTORY_BACK_CODES = new Set(['KeyF', 'KeyG', 'KeyQ', 'KeyE'])

/**
 * TERRAIN's own keys, heard on `on` (the window, in capture) ahead of the rest:
 * the tools, K (the prize strip's TAKE ALL, while it shows), J (CHUNK LOCK's
 * UNLOCK, while STAY IN THIS CHUNK is on), Y (the OPEN chip's shard, with the mouse captured too), T and Esc (BACK to
 * the blueprint tool while one is being recorded, as the RECORD strip's BACK; past the tour T is
 * left to the rest and Esc stays in MAIN, leaveOrBack);
 * G is a hold (surveyHold.ts), its repeats ignored and its
 * release before the end a cancel. With the FIELD SURVEY card open, G closes it
 * (owner, 2026-12-01: "I want G to close the Field Survey if it's open"): the
 * tap that opened it closes it, and nothing is surveyed behind it; closing, it
 * takes the mouse back with no click (owner, 2026-12-03), as I closing the bag
 * and the chord closing SAVED CHUNKS do. H is not TERRAIN's: it goes to HOP, as everywhere
 * (hooks/useKeyboard.ts). Returns what stops them.
 *
 * G + Space opens SAVED CHUNKS, or closes it when it is open (owner,
 * 2026-12-01: "G + Spacebar should open the Saved Chunks modal"). G held,
 * then Space: the Space is never a jump, and what that G began (its CARD
 * press, the survey hold it started) is undone as if it was never pressed,
 * its lift doing nothing; a survey already under way goes on. Space, then G
 * within CHORD_MS while Space is still down, is the same chord: that G
 * never surveys (the jump the Space made has happened). With SAVED CHUNKS
 * open, G only waits for its Space and never surveys behind the modal.
 */
export function terrainKeys(on: EventTarget): () => void {
  // The chord's state: G down and not yet up; this G's lift is to do nothing; a survey hold was under way before this G; Space down, and when.
  let gHeld = false
  let gQuiet = false
  let gHoldBefore = false
  let spaceHeld = false
  let spaceAt = -Infinity
  /** G + Space: SAVED CHUNKS opens or closes; with `undo`, what this G began is undone (its CARD press, a survey hold it started). */
  const chord = (undo: boolean): void => {
    gQuiet = true
    if (undo) { abandonCard(); if (!gHoldBefore) cancelSurveyHold() }
    // Closing, the chord takes the mouse back too, as G closing the survey card does.
    if (useSavedChunksUi.getState().open) closeAndRecapture(closeSavedChunks)
    else toggleSavedChunks()
  }
  const down = (ev: Event): void => {
    // The workshop open over TERRAIN, or a game: none of TERRAIN's keys (the bench keeps R, F, Q, E, G and 1 to 6, its
    // own Esc closes it; a game answers its own keys, game/GameView.tsx). Nothing starts behind them.
    if (useWorkshop.getState().open || useGame.getState().session) return
    const e = ev as KeyboardEvent
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const target = e.target as HTMLElement | null
    if (target?.closest?.('input, textarea, [contenteditable="true"]')) return
    const st = useTerrain.getState()
    const take = (): void => { e.preventDefault(); e.stopImmediatePropagation() }
    // Esc with a bag tile up puts it down, and only that: the bag stays open (terrain/bagDrag.ts).
    if (e.code === 'Escape' && escapeBagDrag()) { take(); return }
    // Esc with a seat's menu open (HARDPOINT's) folds it, and only that: never TERRAIN left (store/useSeatWeapon.ts).
    if (e.code === 'Escape' && escapeSeatMenu()) { take(); return }
    if (e.code === 'Escape') { if (mouseLocked() || escFreedMouse()) { take(); return } if (st.sheet) { take(); if (!closeCrewLayer() && !escapeTop()) closeBagByHand() } else if (crewChipAsking()) { /* the Crew chip's Esc dismisses it (TerrainCrew.tsx), never leaves TERRAIN */ } else if (topEscape() === null && !document.querySelector('[aria-modal="true"]')) { take(); leaveOrBack() } return }
    // Past the tour T is no TERRAIN key (it is to open SAVED, hooks/useKeyboard.ts): left to the rest unless a blueprint is recording.
    if (e.code === 'KeyT') { if (customModesApply() && !useBlueprintTool.getState().capturing) return; take(); if (!e.repeat) leaveOrBack(); return }
    // I opens the bag and frees the mouse for it; I closing it takes the mouse back (hooks/useMouseLock.ts closeAndRecapture).
    if (e.code === 'KeyI') { take(); if (!e.repeat) { if (st.sheet) closeAndRecapture(closeBagByHand); else st.setSheet(true) } return }
    // B with the bag open, past the tour: MAKE shown, or the bag closed from MAKE, the mouse taken back as I does
    // (terrain/openBag.ts buildKey). Not under a window opened over the bag (a composer): B is that window's to ignore.
    if (e.code === 'KeyB' && st.sheet && customModesApply()) { take(); if (!e.repeat && !overBag()) buildKey(); return }
    // J: UNLOCK on the CHUNK LOCK chip, while STAY IN THIS CHUNK is on (chunkStay.ts unlockByKey); heard with the mouse
    // captured, where the chip's button cannot be pressed, and with the bag open. With the lock off it is left alone.
    if (e.code === UNLOCK_CODE && unlockByKey(e.repeat)) { take(); return }
    // Y (hud/shardOffer.ts SHARD_OFFER_CODE): the shard a click offered opens, with the mouse captured too, where the
    // OPEN chip cannot be clicked (hud/ShardOfferChip.tsx openOfferByKey). Nothing offered, or under a card, it is left alone.
    // Past the tour only: on the teaching list Y is still WALK's (store/padMode.ts MODE_HOTKEYS).
    // With no shard offered and a NEW BLUEPRINT chip up, that blueprint opens in the bag (hud/BlueprintUnlockChip.tsx
    // openOfferedByKey: the shard first).
    if (isShardOfferKey(e.code) && customModesApply() && openOfferedByKey(e.repeat)) { take(); return }
    if (st.sheet) return
    // Looking back along your chain from MAIN (store/mainHistory.ts): F (SMASH), G (SURVEY), Q and E come back to the
    // latest, and only that. The next press acts, at your head. G with the survey card open is the card's (it closes,
    // below), never a way back.
    const cardsG = e.code === 'KeyG' && surveyCardUp()
    if (HISTORY_BACK_CODES.has(e.code) && !cardsG && inMainHistory()) { take(); if (!e.repeat) backToLatest(); return }
    const slot = slotKey(e.code)
    if (slot !== null) { take(); if (!e.repeat) tapSlot(slot, following()); return }
    // K: the prize strip's TAKE ALL, while it shows (PrizePanel.tsx takeAllByKey); otherwise left alone.
    if (e.code === TAKE_ALL_CODE && !e.repeat && !following() && takeAllByKey()) { take(); return }
    // Space with G held: SAVED CHUNKS, never a jump (its repeats taken too). Otherwise noted, and left to WALK's jump.
    if (e.code === 'Space') {
      if (gHeld) { take(); if (!e.repeat) chord(true); return }
      if (!e.repeat) { spaceHeld = true; spaceAt = performance.now() }
    }
    // A seat's hold keys (its kind's seatKeys, store/seatKeys.ts): held, the hold's menu opens with it lit and it works;
    // let go, the menu folds. In a ship SMASH (F), MINE (Q), SURVEY (G) and PLACE (E) otherwise do nothing: taken, so
    // nothing else answers them either.
    const seated = useShip.getState().seated
    if (seated) {
      // ULTRASURVEY's report key, in a seat whose kind has one (ShipKind ultrasurvey reportKey; owner, 2026-12-29): the
      // report for the chunks round you, from the surveys known; with it up, it closes. Out of such a seat it is HOP's H.
      if (seated.ultrasurvey?.reportKey === e.code) {
        take()
        if (!e.repeat) { if (reportShown()) closeAndRecapture(closeSurveyCard); else openReportHere() }
        return
      }
      // A card or the report up: ULTRASURVEY's key closes it, as G closes the card on foot, and charges nothing.
      if (surveyCardUp() && seatHoldOfKey(seated, e.code) === 'ultrasurvey') { take(); if (!e.repeat) closeAndRecapture(closeSurveyCard); return }
      if (pressSeatKey(e.code, e.repeat)) { take(); return }
      if (e.code === 'KeyF' || e.code === 'KeyQ' || e.code === 'KeyG' || e.code === 'KeyE') { take(); return }
    }
    // Behind you in VIEW the tools' keys rest; the arrows and Q are VIEW's own, on a cursor and a zoom that leave you.
    if (following()) {
      const arrow = VIEW_ARROW_KEYS[e.code]
      // In a ship the arrows are the throttle's (hooks/useKeyboard.ts), and Q rests (above).
      if ((arrow || e.code === 'KeyQ') && !useShip.getState().seated) {
        take()
        letGo(() => { if (arrow) stepCursor(arrow); else useCyberspace.getState().adjustScale(1) })
        return
      }
    }
    // And while the camera is on its way back into your eye, Q with them.
    const rests = toolsRest()
    if (rests && RESTING_CODES.has(e.code)) { take(); return }
    if (e.code === 'KeyG') {
      take()
      // Repeats (G held on) do nothing, whatever it began.
      if (e.repeat) return
      gHeld = true
      gQuiet = false
      // Space a moment ago and still down: the chord the other way round. This G begins nothing.
      if (spaceHeld && performance.now() - spaceAt <= CHORD_MS) { chord(false); return }
      // SAVED CHUNKS open: G waits for its Space, and never surveys or opens a card behind the modal.
      if (useSavedChunksUi.getState().open) { gQuiet = true; return }
      // The card open: G closes it, and takes the mouse back with no click (owner, 2026-12-03; hooks/useMouseLock.ts closeAndRecapture).
      if (surveyCardUp()) { closeAndRecapture(closeSurveyCard); return }
      // From behind you G is only the card's and the chord's: no card opens and nothing is surveyed.
      if (rests) { gQuiet = true; return }
      gHoldBefore = useSurveyHold.getState().since !== null
      if (cardChunkHere() && st.surveying.length === 0 && !gHoldBefore) pressCard(); else holdSurvey()
      return
    }
    // G held where DEVELOP is offered: Shift switches the hold to DEVELOP while it is down (the finger's slide up), and back on its release.
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && useSurveyHold.getState().since !== null && useSurveyHold.getState().offer && !useTutorial.getState().active) { take(); if (!e.repeat) switchSurveyHold('develop'); return }
    // F held is SMASH (owner, 2026-12-15: "F should be smash"; R's from 2026-12-12, and R is nothing now); C is WALK's
    // down (hooks/useKeyboard.ts). On the tour's TERRAIN steps too: SMASH has one key. RECORD is its button only.
    if (e.code === 'KeyF') { take(); if (!e.repeat) holdSmash(); return }
    if (e.code === 'KeyQ') { take(); if (!e.repeat) terrainInput.action = { kind: 'mine', at: null }; return }
    // With NUDGE open over the cards, E only zooms (owner, 2026-12-15: "if the nudge panel is open, E should only reduce
    // zoom, not activate PLACE"), and MAIN stays at 2^0: nothing is placed or sent (hud/PlaceNudge.tsx).
    if (e.code === 'KeyE') { take(); if (!e.repeat && !useNudge.getState().open) placeInHand() }
  }
  // G held: letting it up before the bar fills cancels the survey.
  const up = (ev: Event): void => {
    const code = (ev as KeyboardEvent).code
    // Let go in the workshop or a game: a hold begun before it opened ends quietly (no card opens, nothing is smashed),
    // and the chord forgets its keys.
    if (useWorkshop.getState().open || useGame.getState().session) {
      if (code === 'Space') spaceHeld = false
      if (code === 'KeyG') { gHeld = false; gQuiet = false; abandonCard(); cancelSurveyHold() }
      if (code === 'ShiftLeft' || code === 'ShiftRight') switchSurveyHold('survey')
      if (code === 'KeyF') cancelSmashHold(ev.timeStamp)
      releaseSeatKey(code, ev.timeStamp)
      return
    }
    if (code === 'Space') spaceHeld = false
    if (code === 'KeyG') {
      const quiet = gQuiet
      gHeld = false
      gQuiet = false
      // After the chord the lift does nothing: no card opens, and a survey already under way goes on.
      if (!quiet && !releaseCard()) cancelSurveyHold()
    }
    if (code === 'ShiftLeft' || code === 'ShiftRight') switchSurveyHold('survey')
    if (code === 'KeyF') cancelSmashHold(ev.timeStamp)
    releaseSeatKey(code, ev.timeStamp)
  }
  // The holds end, and the fingers on their buttons are forgotten (holdLook.ts): no lift may come back to this window.
  const blur = (): void => { gHeld = false; gQuiet = false; spaceHeld = false; stopFinger(); abandonCard(); cancelSurveyHold(); cancelSmashHold(); releaseSeatKeys(); releaseFire(); releaseGather(); releaseUltra(); forgetHoldLooks() }
  on.addEventListener('keydown', down, true)
  on.addEventListener('keyup', up, true)
  const win = typeof window !== 'undefined' ? window : null
  win?.addEventListener('blur', blur)
  return () => {
    on.removeEventListener('keydown', down, true)
    on.removeEventListener('keyup', up, true)
    win?.removeEventListener('blur', blur)
    stopFinger()
    abandonCard()
    cancelSurveyHold()
    cancelSmashHold()
    releaseSeatKeys()
  }
}

/**
 * A seat's HARDPOINT (owner, 2026-12-28 as WEAPON; renamed 2026-12-29, round 9: "WEAPON > HARDPOINT, use lucide
 * asterisk"; store/useSeatWeapon.ts), for a ship kind with one (shipDef.ts ShipKind weapon): in SMASH's place, PLACE's
 * slot kept empty, so nothing moves getting in or out. And under it, in SURVEY's slot (empty in a seat), its UTILITY
 * where the kind has one (ShipKind utility; store/useSeatUtility.ts).
 *
 * Each is a menu (lib/ships/splitMenu.ts): a tap turns the button into BACK in place ("the hardpoint button will turn
 * into BACK with lucide rotate-ccw-square") and its holds slide out the ways its menu gives. HARDPOINT_MENU: LAUNCH to
 * the left, FIRE down into UTILITY's slot. UTILITY_MENU: GATHER to the left, ULTRASURVEY up into HARDPOINT's slot, the
 * WORK PAD up and to the left. One open hides the other's button. BACK, Esc (hooks/useKeyboard.ts escapeSeatMenu) or a
 * tap anywhere else folds it, never while one of its holds is held. In the ship's own colours where its kind has them
 * (ShipKind seatButtons): the buttons in its main colour, the holds in its second, white words and icons on a dark plate.
 */
export function SeatWeaponTools({ holds, utility = [], theme, keys = {} }: { holds: readonly WeaponHold[]; utility?: readonly UtilityHold[]; theme?: SeatButtonTheme; keys?: Readonly<Partial<Record<SeatHold, string>>> }): JSX.Element {
  const open = useWeaponMenu((s) => s.open)
  // Folding: its holds still drawn, sliding back in (lib/ships/splitMenu.ts foldSplit), whatever closed it.
  const shown = useWeaponMenu((s) => s.open || s.folding)
  const folding = useWeaponMenu((s) => s.folding && !s.open)
  // The holds whose keys are down: lit, as pressed (store/seatKeys.ts).
  const lit = useSeatKeys((s) => s.lit)
  const keyed = (h: SeatHold): string => (lit.includes(h) ? ' is-keyed' : '')
  const fold = (on: boolean): string => (on ? ' is-folding' : '')
  const k = (h: SeatHold): string => keyLabel(keys[h])
  const hint = (h: SeatHold): string => (keys[h] ? ` (hold ${k(h)})` : '')
  const pod = useTerrain((s) => ownsPodOf(s.inventory))
  const missilesLeft = useTerrain((s) => missilesHeld(s.inventory))
  const launchPhase = useSwarm((s) => s.phase)
  const firing = useSeatGun((s) => s.since !== null)
  const lasing = usePrism((s) => s.since !== null)
  // What a hold's button reads where the kind names it (lib/ships/shipDef.ts ShipKind holdLabels: TRIARCH's CHAIN GUN).
  const labels = useShip((s) => s.seated?.holdLabels)
  const deskKeys = useShip((s) => !!s.seated?.holdKeysDesktop)
  const fireWord = labels?.fire ?? 'FIRE', fireName = labels?.fire ? `${labels.fire[0]}${labels.fire.slice(1).toLowerCase()}` : 'Fire'
  // Open, a tap anywhere but FIRE or LAUNCH folds them back (store/useSeatWeapon.ts foldWeaponOnTap): BACK too.
  useEffect(() => {
    if (!open || typeof window === 'undefined') return
    const tap = (e: Event): void => { foldWeaponOnTap(e.target) }
    window.addEventListener('pointerdown', tap, true)
    return () => window.removeEventListener('pointerdown', tap, true)
  }, [open])
  const uOpen = useUtilityMenu((s) => s.open)
  const uShown = useUtilityMenu((s) => s.open || s.folding)
  const uFolding = useUtilityMenu((s) => s.folding && !s.open)
  const gathering = useGather((s) => s.held)
  const charging = useUltra((s) => s.since !== null)
  const ultraMs = useShip((s) => s.seated?.ultrasurvey?.holdMs ?? 10_000)
  const padUp = useWorkPad((s) => s.placed !== null && s.placed.kind === useShip.getState().seated?.id)
  const padWarming = usePadHold((s) => s.since !== null)
  const padMs = usePadHold((s) => s.ms)
  // REPORT's key cap: its own seat key where the kind gives one, else ULTRASURVEY's report key (the Brawler's H).
  const reportKey = useShip((s) => s.seated?.ultrasurvey?.reportKey)
  const reportCap = keyLabel(keys.report ?? reportKey)
  // The same for UTILITY's holds (store/useSeatUtility.ts foldUtilityOnTap).
  useEffect(() => {
    if (!uOpen || typeof window === 'undefined') return
    const tap = (e: Event): void => { foldUtilityOnTap(e.target) }
    window.addEventListener('pointerdown', tap, true)
    return () => window.removeEventListener('pointerdown', tap, true)
  }, [uOpen])
  // A held hold: let go when the finger lifts, leaves (unless the hold looks round, store/holdLook.ts) or is taken away.
  const held = (start: () => void, stop: () => void, rest: () => boolean = weaponsRest) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault(); e.stopPropagation()
      if (!holdLooks(e)) try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* not captured */ }
      if (rest()) return
      holdLook(e, e.currentTarget, { up: () => stop() })
      start()
    },
    onPointerUp: () => stop(),
    onPointerLeave: (e: ReactPointerEvent<HTMLButtonElement>) => { if (!holdLookHeld(e.pointerId)) stop() },
    onPointerCancel: () => stop(),
  })
  // ULTRASURVEY's button: held, it charges as the other holds do; a tap (let go within ULTRA_TAP_MS, the finger never
  // dragged to look) opens the report for the chunks round you (owner, 2026-12-29: phones have no H).
  const ultraLooked = useRef(false)
  const ultraUp = (): void => { if (releaseUltra() && !ultraLooked.current) { closeUtilityMenu(); openReportHere() } }
  const ultraHeld = {
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault(); e.stopPropagation()
      if (!holdLooks(e)) try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* not captured */ }
      if (weaponsRest()) return
      ultraLooked.current = false
      holdLook(e, e.currentTarget, { up: ultraUp, looked: () => { ultraLooked.current = true }, cancel: () => { releaseUltra() } })
      holdUltra()
    },
    onPointerUp: ultraUp,
    onPointerLeave: (e: ReactPointerEvent<HTMLButtonElement>) => { if (!holdLookHeld(e.pointerId)) releaseUltra() },
    onPointerCancel: () => { releaseUltra() },
  }
  const way = (h: WeaponHold): SplitWay => splitWay(HARDPOINT_MENU, h) ?? 'down'
  const hold = (h: WeaponHold): JSX.Element | null => {
    if (!shown || !holds.includes(h)) return null
    return h === 'fire' ? (
      <button
            key="fire"
            className={`terrain-act terrain-act--split terrain-act--split-${way('fire')} terrain-act--fire${firing ? ' is-holding' : ''}${keyed('fire')}${fold(folding)}`}
            style={{ ['--hold-ms' as string]: `${GUN_SPINUP_MS}ms` }}
            {...noCallout}
            {...held(holdFire, releaseFire)}
            title={`${fireName}${hint('fire')}`}
            aria-label={labels?.fire ? `Hold to fire the ${labels.fire.toLowerCase()}${hint('fire')}` : `Hold to fire${hint('fire')}`}
          >
            <Crosshair size={15} strokeWidth={2.25} aria-hidden data-icon="fire" />{fireWord}{keys.fire && <Key desktop={deskKeys}>{k('fire')}</Key>}
            <span className="terrain-act__bar" aria-hidden />
          </button>
    ) : h === 'laser' ? (
      // TRIARCH's dual PRISM (store/seatPrism.ts): a tap, one pulse of the wide fan; held, it focuses over PRISM_FOCUS_S.
      <button
            key="laser"
            className={`terrain-act terrain-act--split terrain-act--split-${way('laser')} terrain-act--laser${lasing ? ' is-holding' : ''}${keyed('laser')}${fold(folding)}`}
            style={{ ['--hold-ms' as string]: `${PRISM_FOCUS_S * 1000}ms` }}
            {...noCallout}
            {...held(holdPrism, releasePrism)}
            title={`Laser${hint('laser')}`}
            aria-label={`Hold to focus the laser${hint('laser')}`}
          >
            <Gem size={15} strokeWidth={2.25} aria-hidden data-icon="laser" />{labels?.laser ?? 'LASER'}{keys.laser && <Key desktop={deskKeys}>{k('laser')}</Key>}
            <span className="terrain-act__bar" aria-hidden />
          </button>
    ) : (
      <button
            key="launch"
            className={`terrain-act terrain-act--split terrain-act--split-${way('launch')} terrain-act--smash terrain-act--launch is-launch${launchPhase !== 'idle' ? ' is-holding' : ''}${launchPhase === 'firing' ? ' is-firing' : ''}${missilesLeft <= 0 ? ' is-out' : ''}${keyed('launch')}${fold(folding)}`}
            aria-disabled={!pod || missilesLeft <= 0 || undefined}
            style={{ ['--hold-ms' as string]: `${LAUNCH_SPINUP_MS}ms` }}
            {...noCallout}
            onPointerDown={(e) => {
              e.preventDefault(); e.stopPropagation()
              if (!holdLooks(e)) try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* not captured */ }
              if (weaponsRest() || !seatPodReady()) return
              holdLook(e, e.currentTarget, { up: (at) => cancelSmashHold(at) })
              holdLaunch()
            }}
            onPointerUp={(e) => cancelSmashHold(e.timeStamp)}
            onPointerLeave={(e) => { if (!holdLookHeld(e.pointerId)) cancelSmashHold() }}
            onPointerCancel={() => cancelSmashHold()}
            title={`Launch${hint('launch')}`}
            aria-label={`Hold to launch${hint('launch')}`}
          >
            <Rocket size={15} strokeWidth={2.25} aria-hidden data-icon="launch" />LAUNCH{keys.launch && <Key>{k('launch')}</Key>}
            <span className="terrain-act__bar" aria-hidden />
          </button>
    )
  }
  const uWay = (h: UtilityHold): SplitWay => splitWay(UTILITY_MENU, h) ?? 'left'
  const uHold = (h: UtilityHold): JSX.Element | null => {
    if (!uShown || !utility.includes(h)) return null
    const cls = `terrain-act terrain-act--split terrain-act--split-${uWay(h)}${keyed(h)}${fold(uFolding)}`
    if (h === 'gather') return (
      <button
            key="gather"
            className={`${cls} terrain-act--gather${gathering ? ' is-holding' : ''}`}
            {...noCallout}
            {...held(holdGather, releaseGather)}
            title={`Gather${hint('gather')}`}
            aria-label={`Hold to gather${hint('gather')}`}
          ><Magnet size={15} strokeWidth={2.25} aria-hidden data-icon="gather" />GATHER{keys.gather && <Key>{k('gather')}</Key>}</button>
    )
    if (h === 'ultrasurvey') return (
      <button
            key="ultrasurvey"
            className={`${cls} terrain-act--ultra${charging ? ' is-holding' : ''}`}
            style={{ ['--hold-ms' as string]: `${ultraMs}ms` }}
            {...noCallout}
            {...ultraHeld}
            title={`Ultrasurvey${hint('ultrasurvey')}`}
            aria-label={`Hold to ultrasurvey${hint('ultrasurvey')}`}
          >
            <SatelliteDish size={15} strokeWidth={2.25} aria-hidden data-icon="ultrasurvey" />ULTRASURVEY{keys.ultrasurvey && <Key>{k('ultrasurvey')}</Key>}
            <span className="terrain-act__bar" aria-hidden />
          </button>
    )
    // REPORT (owner, 2026-12-29, round 11: "Add a REPORT button above ULTRASURVEY with the key hint H. Tapping it also
    // brings up the ultrasurvey report"): a tap, the menu folds and the report for the chunks round you opens.
    if (h === 'report') return (
      <button
            key="report"
            className={`${cls} terrain-act--report`}
            {...noCallout}
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (weaponsRest()) return; closeUtilityMenu(); openReportHere() }}
            title={reportCap ? `Report (${reportCap})` : 'Report'}
            aria-label="Report"
          ><FileChartColumn size={15} strokeWidth={2.25} aria-hidden data-icon="report" />REPORT{reportCap && <Key>{reportCap}</Key>}</button>
    )
    // The WORK PAD (store/workPadStore.ts): held its warm-up (the kind's pad holdMs; owner, 2026-12-29, round 11: "a 2
    // second warm-up on deploying the build pad so I don't bump it accidentally. putting away can be instant"), it is set
    // down anywhere there is room, its bar and the ring at the cross filling; let go sooner, nothing. With it out, a tap
    // stows it at once, and the menu folds. At rest it does nothing, as E does (weaponsRest).
    const padHeld = held(() => { if (holdWorkPad() === 'stowed') closeUtilityMenu() }, () => { releaseWorkPad() })
    return (
      <button
            key="workpad"
            className={`${cls} terrain-act--pad${padUp ? ' is-on' : ''}${padWarming ? ' is-holding' : ''}`}
            style={{ ['--hold-ms' as string]: `${padMs}ms` }}
            {...noCallout}
            aria-pressed={padUp}
            {...padHeld}
            title={keys.workpad ? `Work pad (hold ${k('workpad')})` : 'Work pad'}
            aria-label={padUp ? 'Stow the work pad' : `Hold to set down the work pad${hint('workpad')}`}
          >
            <Grid3x3 size={15} strokeWidth={2.25} aria-hidden data-icon="pad" />WORK PAD{keys.workpad && <Key>{k('workpad')}</Key>}
            <span className="terrain-act__bar" aria-hidden />
          </button>
    )
  }
  // Every hold of both menus that comes out `w`, from the button whose menu is open (only one is).
  const at = (w: SplitWay): JSX.Element[] => [
    ...holds.filter((h) => way(h) === w).map((h) => hold(h)),
    ...utility.filter((h) => uWay(h) === w).map((h) => uHold(h)),
  ].filter((e): e is JSX.Element => e !== null)
  // The slot each way lands in: HARDPOINT's (the top one) holds what goes left from it, and what goes up or up and left
  // from UTILITY; UTILITY's (the bottom one) what goes down from HARDPOINT and left from UTILITY.
  const top = [...(shown ? at('left') : []), ...(uShown ? [...at('up'), ...at('up-left'), ...at('up-up')] : [])]
  const bottom = [...(shown ? at('down') : []), ...(uShown ? at('left') : [])]
  const mainBtn = (menu: 'hardpoint' | 'utility'): JSX.Element => {
    const mine = menu === 'hardpoint' ? open : uOpen
    const other = menu === 'hardpoint' ? uOpen : open
    // Read when pressed, never from this drawing: BACK folds through the one way a menu closes (closeWeaponMenu,
    // closeUtilityMenu), the same as Esc, a tap elsewhere and its key let go (owner, 2026-12-29, round 10).
    const toggle = menu === 'hardpoint' ? toggleWeaponMenu : toggleUtilityMenu
    const hidden = (): boolean => (menu === 'hardpoint' ? useUtilityMenu : useWeaponMenu).getState().open
    const name = menu === 'hardpoint' ? 'Hardpoint' : 'Utility'
    return (
      <button
          className={`terrain-act terrain-act--weapon${menu === 'utility' ? ' terrain-act--utility' : ''}${mine ? ' is-open' : ''}${other ? ' is-split' : ''}`}
          {...noCallout}
          aria-expanded={mine}
          aria-hidden={other || undefined}
          tabIndex={other ? -1 : undefined}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (!hidden()) toggle() }}
          title={mine ? 'Back (Esc)' : name}
          aria-label={mine ? 'Back' : name}
        >{mine
          ? <><RotateCcwSquare size={15} strokeWidth={2.25} aria-hidden data-icon="back" />BACK</>
          : menu === 'hardpoint'
            ? <><Asterisk size={15} strokeWidth={2.25} aria-hidden data-icon="hardpoint" />HARDPOINT</>
            : <><Wrench size={15} strokeWidth={2.25} aria-hidden data-icon="utility" />UTILITY</>}</button>
    )
  }
  return (
    <div className={`terrain-tools terrain-tools--weapon${shown ? ' is-split' : ''}${uShown ? ' is-usplit' : ''}${theme ? ' terrain-tools--themed' : ''}`} style={seatButtonStyle(theme)} role="group" aria-label="Hardpoint">
      <span className="terrain-tools__slot terrain-tools__slot--smash">
        {mainBtn('hardpoint')}
        {top}
      </span>
      <span className="terrain-tools__slot terrain-tools__slot--survey terrain-tools__slot--split">
        {utility.length > 0 && mainBtn('utility')}
        {bottom}
        {/* The pad set down (owner, 2026-12-29, round 11: "while the build pad is out, we should have an indicator next to
            the UTILITY button. it goes away when UTILITY or HARDPOINT opens"): a small chip, the pad's icon alone. */}
        {padUp && utility.includes('workpad') && !shown && !uShown && <span className="seat-pad-mark chamfered" data-pad-mark aria-hidden><Grid3x3 size={16} strokeWidth={2.25} /></span>}
      </span>
      <span className="terrain-act terrain-act--place is-kept" aria-hidden />
    </div>
  )
}

/** TERRAIN on screen: its tools, hotbar, row and cross (exported for the layout tests). */
export function TerrainScreen({ covered }: { covered: boolean }): JSX.Element {
  // A target marker on the screen's edge stands clear of PLACE, SMASH and SURVEY (hooks/useCover useGuard).
  const toolsGuard = useGuard()
  // The bag open: on a phone it covers the screen as the menu does (styles.css .is-bag; App's crowded hides the rest).
  const bag = useTerrain((st) => st.sheet)
  // The pad put away (on a phone the open chat takes its column, usePad): PLACE, SURVEY, the hotbar, the strip and the
  // carried block go with it and LOOK (hud/WalkLookSphere.tsx), each keeping its place, and come back with CONTROLS.
  const folded = usePad((st) => !st.open)
  // VIEW behind you: the tools, the cross and the thing in hand are first person's, and step aside in their places.
  const behind = useFollowView((s) => s.on)
  // And until the camera is back in your eye after it: they aim through it.
  const resting = useFollowView((s) => s.on || s.away)
  const loading = useTerrain((s) => s.loading)
  const surveying = useTerrain((s) => s.surveying.length > 0)
  const { target, card, waits } = useSurveyTarget()
  const standing = standingWords(loading, surveying, target, waits)
  // Loading or surveying is said under the cross while it lasts; nothing else is, so the scene stays clear.
  const catching = loading || surveying

  // A fresh cursor at every visit.
  useEffect(() => { resetTerrainInput() }, [])

  const holding = useSurveyHold((s) => s.since !== null)
  // DEVELOP up out of SURVEY while a hold DEVELOP is offered on runs (SMASH fades away), and whether it is DEVELOP's now.
  // Never during a tour run (developHere): it teaches SURVEY alone.
  const touringNow = useTutorial((s) => s.active)
  const offering = useSurveyHold((s) => s.since !== null && s.offer) && !touringNow
  const developing = useSurveyHold((s) => s.since !== null && s.mode === 'develop')
  const smashing = useSmashHold((s) => s.since !== null)
  const smashMs = useSmashHold((s) => s.ms)
  // The Hammer in hand smashes as a bare hand did (BARE_HOLD_MS).
  const striker = useTerrain((s) => strikerInHand(s.inventory))
  const bare = striker !== 'compiler'
  // The swarm pod in hand: SMASH reads LAUNCH (store/useSwarm.ts), its bar the spin-up, full while firing.
  const launching = useTerrain((s) => isPod(s.inventory.hotbar[s.inventory.slot]))
  // Neither the Hammer, the Compiler nor the pod in hand: SMASH is not shown, its place kept empty so nothing moves
  // (owner, 2026-12-26, in place of 2026-12-03's "SMASH is always there").
  const smashAway = !launching && !striker
  const launchPhase = useSwarm((s) => s.phase)
  // The Voidsiren in hand: PLACE reads PLAY, and raises it (store/useVoidsiren.ts).
  const siren = useTerrain((s) => isVoidsiren(s.inventory.hotbar[s.inventory.slot]))
  const missilesLeft = useTerrain((s) => missilesHeld(s.inventory))
  const compiling = useCompiling()
  const here = usePrizesHere()
  const capturing = useBlueprintTool((s) => s.capturing)
  // CARD in SURVEY's slot: standing in a surveyed chunk, while no survey is held or under way (those show SURVEY's own state).
  const showCard = !!card && !holding && !surveying
  // SURVEY waiting on the relay's answer for a chunk drawn from the device's copy: the same button, dimmed, saying so.
  const checking = waits && !showCard && !holding && !surveying
  // A small gold star on CARD while the chunk you are in is one you starred (store/starredChunks.ts).
  const starredHere = useStarredChunks((s) => !!card && s.keys.has(card))
  // A SURVEY or SMASH hold the fold hides would never hear its finger lift: it ends there.
  useEffect(() => { if (folded) { stopFinger(); abandonCard(); cancelSurveyHold(); cancelSmashHold() } }, [folded])
  // The /demo tour's walk step is MAIN for walking (tour-main-view PLAN.md 3.1): no blocks course card, and the tools
  // stand hidden in their slots (nothing moves when the tour ends).
  const demo = useDemo((s) => s.active)
  // In a ship PLACE, SMASH and SURVEY are hidden where they stand (owner, 2026-12-21): every slot kept, so they are back in the same places on getting out.
  const flying = useShip((s) => s.seated !== null)
  // In a seat with a WEAPON it stands where SMASH was (SeatWeaponTools).
  const weapon = useShip((s) => s.seated?.weapon)
  // And its UTILITY under it, when it has one.
  const utility = useShip((s) => s.seated?.utility)
  const seatTheme = useShip((s) => s.seated?.seatButtons)
  const seatKeys = useShip((s) => s.seated?.seatKeys)

  // TERRAIN's own keys, ahead of the rest (capture): the tools, T and Esc. WALK's keys go on to WALK (hooks/useKeyboard.ts).
  useEffect(() => terrainKeys(window), [])

  // The scene's pointer, heard alongside WALK's (which still looks on a drag), and the mouse captured on a desktop.
  useEffect(() => terrainPointer(window), [])
  useEffect(() => terrainMouseLock(), [])
  // The reticle hides while the mouse is free, captured or never captured, claimed or not (hooks/useMouseLock.ts FREE_ATTR).
  useEffect(() => { watchMouseFree() }, [])
  useEffect(() => terrainWheel(window), [])

  return (
    <>
      {/* The reticle: the cursor's triangle in white or black, whichever stands out from the scene behind it, over a
          hairline of the other (owner, 2026-12-11: "a color inversion of what is behind it", then "boost contrast
          regardless of the underlying color"; styles.css .terrain-crosshair, backdrop-filter). Beside the box, not in
          it, with nothing over it that would cut its backdrop off from the scene's canvas. Under it, the tutorial's
          pulse ring (the MINE step), which the reticle's clip paths would cut away. */}
      {/* In a ship there is nothing to aim: PLACE, SMASH and SURVEY are hidden, and the middle of the view stays clear
          (owner, 2026-12-22), on every screen, as it already is in VIEW. */}
      <span className={`terrain-crosshair${covered || resting || flying ? ' is-covered' : ''}`} aria-hidden />
      <span className="terrain-crosshair-ring" aria-hidden />
      <div className={`terrainview${covered ? ' is-covered' : ''}${bag ? ' is-bag' : ''}${folded ? ' is-folded' : ''}${resting ? ' is-behind' : ''}${behind && weapon && weapon.length > 0 ? ' is-weapon-behind' : ''}`} role="group" aria-label="Block tools" aria-hidden={covered || undefined}>
        {/* A SMASH or SURVEY hold's progress round the cross, where you look, not under your thumb (owner, 2026-11-27). */}
        <HoldRing />
        {/* What a smash at the cross would do, just over the ring's place, or beside it on a screen on its side (it stays put whether a ring is up or not). */}
        <SmashPreviewLabel />
        <SwarmTuningPanel />
        <SwarmProfileChips />
        {/* A smash that would waste recipe materials without compiling asks first (lib/blueprint/smashConfirm.ts). */}
        <SmashConfirm />

        {/* What just happened (a refusal, a survey) and what is under way (LOADING, SURVEYING, COMPILING): the one line MAIN
            and VIEW say things in, never over the cross (owner, 2026-12-05), just over the hotbar or the controls over
            it (terrain/HudLine.tsx). */}
        <HudLine idle={compiling ? 'COMPILING' : catching ? standing : null} kind={compiling ? 'compiling' : undefined} hidden={covered} />

        {/* The RECORD strip or the prize strip, in a slot of its own over the tools. While a SMASH or SURVEY hold's ring
            is up, the whole slot is hidden, its place kept. */}
        <div className={`terrain-hint${holding || smashing ? ' is-under-hold' : ''}`} aria-live="polite">
          {capturing ? (
            <span className="prize-strip prize-strip--record" role="group" aria-label="Record a blueprint">
              <span className="prize-strip__count">Aim at an air gapped build</span>
              <button className="prize-strip__btn prize-strip__btn--go" onClick={recordAtCursor}>RECORD</button>
              <button className="prize-strip__btn" onClick={recordBack} aria-keyshortcuts="T" title="Back to the blueprint tool (T)">BACK<Key desktop>T</Key></button>
            </span>
          ) : here.length > 0 ? <PrizeStrip here={here} /> : null}
        </div>

        {/* The tools in two by two (owner, 2026-11-27: "place distance adjustment should be under place button; survey can
            go to the right of it under smash"): PLACE level with FORWARD and SMASH beside it, the ghost block's distance
            under PLACE, SURVEY (a hold, while one is offered) under SMASH, the bottom row level with the pad's row under
            FORWARD: just right of WALK's walk pad (owner, 2026-11-24), clear of the right column the menu opens over. Every
            slot is always kept, so nothing moves. Mining is a tap on the scene. */}
        <div ref={toolsGuard} className={`terrain-tools${demo || flying ? ' is-tour-hidden' : ''}`} aria-label="Place, smash and survey" aria-hidden={demo || flying || undefined}>
          <button className={`terrain-act terrain-act--place${siren ? ' terrain-act--play' : ''}`} {...noCallout} onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (backToLatest()) return; placeInHand() }} title={siren ? 'Play it (E, or right click)' : 'Place what is in your hand where you look (E, or right click)'} aria-label={siren ? 'Play the Voidsiren (E)' : 'Place (E)'}>{siren ? <><Music size={15} strokeWidth={2.25} aria-hidden />PLAY</> : <><Box size={15} strokeWidth={2.25} aria-hidden />PLACE</>}<Key>E</Key></button>
          {/* SMASH, a hold (smashHold.ts; the times are lib/blueprint/smash.ts COMPILER_HOLD_MS and BARE_HOLD_MS), with a
              hammer icon; LAUNCH with the pod. Shown only with the Hammer, the Compiler or the pod in hand (owner, 2026-12-26):
              with none it is hidden in its slot, which stays, so PLACE, SURVEY, JUMP and DOWN never move, and DEVELOP still
              rises into it. */}
          <span className={`terrain-tools__slot terrain-tools__slot--smash${offering ? ' is-developing' : ''}`}>
            <button
              className={`terrain-act terrain-act--smash${smashing || (launching && launchPhase !== 'idle') ? ' is-holding' : ''}${bare && !launching ? ' is-bare' : ''}${launching ? ' is-launch' : ''}${launching && launchPhase === 'firing' ? ' is-firing' : ''}${launching && missilesLeft <= 0 ? ' is-out' : ''}${smashAway ? ' is-away' : ''}`}
              aria-hidden={offering || smashAway || undefined}
              aria-disabled={(launching && missilesLeft <= 0) || undefined}
              tabIndex={offering || smashAway ? -1 : undefined}
              style={{ ['--hold-ms' as string]: `${launching ? LAUNCH_SPINUP_MS : smashMs || (bare ? BARE_HOLD_MS : COMPILER_HOLD_MS)}ms` }}
              {...noCallout}
              onPointerDown={(e) => {
                e.preventDefault(); e.stopPropagation()
                // A mouse lets go of the implicit capture, so sliding off cancels. A finger keeps the button till it
                // lifts, turning the view as it drags (holdLook.ts); LAUNCH, SMASH's own hold, the same.
                if (!holdLooks(e)) try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* not captured */ }
                // In MAIN's history a press comes back to the latest, and only that (store/mainHistory.ts).
                if (backToLatest()) return
                // Followed before the hold starts, so a missed lift's hold ends first (holdLook.ts).
                // A let-go's own time goes with it: one once the bar was full smashes (terrain/smashHold.ts heldToEnd).
                holdLook(e, e.currentTarget, { up: (at) => cancelSmashHold(at) })
                holdSmash()
              }}
              onPointerUp={(e) => cancelSmashHold(e.timeStamp)}
              onPointerLeave={(e) => { if (!holdLookHeld(e.pointerId)) cancelSmashHold() }}
              onPointerCancel={() => cancelSmashHold()}
              title={launching ? 'Launch (hold F)' : striker === 'compiler' ? 'Smash with the Compiler (hold F)' : striker === 'hammer' ? 'Smash with the Hammer (hold F)' : 'Smash (hold F)'}
              aria-label={launching ? 'Hold to launch (hold F)' : 'Hold to smash (hold F)'}
            >
              {launching ? <><Rocket size={15} strokeWidth={2.25} aria-hidden data-icon="launch" />LAUNCH</> : <><Hammer size={15} strokeWidth={2.25} aria-hidden data-icon="hammer" />{smashing ? 'Smashing' : 'SMASH'}</>}<Key>F</Key>
              <span className="terrain-act__bar" aria-hidden />
            </button>
            {/* DEVELOP, risen out of SURVEY into SMASH's place while a hold it is offered on runs (owner, 2026-11-28): the
                finger that holds SURVEY slides up onto it (followFinger), or Shift while G is held. A plot's blue. */}
            {offering && (
              <button
                className={`terrain-act terrain-act--develop${developing ? ' is-active is-holding' : ''}`}
                style={{ ['--hold-ms' as string]: `${DEVELOP_HOLD_MS}ms` }}
                {...noCallout}
                onPointerDown={(e) => {
                  e.preventDefault(); e.stopPropagation()
                  try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* not captured */ }
                  // Pressed on its own (a second finger, a mouse while G is held): the hold is DEVELOP's while that press stays on it.
                  const switched = switchSurveyHold('develop')
                  const survey = switched && typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.terrain-act--survey') : null
                  if (survey) followFinger(e.pointerId, survey)
                }}
                title="Develop this chunk: an open plot to build on (slide up from SURVEY, or hold G then Shift)"
                aria-label="Develop: slide up from survey (hold G, then Shift)"
                aria-pressed={developing}
              >
                <LandPlot size={15} strokeWidth={2.25} aria-hidden data-icon="develop" />{developing ? 'Developing' : 'DEVELOP'}<Key desktop>⇧</Key>
                <span className="terrain-act__bar" aria-hidden />
              </button>
            )}
          </span>
          <AirStepper />
          {/* SURVEY's slot: CARD while you stand in a surveyed chunk (a tap shows its survey card; held, it surveys the next
              chunk ahead), SURVEY (a hold) while a chunk is open to survey, empty with neither. One button in every state,
              so nothing moves and a hold that began as CARD still hears its finger lift. */}
          <span className="terrain-tools__slot terrain-tools__slot--survey">
            {(card || target || surveying || holding) && (
              <button
                className={`terrain-act terrain-act--survey${holding && !developing ? ' is-holding' : ''}${showCard ? ' is-card' : ''}${checking ? ' is-waiting' : ''}`}
                style={{ ['--hold-ms' as string]: `${SURVEY_HOLD_MS}ms` }}
                disabled={surveying}
                {...noCallout}
                onPointerDown={(e) => {
                  e.preventDefault(); e.stopPropagation()
                  // A mouse lets go of the implicit capture, so sliding off the button leaves it and cancels. A finger
                  // keeps the button till it lifts, turning the view as it drags (holdLook.ts, surveyFinger).
                  if (!holdLooks(e)) try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* not captured */ }
                  if (surveying) return
                  // In MAIN's history a press comes back to the latest, and only that (store/mainHistory.ts).
                  if (backToLatest()) return
                  // A finger is followed before the hold starts, so a missed lift's hold ends first (surveyFinger).
                  surveyFinger(e, e.currentTarget)
                  if (showCard) pressCard()
                  else holdSurvey()
                  // Where DEVELOP is offered, the finger is followed past SURVEY's box: up onto DEVELOP and back.
                  followFinger(e.pointerId, e.currentTarget, holdLooks(e))
                }}
                onPointerUp={() => { stopFinger(); if (!releaseCard()) cancelSurveyHold() }}
                onPointerLeave={(e) => { if (!useSurveyHold.getState().offer && !holdLookHeld(e.pointerId)) { stopFinger(); abandonCard(); cancelSurveyHold() } }}
                onPointerCancel={() => { stopFinger(); abandonCard(); cancelSurveyHold() }}
                title={showCard ? 'Survey card (G). Hold to survey the next chunk ahead' : 'Survey this chunk (hold G)'}
                aria-label={showCard ? 'Survey card (G)' : 'Hold to survey (hold G)'}
              >
                {showCard ? <ScrollText size={15} strokeWidth={2.25} aria-hidden data-icon="card" /> : <Radar size={15} strokeWidth={2.25} aria-hidden data-icon="survey" />}
                {surveying ? '...' : holding && !developing ? 'Surveying' : showCard ? 'CARD' : checking ? 'Checking' : 'SURVEY'}<Key>G</Key>
                <span className="terrain-act__bar" aria-hidden />
                {showCard && starredHere && <Star className="terrain-act__star" size={11} strokeWidth={2.25} fill="currentColor" aria-label="A chunk you starred" />}
              </button>
            )}
          </span>
        </div>

        {weapon && weapon.length > 0 && !demo && <SeatWeaponTools holds={weapon} utility={utility} theme={seatTheme} keys={seatKeys} />}
        {utility && utility.length > 0 && !demo && <UltraHud />}
        <TerrainCrew />
        <HotbarSlots view={behind} after={<ShipOrGravityChip />} />
        <ShipSpeed />
        <DeskThrottle />
        <ShipScreenHud />
        {/* The test course's lap timer, on a preview's ?track=1 only (TrackLapHud.tsx). */}
        <TrackLapHud />
        {/* PLACE with Singularity cores in hand: the gravity well's card (WellPlaceCard.tsx; DECK-0010 §8.12.3). */}
        <WellPlaceCard />
        {/* PLACE with a Region Marker in hand: its card, for the name (hud/MarkerChip.tsx; DECK-0010 §8.19.3). */}
        <MarkerPlaceCard />
        {/* MAIN's bottom row under the hotbar (menu, chat, the star, STOP, the bag, VIEW). No key line under it: every
            button has its key on it (owner, 2026-12-03); the whole list is in the menu's Controls. */}
        <TerrainDock />
        <InventorySheet />
        <PrizeCard />
        <SalvageCard />
        <PrizePicker here={here} />
        <PrizeFlights />
        <SurveyCard />
        <UltraReport />
        {/* CHUNK LOCK on or off, said politely to a screen reader (ChunkLockChip.tsx). */}
        <ChunkLockSaid />
      </div>
    </>
  )
}

/** For tests: what the cursor points at now. */
export const cursorNow = (): typeof terrainCursor.hit => terrainCursor.hit

/**
 * The Region Marker in hand at its size: the one the placing card has chosen while it is open, else the biggest free
 * (lib/marker/markerItems.ts markerSlotSize), so the hand always holds the Marker PLACE would put down.
 */
function HeldMarkerSized(): JSX.Element {
  useMarkers((st) => st.version)
  const choosing = useMarkers((st) => st.placing?.tier ?? null)
  const inv = useTerrain((st) => st.inventory)
  const me = useCyberspace((st) => st.identity.pubkey)
  return <HeldMarker tier={choosing ?? markerSlotSize(inv, me)} />
}
