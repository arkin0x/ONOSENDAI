/**
 * ViewPanel.tsx - SETTINGS: what the scene draws and how WALK moves, one
 * switch to a row, in five groups.
 *
 * Titled View until arkinox renamed it Settings (2026-11-02); its layout id
 * is still `view` (store/usePanelLayout.ts), so a saved menu order keeps it
 * where it was.
 *
 * The rows sit under five subheadings with a thin rule between them, in the
 * owner's order (arkinox, 2026-11-22: "let's group the settings in the
 * Settings panel with subheadings and HRs"; SETTINGS_GROUPS below):
 * Protocol visualization (chain trail and, while it is off, show only last
 * 1,000 movements under it, chain settling, terrain dots, nebulas, sprites, block stars, hX
 * boxes, hX boundaries, chunk outlines, chunk walls up close, region keys,
 * spatial audio), Movement (gravity, hard mode gravity, fluid walk, optimize
 * chain), Interface (look sphere, ask before a wasted smash, no HUD, XOR
 * BITS), Effects (headlamp, glow, hide avatar,
 * sound effects, mute all) and Sync (sync hidden list). Interface also holds the
 * screen's two ways, SHOW EVERYTHING and NEWCOMER VIEW
 * (hud/NewcomerSetting.tsx), and last the portrait field of view slider
 * (hud/PortraitFovSetting.tsx), then Open cyberspace links here
 * (hud/CyberspaceLinksSetting.tsx; not in the newcomer view); in the newcomer view only Interface shows, and Mute all while it is on. Each row is a title and a gray line under it, in
 * the style the trail switch had; its switch keeps the id it always had, so a
 * link that opens Settings at a row (hud/settingsLink.ts) still finds it.
 *
 * The scene's switches were in three places (two chips under Movement proof,
 * a switch in Proof chain, a checkbox inside the Region keys list) and are
 * here only now (arkinox, 2026-10-09). The headlamp shades the shards as if
 * lit from your view (scene/headlamp.ts; arkinox, 2026-10-23).
 *
 * Every switch writes the same store flag its old control did, kept on this
 * device as before (store/useLayers.ts for the dots, boxes and headlamp, useCyberspace
 * showSecrets for the region keys). The trail's two switches are kept per
 * identity (store/trailSwitch.ts; owner, 2026-12-14). The view rows
 * change only what this device draws: nothing here changes a proof, a move,
 * the cursor or the chain.
 *
 * Optimize chain (store/walkLimits.ts; the Chain sync limit of 2026-11-18,
 * named "Pause fluid walk when the chain falls behind" on 2026-11-22 and
 * Optimize chain later that day) is the one row that changes what WALK does
 * far ahead of your chain: on, fluid WALK switches itself off 21 moves ahead
 * and back on at 15 (store/fluidSwitch.ts); off, it never does. While fluid is
 * paused, the Fluid WALK row keeps your choice and says it is paused. The
 * slowdown and the LOSING SYNC warning it also turned on are parked
 * (store/walkLimits.ts SYNC_SLOWDOWN_ON).
 *
 * One row reaches the relay: Sync hidden list, your list of hidden things
 * saved encrypted to you (store/hidesSync.ts; owner ruling, 2026-11-15).
 *
 * The first-arrival tutorial's switch was a row here until the owner moved it,
 * with RESTART TUTORIAL, into the menu's Tutorial panel (2026-11-13,
 * hud/TutorialPanel.tsx).
 */

import { Fragment, type ReactNode } from 'react'
import { useCyberspace } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { useWalk } from '../store/useWalk'
import { useFluidWalk } from '../store/fluidSwitch'
import { useHidesSync } from '../store/hidesSync'
import { useMiningStats } from '../store/miningStats'
import { useInventorySync } from '../store/inventorySync'
import { useStarredChunks } from '../store/starredChunks'
import { setSfxOn, useSfxOn } from '../store/sfxSwitch'
import { toggleMasterMute, useSoundMutes } from '../store/useSoundMutes'
import { setLiveShare } from '../store/liveState'
import { setChainSettleShown, useChainSettleShown } from '../store/chainSettleSwitch'
import { setSmashAsking, useSmashAsking } from '../lib/blueprint/smashConfirm'
import { chainTrail, chainTrailRecent } from '../store/trailSwitch'
import { chunkOutlines, chunkWalls, liveShare, noHud, useChunkOutlines, useChunkWalls, useNoHud, useXorBits, xorBits } from '../store/hudSwitches'
import { Field, Switch } from './ui/Switch'
import { Explanation } from './Explanation'
import { WALK_LIMITS_ROW } from './settingsLink'
import { NewcomerSetting } from './NewcomerSetting'
import { FarTerrainSetting } from './FarTerrainSetting'
import { PortraitFovSetting } from './PortraitFovSetting'
import { CyberspaceLinksSetting } from './CyberspaceLinksSetting'
import { useNewcomerView } from '../newcomer/useNewcomer'

interface ViewRow {
  id: string
  title: ReactNode
  /** The gray line under the title; none for a row whose title says it all. */
  hint?: string
  on: boolean
  set: (on: boolean) => void
  /** Indented under the row above it, a switch of its own that only applies while that one is off. */
  sub?: boolean
}

/** The sync limit's title (arkinox, 2026-11-22: "optimize chain (pause fluid walk)"). */
export const WALK_LIMITS_TITLE = 'Optimize chain'

/** The sync limit's line: what it does and why ("explain that this reduces new chain events to help your chain catch up"). */
export const WALK_LIMITS_HINT = 'Pauses fluid walk when the chain falls behind. Walking without fluid makes fewer new chain events, so the chain catches up.'

/** The Fluid WALK row's line while it is paused for the chain. */
export const FLUID_PAUSED_HINT = 'Paused while the chain catches up.'

/** The Share live movement row (store/hudSwitches.ts liveShare; owner, 2026-12-22: on by default while you are LIVE). */
export const LIVE_MOVEMENT_ROW = 'view-live-movement'
export const LIVE_MOVEMENT_TITLE = 'Share live movement'
export const LIVE_MOVEMENT_HINT = 'People near you see you move as it happens.'

/** The Spatial Audio row, in the owner's words (arkinox, 2026-11-22): the title and its gray line, where he wrote a dash between them. */
export const SPATIAL_AUDIO_TITLE = 'Spatial Audio'
export const SPATIAL_AUDIO_HINT = 'See spatial audio sources and fade perimeters.'

/** The Sound effects row (owner, 2026-11-24): every sound through lib/sfx.ts obeys it. */
export const SFX_TITLE = 'Sound effects'
export const SFX_HINT = 'Short game sounds, like the boing when you bounce.'

/** The Mute all row: NOW PLAYING's MUTE ALL (store/useSoundMutes), here so it can be undone with the chips folded away (owner, 2026-12-21). */
export const MUTE_ALL_TITLE = 'Mute all'
export const MUTE_ALL_HINT = 'Sound effects and hidden audio, not TV.'

/** The Chain settling row (owner, 2026-12-02): the outline and boxes drawn as your moves land on your chain, off by default. */
export const CHAIN_SETTLE_TITLE = 'Chain settling'
export const CHAIN_SETTLE_HINT = 'An outline and a box as each move lands on your chain.'

/** Hard Mode Gravity's row, in the owner's words (arkinox, 2026-11-22): his dash parts the title from its line. */
export const HARD_GRAVITY_TITLE = 'Hard Mode Gravity'
export const HARD_GRAVITY_HINT = 'Gravity will not turn off if there is nothing to catch your fall.'

/**
 * The panel's groups, in order, each a subheading and its rows' switch ids in
 * order (arkinox, 2026-11-22; Hide avatar moved from Movement to Effects the
 * same day). Every row in the panel is in exactly one group; a row added to
 * the panel but to no group shows under Other at the end, never nowhere.
 */
/** The Settings row for TERRAIN's confirm before a wasted smash. */
export const SMASH_ASK_TITLE_ROW = 'Ask before a wasted smash'
export const SMASH_ASK_HINT = 'Wrong recipes and placed rare blocks.'

/** The No HUD row (owner, 2026-12-03: "an NO HUD option that hides everything while the menu is closed"; hud/noHud.ts). */
export const NO_HUD_TITLE = 'No HUD'
export const NO_HUD_HINT = 'Only the scene while the menu is closed. A tap where the menu button sits brings the HUD back for a few seconds. A key shows the menu button.'

/** The XOR BITS row (owner, 2026-12-03: "turn XOR BITS off by default and have a setting to turn it on"; store/hudSwitches.ts). */
export const XOR_BITS_TITLE = 'XOR BITS'
export const XOR_BITS_HINT = 'Shows what the move you are lining up costs, in bits.'

/** The hX boundaries row (owner, 2026-12-06: "show an hX wall whenever it's above h12 in first person"; scene/HxWall.tsx). */
export const HX_WALLS_ROW = 'view-hx-walls'
export const HX_WALLS_HINT = 'In first person, walls on the faces of h13 and larger boxes.'

/**
 * The switch under Chain trail, shown only while Chain trail is off (owner, 2026-12-14: "if you turn off chain trail in
 * the settings it should reveal a sub toggle that's on by default and it says 'show only last 1,000 movements'";
 * store/trailSwitch.ts). No gray line: the title says it.
 */
export const CHAIN_TRAIL_RECENT_ROW = 'view-chain-trail-recent'
export const CHAIN_TRAIL_RECENT_TITLE = 'Show only last 1,000 movements'

/**
 * The chunk rows (owner, item #49, 2026-12-10: "we need a setting to turn off the chunk outlines and another setting for
 * chunk walls when you get near them"; store/hudSwitches.ts). No gray line: the titles say it. In Protocol visualization
 * since item #49b (owner, 2026-12-10: "the chunk visualization settings should be in the visualization category, not the
 * interface category"); the records are the same, so nobody's choice resets.
 */
export const CHUNK_OUTLINES_ROW = 'view-chunk-outlines'
export const CHUNK_OUTLINES_TITLE = 'Chunk outlines'
export const CHUNK_WALLS_ROW = 'view-chunk-walls'
export const CHUNK_WALLS_TITLE = 'Chunk walls up close'

/** The Nebulas row (owner, 2026-12-14): clouds where terrain K is extreme. */
export const NEBULAS_ROW = 'view-nebulas'
export const NEBULAS_TITLE = 'Nebulas'
export const NEBULAS_HINT = 'Clouds where terrain is extreme: blue is easy to hop to, red is hard.'

/** The Sprites row (owner, 2026-12-19): the wildlife of cyberspace (DECK-0011; scene/Sprites.tsx). */
export const SPRITES_ROW = 'view-sprites'
export const SPRITES_TITLE = 'Sprites'
export const SPRITES_HINT = 'The wildlife of cyberspace: lights that drift and flock.'

/** The Block stars row (owner, 2026-12-27): the Bitcoin blocks nearest you as distant stars (scene/BlockStars.tsx). */
export const BLOCK_STARS_ROW = 'view-block-stars'
export const BLOCK_STARS_TITLE = 'Block stars'
export const BLOCK_STARS_HINT = 'Bitcoin blocks shown as distant stars.'

export const SETTINGS_GROUPS: ReadonlyArray<{ id: string; title: string; rows: readonly string[] }> = [
  { id: 'protocol', title: 'Protocol visualization', rows: ['view-chain-trail', CHAIN_TRAIL_RECENT_ROW, 'view-chain-settle', 'view-terrain-dots', NEBULAS_ROW, SPRITES_ROW, BLOCK_STARS_ROW, 'view-hx-boxes', HX_WALLS_ROW, CHUNK_OUTLINES_ROW, CHUNK_WALLS_ROW, 'view-region-keys', 'view-spatial-audio'] },
  { id: 'movement', title: 'Movement', rows: ['view-walk-gravity', 'view-walk-gravity-hard', 'view-walk-fluid', WALK_LIMITS_ROW, LIVE_MOVEMENT_ROW] },
  { id: 'interface', title: 'Interface', rows: ['view-walk-look', 'view-smash-ask', 'view-no-hud', 'view-xor-bits'] },
  { id: 'effects', title: 'Effects', rows: ['view-headlamp', 'view-glow', 'view-block-shading', 'view-walk-avatar', 'view-sfx', 'view-mute-all'] },
  { id: 'sync', title: 'Sync', rows: ['view-hides-sync', 'view-mining-sync', 'view-inventory-sync', 'view-starred-sync'] },
]

export function ViewPanel(): JSX.Element {
  const dots = useLayers((s) => s.dots)
  const nebulas = useLayers((s) => s.nebulas)
  const sprites = useLayers((s) => s.sprites)
  const blockStars = useLayers((s) => s.blockStars)
  const boxes = useLayers((s) => s.boxes)
  const walkAvatarHidden = useLayers((s) => s.walkAvatarHidden)
  const walkLookSphere = useLayers((s) => s.walkLookSphere)
  const headlamp = useLayers((s) => s.headlamp)
  const spatialAudio = useLayers((s) => s.spatialAudio)
  const glow = useLayers((s) => s.glow)
  const blockShading = useLayers((s) => s.blockShading)
  const hxWalls = useLayers((s) => s.hxWalls)
  const walkLimits = useLayers((s) => s.walkLimits)
  const gravity = useWalk((s) => s.gravity)
  const hardGravity = useWalk((s) => s.hardGravity)
  const fluidWalk = useFluidWalk((s) => s.on)
  const fluidPaused = useFluidWalk((s) => s.on && s.paused)
  const trailFull = chainTrail.use()
  const trailRecent = chainTrailRecent.use()
  const showSecrets = useCyberspace((s) => s.showSecrets)
  const hidesSync = useHidesSync((s) => s.enabled)
  const hidesStatus = useHidesSync((s) => s.status)
  const hidesNote = useHidesSync((s) => s.note)
  const miningSync = useMiningStats((s) => s.enabled)
  const inventorySync = useInventorySync((s) => s.enabled)
  const starredSync = useStarredChunks((s) => s.enabled)
  const starredStatus = useStarredChunks((s) => s.status)
  const starredNote = useStarredChunks((s) => s.note)
  const sfxOn = useSfxOn()
  const muteAll = useSoundMutes((s) => s.master)
  const chainSettle = useChainSettleShown()
  const liveMovement = liveShare.use()
  const smashAsk = useSmashAsking()
  const noHudOn = useNoHud()
  const xorBitsOn = useXorBits()
  const chunkOutlinesOn = useChunkOutlines()
  const chunkWallsOn = useChunkWalls()
  // The newcomer view shows Interface only: the screen's two ways and the look sphere (newcomer/reveal.ts).
  const plain = useNewcomerView()

  const rows: ViewRow[] = [
    // A dot's color is the terrain K of its cell, the height of the temporal
    // tree a hop there has to compute: navy for K 0 up through teal, green
    // and amber to hot pink at K 16 (ShaderPointField, palette TERRAIN_STOPS).
    // Hiding them with the nebulas also stops the terrain scan (Scene, useTerrainVolume).
    {
      id: 'view-terrain-dots',
      title: 'Terrain dots',
      hint: 'Terrain difficulty: warmer dots cost more work to hop to.',
      on: dots,
      set: (v) => useLayers.getState().setLayer('dots', v),
    },
    // A cloud wherever K is extreme, blue at low K and red at high K, from the
    // same volume as the dots (scene/TerrainNebula.tsx; arkinox, 2026-12-14).
    {
      id: NEBULAS_ROW,
      title: NEBULAS_TITLE,
      hint: NEBULAS_HINT,
      on: nebulas,
      set: (v) => useLayers.getState().setLayer('nebulas', v),
    },
    // The sprites near the view, drawn as lights (scene/Sprites.tsx; DECK-0011).
    {
      id: SPRITES_ROW,
      title: SPRITES_TITLE,
      hint: SPRITES_HINT,
      on: sprites,
      set: (v) => useLayers.getState().setLayer('sprites', v),
    },
    // The Bitcoin blocks nearest you, as twinkling points of light in their true direction (scene/BlockStars.tsx).
    {
      id: BLOCK_STARS_ROW,
      title: BLOCK_STARS_TITLE,
      hint: BLOCK_STARS_HINT,
      on: blockStars,
      set: (v) => useLayers.getState().setLayer('blockStars', v),
    },
    // The h of hX keeps its case under the label's capitals: h3, h4 and h5
    // name the heights of the nested cells.
    {
      id: 'view-hx-boxes',
      title: <><span className="view__hx">h</span>X boxes</>,
      hint: 'The math barriers where moving costs increase.',
      on: boxes,
      set: (v) => useLayers.getState().setLayer('boxes', v),
    },
    // The wall in first person at each nearby 2^X line above h12, in its hX box's colour and named by its height (scene/HxWall.tsx).
    {
      id: HX_WALLS_ROW,
      title: <><span className="view__hx">h</span>X boundaries</>,
      hint: HX_WALLS_HINT,
      on: hxWalls,
      set: (v) => useLayers.getState().setLayer('hxWalls', v),
    },
    // On means hidden: the camera is inside your avatar in WALK, and some
    // shapes are more in the way than they are worth seeing.
    {
      id: 'view-walk-avatar',
      title: 'Hide avatar in WALK',
      hint: 'Walk without your own avatar around the camera.',
      on: walkAvatarHidden,
      set: (v) => useLayers.getState().setLayer('walkAvatarHidden', v),
    },
    // The ball in the bottom right that WALK looks around with
    // (hud/WalkLookSphere.tsx). Off for new devices; a drag on the scene still looks.
    {
      id: 'view-walk-look',
      title: 'Look sphere in WALK',
      hint: 'A ball in the bottom right to drag and look around.',
      on: walkLookSphere,
      set: (v) => useLayers.getState().setLayer('walkLookSphere', v),
    },
    // GRAVITY in WALK (store/useWalk.ts), kept on this device; also Z and
    // the WALK pad's chip. Like the rest of Movement, it changes how a walk
    // moves (falls and jumps), never what a proof is.
    {
      id: 'view-walk-gravity',
      title: 'Gravity in WALK',
      hint: 'Fall, land and jump.',
      on: gravity,
      set: (v) => useWalk.getState().setGravity(v),
    },
    // Hard Mode Gravity (store/useWalk.ts gravityOffOverVoid; arkinox,
    // 2026-11-22), off by default: off, a move with nothing below to catch
    // you turns gravity off; on, you fall to the invisible floor, as before.
    {
      id: 'view-walk-gravity-hard',
      title: HARD_GRAVITY_TITLE,
      hint: HARD_GRAVITY_HINT,
      on: hardGravity,
      set: (v) => useWalk.getState().setHardGravity(v),
    },
    // Fluid WALK (store/walkFluid.ts, store/fluidSwitch.ts): the walk keys
    // speed you up instead of stepping, and moves still land on whole
    // gibsons. Off is the step WALK exactly as it was. ?fluidwalk=1 or 0
    // sets it for one visit. Paused for the chain (store/fluidSwitch.ts), it
    // shows your choice (on) and says it is paused; a tap is a switch by
    // hand to off, which ends the pause and cancels the return.
    {
      id: 'view-walk-fluid',
      title: 'Fluid WALK',
      hint: fluidPaused ? FLUID_PAUSED_HINT : 'Hold to glide. Moves still land on whole gibsons.',
      on: fluidWalk,
      set: (v) => useFluidWalk.getState().set(v),
    },
    // WALK's sync limit (store/walkLimits.ts): since 2026-11-22 only the
    // fluid pause, at 21 moves ahead of your chain, back on at 15. The
    // parked LOSING SYNC warning's line opens the menu here
    // (hud/settingsLink.ts).
    {
      id: WALK_LIMITS_ROW,
      title: WALK_LIMITS_TITLE,
      hint: WALK_LIMITS_HINT,
      on: walkLimits,
      set: (v) => useLayers.getState().setLayer('walkLimits', v),
    },
    // The whole chain's trail, off by default since 2026-12-14; while it is off, the switch under it draws the last
    // 1,000 movements (on by default) or, off too, no trail at all (store/trailSwitch.ts). Both kept per identity.
    {
      id: 'view-chain-trail',
      title: 'Chain trail',
      hint: 'The red line of your movement history.',
      on: trailFull,
      set: (v) => chainTrail.set(v),
    },
    ...(trailFull ? [] : [{
      id: CHAIN_TRAIL_RECENT_ROW,
      title: CHAIN_TRAIL_RECENT_TITLE,
      on: trailRecent,
      set: (v: boolean) => chainTrailRecent.set(v),
      sub: true,
    }]),
    // The outline of you at your chain's proven head while WALK runs ahead,
    // and the box lit round each move as it lands (scene/Avatar.tsx,
    // scene/CrossingFlash.tsx). Off by default (owner, 2026-12-02), kept per
    // identity in IndexedDB (store/chainSettleSwitch.ts); drawing only.
    {
      id: 'view-chain-settle',
      title: CHAIN_SETTLE_TITLE,
      hint: CHAIN_SETTLE_HINT,
      on: chainSettle,
      set: (v) => setChainSettleShown(v),
    },
    // Off by default (arkinox, 2026-11-12); a saved ON is kept (useCyberspace loadShowSecrets).
    {
      id: 'view-region-keys',
      title: 'Region keys',
      hint: 'Green cages on the regions you hold keys for.',
      on: showSecrets,
      set: (v) => useCyberspace.getState().setShowSecrets(v),
    },
    // On by default. Off draws every shard face exactly its own color, as
    // the world always had it (scene/headlamp.ts), and with Block shading
    // the lamp at your eye on TERRAIN's blocks is only a glimmer
    // (terrain/terrainMaterial.ts EYE_GLIMMER).
    {
      id: 'view-headlamp',
      title: 'Headlamp',
      hint: 'Light shards and nearby blocks from your view.',
      on: headlamp,
      set: (v) => useLayers.getState().setLayer('headlamp', v),
    },
    // Each hidden sound and its rings: blue where it plays at full volume,
    // red where it falls silent (DECK-0007 `fade`, `fade-end`;
    // scene/AudioSpheres.tsx). Sound spheres until arkinox renamed it, off by
    // default (2026-11-22); drawing only, every sound still plays. Both show
    // while audio is placed in BUILD.
    {
      id: 'view-spatial-audio',
      title: SPATIAL_AUDIO_TITLE,
      hint: SPATIAL_AUDIO_HINT,
      on: spatialAudio,
      set: (v) => useLayers.getState().setLayer('spatialAudio', v),
    },
    // The halos round a POINTS object's points, LIGHT or FOG (DECK-0003
    // §1.16; scene/PointBillboards.tsx). On by default; off for a slow phone.
    // The workshop's bench draws them either way, so an author sees them.
    {
      id: 'view-glow',
      title: 'Glow',
      hint: 'Light and fog that objects cast.',
      on: glow,
      set: (v) => useLayers.getState().setLayer('glow', v),
    },
    // TERRAIN's blocks darkened by the light that reaches them: caves, creases
    // and corners darker, glowing blocks lighting what is round them
    // (lib/terrain/light.ts; owner, 2026-11-26). On by default; off draws them
    // fully lit as before and works out no light, for a slow phone.
    {
      id: 'view-block-shading',
      title: 'Block shading',
      hint: 'Darker caves and corners.',
      on: blockShading,
      set: (v) => useLayers.getState().setLayer('blockShading', v),
    },
    // The game's short sounds through lib/sfx.ts, the bounce's boing among
    // them (owner, 2026-11-24). On by default, kept per identity in
    // IndexedDB (store/sfxSwitch.ts). MUTE ALL silences them too.
    {
      id: 'view-sfx',
      title: SFX_TITLE,
      hint: SFX_HINT,
      on: sfxOn,
      set: (v) => setSfxOn(v),
    },
    // MUTE ALL, the same switch as NOW PLAYING's: this device's own, and the one way back when the chips are folded.
    {
      id: 'view-mute-all',
      title: MUTE_ALL_TITLE,
      hint: MUTE_ALL_HINT,
      on: muteAll,
      set: (v) => { if (v !== useSoundMutes.getState().master) toggleMasterMute() },
    },
    // TERRAIN asks before a smash that will not compile and would break rare
    // recipe materials or a game recipe built wrong (lib/blueprint/smashConfirm.ts;
    // owner's lost Glowcore, 2026-11-28). On by default, kept per identity in
    // IndexedDB; the confirm's "Don't ask again" turns it off.
    {
      id: 'view-smash-ask',
      title: SMASH_ASK_TITLE_ROW,
      hint: SMASH_ASK_HINT,
      on: smashAsk,
      set: (v) => setSmashAsking(v),
    },
    // People pointers lived here until 2026-12-10: the sector chip's eyes replaced it (owner, item #14; store/avatarHide.ts).
    // The 3D view alone while the menu is closed; a tap where the menu button
    // sits brings the whole HUD back for a few seconds, a key that button
    // (hud/noHud.ts; owner, 2026-12-03 and 2026-12-10). Off by default, kept
    // per identity in IndexedDB.
    {
      id: 'view-no-hud',
      title: NO_HUD_TITLE,
      hint: NO_HUD_HINT,
      on: noHudOn,
      set: (v) => noHud.set(v),
    },
    // XOR BITS under the status row: the pending move's cost in bits (hud/BitReadout.tsx; owner, 2026-12-03). Off by
    // default, kept per identity in IndexedDB under a key of its own, so an older choice is never read as this one.
    {
      id: 'view-xor-bits',
      title: XOR_BITS_TITLE,
      hint: XOR_BITS_HINT,
      on: xorBitsOn,
      set: (v) => xorBits.set(v),
    },
    // Every chunk outline (scene/ChunkOutlines.tsx: the boxes in reach, SURVEY's box, the blue plots, the gold saved
    // chunks), and the glow wall at the edge of the chunk you stand in (scene/ChunkWall.tsx). Both on by default, kept per
    // identity in IndexedDB; drawing only: reach, SURVEY, DEVELOP and STAY IN THIS CHUNK work the same either way, and
    // STAY's locked wall shows either way.
    {
      id: CHUNK_OUTLINES_ROW,
      title: CHUNK_OUTLINES_TITLE,
      on: chunkOutlinesOn,
      set: (v) => chunkOutlines.set(v),
    },
    {
      id: CHUNK_WALLS_ROW,
      title: CHUNK_WALLS_TITLE,
      on: chunkWallsOn,
      set: (v) => chunkWalls.set(v),
    },
    // What people near you see of you between your moves (store/liveState.ts). On by default, sent only while LIVE and
    // kept per identity in IndexedDB; off, they see your moves as they land on your chain, and you still see
    // those who are sharing with each other near you (somebody nobody else is there for sends nothing).
    {
      id: LIVE_MOVEMENT_ROW,
      title: LIVE_MOVEMENT_TITLE,
      hint: LIVE_MOVEMENT_HINT,
      on: liveMovement,
      set: setLiveShare,
    },
    // Your list of hidden things, saved to the relay encrypted to you, so every
    // device signed in as you lists it (store/hidesSync.ts; owner ruling,
    // 2026-11-15). On by default; off keeps the list on this device.
    {
      id: 'view-hides-sync',
      title: 'Sync hidden list',
      hint: hidesSync && (hidesStatus === 'unsupported' || hidesStatus === 'error') && hidesNote ? hidesNote : 'Your hidden things on every device signed in as you.',
      on: hidesSync,
      set: (v) => useHidesSync.getState().setEnabled(v),
    },
    // Your MINING stats, saved to the relay encrypted to you, so every device
    // signed in as you shows the same totals (store/miningStats.ts; owner,
    // 2026-11-27). On by default; off keeps them on this device.
    {
      id: 'view-mining-sync',
      title: 'Sync mining stats',
      hint: 'Your MINING stats on every device signed in as you.',
      on: miningSync,
      set: (v) => useMiningStats.getState().setEnabled(v),
    },
    // Your TERRAIN inventory, saved to the relay encrypted to you, so every
    // device signed in as you holds the same (store/inventorySync.ts; owner,
    // 2026-11-28). On by default; off keeps it on this device.
    {
      id: 'view-inventory-sync',
      title: 'Sync inventory',
      hint: 'Your TERRAIN blocks, Compiler and Quarry Charges on every device signed in as you.',
      on: inventorySync,
      set: (v) => useInventorySync.getState().setEnabled(v),
    },
    // The chunks you starred on a survey card, saved to the relay encrypted to
    // you, so every device signed in as you lists them (store/starredChunks.ts;
    // owner, 2026-11-28). On by default; off keeps them on this device.
    {
      id: 'view-starred-sync',
      title: 'Sync starred chunks',
      hint: starredSync && (starredStatus === 'unsupported' || starredStatus === 'error') && starredNote ? starredNote : 'Your saved chunks on every device signed in as you.',
      on: starredSync,
      set: (v) => useStarredChunks.getState().setEnabled(v),
    },
  ]

  const byId = new Map(rows.map((r) => [r.id, r]))
  const grouped = new Set(SETTINGS_GROUPS.flatMap((g) => g.rows))
  const ungrouped = rows.filter((r) => !grouped.has(r.id)).map((r) => r.id)
  const all = ungrouped.length ? [...SETTINGS_GROUPS, { id: 'other', title: 'Other', rows: ungrouped }] : SETTINGS_GROUPS
  // The newcomer view: Interface alone, and Mute all under Effects while it is on, so it can be turned off there too.
  const groups = plain
    ? all.filter((g) => g.id === 'interface' || (g.id === 'effects' && muteAll)).map((g) => (g.id === 'effects' ? { ...g, rows: ['view-mute-all'] } : g))
    : all

  return (
    <section className="panel panel--view">
      <header className="panel__head">
        <h2>Settings</h2>
      </header>
      {groups.map((g, i) => (
        <Fragment key={g.id}>
          {i > 0 && <hr className="view__rule" />}
          <div className="view__group" role="group" aria-labelledby={`view-group-${g.id}`}>
            <h3 className="view__subhead" id={`view-group-${g.id}`}>{g.title}</h3>
            {g.id === 'interface' && <NewcomerSetting />}
            {g.rows.map((id) => byId.get(id)).filter((r): r is ViewRow => r !== undefined).map((r) => (
              <Field key={r.id} id={r.id} label={r.title} hint={r.hint} className={r.sub ? 'ui-field--sub' : undefined}>
                <Switch id={r.id} checked={r.on} onCheckedChange={r.set} />
              </Field>
            ))}
            {g.id === 'protocol' && <FarTerrainSetting />}
            {g.id === 'interface' && <PortraitFovSetting />}
            {g.id === 'interface' && <CyberspaceLinksSetting />}
          </div>
        </Fragment>
      ))}
      <Explanation>
        Each switch turns one thing on or off, and the choice is kept on this
        device. Protocol visualization draws what the protocol is doing around
        you. It changes only what this device draws: nothing there moves you
        or your cursor, or changes a proof or your chain. Chain trail draws
        your whole movement history as a red line. While it is off, Show only
        last 1,000 movements draws just your last 1,000 moves; turn that off
        too and no trail is drawn or worked out at all. Both are kept for
        each identity you sign in as. Chain settling shows your moves
        landing on your chain: while you walk ahead of it, a faint outline of
        you stands where your chain is, and each move that lands lights
        the box its proof covered. It is off unless you turn it on, and kept
        for each identity you sign in as. Terrain dots color each cell by
        its terrain K, how much work a hop there has to compute, from navy for
        the least through teal, green and amber to hot pink for the most;
        turning them off also stops the terrain scan. hX boxes are the nested
        power-of-two boundaries around you, named by their heights (h3, h4, h5
        and up); a move that crosses a higher one costs more work. hX
        boundaries shows walls in first person on the faces of h13 and larger
        boxes near you, in the color of that box and labeled with its height.
        Far terrain draws blocks a long way off as simplified copies in their
        own colors, out to the distance you set; 0 turns it off. The blocks
        themselves are the same at any setting.
        Chunk outlines draws the edges of chunks: the faint boxes around the
        chunks you can reach, the brighter box on the chunk SURVEY would fill,
        the blue outline of each developed plot and the gold outline of each
        chunk you saved. Chunk walls up close draws the glowing wall at the
        edge of the chunk you stand in as you get near it. Turned off, they
        are only hidden: what you can reach, SURVEY and DEVELOP work the same,
        a chunk still lights up while you hold SURVEY or DEVELOP on it, and
        while STAY IN THIS CHUNK is on its locked wall still shows. Both are
        kept for each identity you sign in as.
        Region keys
        draws a green cage around each region you hold the key for. Spatial
        Audio shows each hidden sound you have found or placed, its box and
        the rings around it: inside the blue rings it plays at full volume,
        and it fades to silence at the red ones. It is off unless you
        turn it on, and shows while you place a sound in BUILD; a sound whose
        card you open, or that you VIEW, shows until you close it or look
        away. Either way every sound still plays.
        Movement changes how WALK moves, never what a proof is. Gravity in
        WALK makes you fall, land and jump. Hard Mode Gravity keeps gravity on
        even when there is nothing below to catch your fall. Fluid WALK lets
        you hold to glide; moves still land on whole gibsons.
        Optimize chain turns Fluid WALK off for you when you get 21 moves
        ahead of your chain, and back on once you are 15 or fewer ahead, if
        you had it on. You keep walking the whole time: without fluid, WALK
        takes straighter paths, so it makes fewer moves and your chain catches
        up. Turning Fluid WALK off yourself while it is paused keeps it off.
        Turned off, Fluid WALK never pauses, and the CHAIN chip still shows
        how far ahead you are. If your chain falls far behind and something
        interrupts it, like closing the tab or losing connection, moves that
        have not reached your chain can be lost.
        Share live movement
        shows people near you how you walk, turn and fly, and which tool or
        block is in your hand, as it happens. It is sent only while you are
        LIVE and somebody is near, only people who know the place you are in
        can read it, and the relay keeps none of it. Turned off, people see
        you where your moves land on your chain, as they always could, and you
        see people live only while they share with somebody else near you. It
        never changes your chain. It is kept for each identity you sign in as.
        In Interface, Screen picks how much the screen shows: everything, or
        the newcomer view, which shows only what the tour has reached, with
        plain names on the buttons. Look sphere in WALK puts a ball in the bottom right while
        you walk: drag it to look around, as a drag on the scene does.
        No HUD hides everything but the scene
        while the menu is closed. Press any key, or tap where the menu button
        sits, and the menu button shows for a few seconds; press it then to
        open the menu, where everything is back. It is kept for each
        identity you sign in as. Field of view (portrait) sets how wide the
        view is while the screen is taller than wide, in degrees across:
        higher shows more around you and makes things smaller, lower shows
        less and makes them bigger. The slider goes only as far as your
        screen can show, and the number is the angle you really get, with
        how tall the view is under it. Held sideways, on a computer and on Cyberspace TV the view keeps
        its usual angle. RESET goes back to the usual view. It is kept for
        each identity you sign in as. Open cyberspace links here asks your
        browser to open web+cyberspace: links in ONOSENDAI: tap one in
        another app or page and the place opens here, as a /C/ link would.
        Your browser asks you first, and only browsers that can do it show
        the row. An installed ONOSENDAI takes these links without it.
        In Effects, Headlamp lights shards from your view, as a flashlight would:
        a face turned away from you, or far off, is darker, so shapes of one
        color show their depth; off, every face is exactly its own color.
        Glow draws the light or fog some objects cast around their points;
        turn it off if a slow phone struggles. The workshop still shows glow
        on the object you are making. Hide avatar in WALK takes your own
        avatar out of the way while you walk in first person, where the
        camera sits inside it. Sound effects plays the game's short sounds,
        like the boing when you bounce on a shard; turn it off for quiet. It
        is kept for each identity you sign in as. Mute all silences these
        sounds and all hidden audio, whoever is signed in on this device, but
        not TV. It is the same switch as MUTE ALL in NOW PLAYING. While it is
        on and nothing plays, a crossed-out speaker stays with the chips at
        the top left: tap it to turn Mute all off.
        In Sync, Sync hidden list is the one switch here that reaches the relay.
        Your list of hidden things is saved to the relay, encrypted so only
        you can read it. Any device signed in as you shows the same list and
        can open what is in it. Nothing is saved while you are LOCAL. If your
        signer cannot encrypt for you (it has no NIP-44), the list stays on
        this device. Turn it off to keep the list on this device only.
        Sync mining stats and Sync starred chunks save your MINING numbers and
        the chunks you starred the same way, encrypted so only you can read
        them; where a starred chunk is never leaves the sealed record.
      </Explanation>
    </section>
  )
}
