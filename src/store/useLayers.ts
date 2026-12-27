/**
 * useLayers.ts - which optional scene layers are drawn, per device.
 *
 * Two layers can be turned off from the View panel (hud/ViewPanel.tsx): the
 * terrain dots (the terrain K field, scene/ShaderPointField.tsx) and the hX
 * concentric boxes (the nested aligned-subtree cells around the anchor,
 * scene/Rooms.tsx). Both default on, which is the look the scene has
 * always had. A third, walkAvatarHidden, hides your own avatar while WALK
 * puts the camera inside it (arkinox, 2026-10-13); it defaults off, so a
 * walk shows what sticks out of you until you say otherwise. A fourth,
 * walkLookSphere, is the ball in the bottom right that WALK looks around with
 * (hud/WalkLookSphere.tsx; arkinox, 2026-10-23); it was on by default and since
 * 2026-11-29 is off for new devices (owner request), see walkLookSphereStored. A fifth,
 * headlamp, shades the world's shards as if lit from the camera
 * (scene/headlamp.ts; arkinox, 2026-10-23); it defaults on, and off draws
 * them unlit, exactly as before. A sixth, spatialAudio, draws each
 * hidden sound in the world: its box with the music note and the rings
 * of its spheres (FADE START blue, FADE END red), DECK-0007 `fade` (scene/AudioSpheres.tsx,
 * scene/WorldMessages.tsx). It was audioSpheres, the rings alone, on by
 * default (arkinox, 2026-11-01); since 2026-11-22 it is the Settings row
 * "Spatial Audio", off by default, and hides the boxes too (arkinox: "It
 * should be off by default, hiding the sound blocks and their spheres"). It
 * is drawing only: every sound still plays and fades as before
 * (scene/HiddenAudio.tsx never reads it). A seventh, glow, draws the halos round a POINTS object's points
 * (DECK-0003 §1.16; scene/PointBillboards.tsx) in the world and in games, for
 * slow phones; it defaults on, and the workshop's bench draws them either
 * way. An eighth, blockShading, darkens TERRAIN's blocks by the light that
 * reaches them (lib/terrain/light.ts; owner, 2026-11-26: more darkness and
 * depth in chunks); it defaults on, and off draws every block fully lit,
 * as before, and works out no light. A ninth, hxWalls, the Settings row
 * "hX boundaries" (owner, 2026-12-06: "show an hX wall whenever it's above h12
 * in first person"), draws a wall in WALK at each nearby 2^X line with X 13 or
 * more, in its hX box's colour and labelled with its height
 * (scene/HxWall.tsx); it defaults on. A tenth, nebulas, the
 * Settings row "Nebulas" (arkinox, 2026-12-14), draws a cloud wherever the
 * terrain's K is extreme, blue at low K and red at high K, from the same
 * volume the dots draw (scene/TerrainNebula.tsx); it defaults on, and the
 * volume is scanned while either the dots or the nebulas are on. An eleventh,
 * sprites, the Settings row "Sprites" (arkinox, 2026-12-19), draws the
 * wildlife of cyberspace (DECK-0011; scene/Sprites.tsx); it defaults on, and
 * reads no terrain volume. A twelfth, blockStars, the Settings row "Block
 * stars" (owner, 2026-12-27), draws the Bitcoin blocks nearest you as distant
 * stars (scene/BlockStars.tsx); it defaults on, saved before or after. These are view
 * preferences only: nothing about the proof, the movement, the cursor or the
 * chain reads them.
 *
 * One more is kept here as a device setting, though it is not a layer:
 * walkLimits, WALK's sync limit (arkinox, 2026-11-18: "maybe sync loss
 * warning should be a setting"), the Settings row Optimize chain (named
 * "Pause fluid walk when your chain falls behind" earlier on 2026-11-22). On, the default, fluid WALK
 * switches itself off 21 events ahead of your chain and back on at 15
 * (store/fluidSwitch.ts fluidPauseCheck); the slowdown and the LOSING SYNC
 * warning it also turned on are parked (store/walkLimits.ts
 * SYNC_SLOWDOWN_ON). Off, fluid WALK runs as far ahead as you like. It
 * changes how the walk moves, never a proof, an event or the chain's rules.
 *
 * Kept in localStorage so the choice survives a reload on this device. Every
 * read and write is guarded: with storage blocked (private mode, an odd
 * embedding, tests under node) both layers read on and a toggle still works
 * for the visit.
 */

import { create } from 'zustand'

export type SceneLayer = 'dots' | 'boxes' | 'walkAvatarHidden' | 'walkLookSphere' | 'headlamp' | 'spatialAudio' | 'glow' | 'walkLimits' | 'blockShading' | 'hxWalls' | 'nebulas' | 'sprites' | 'blockStars'

export type SceneLayers = Record<SceneLayer, boolean>

export const LAYERS_KEY = 'onosendai:layers'

export const DEFAULT_LAYERS: SceneLayers = { dots: true, boxes: true, walkAvatarHidden: false, walkLookSphere: false, headlamp: true, spatialAudio: false, glow: true, walkLimits: true, blockShading: true, hxWalls: true, nebulas: true, sprites: true, blockStars: true }

/**
 * Spatial Audio as stored: on only when the Spatial Audio switch itself was
 * turned on (a stored `spatialAudio: true`). The old Sound spheres flag,
 * `audioSpheres`, is not carried over. It was on by default, and every
 * toggle of any switch here saved every flag, so a stored `audioSpheres:
 * true` is what nearly every device that ever touched a switch has; it
 * cannot tell a player who chose the rings from one who never looked, and
 * the only way to have chosen it on was to turn it off and back on. Reading
 * it as a choice would keep the old look for almost everyone, so everyone
 * starts at the new default, off, and the next save drops the old flag.
 */
export function spatialAudioStored(p: Partial<Record<string, unknown>> | null | undefined): boolean {
  return p?.spatialAudio === true
}

/**
 * The look sphere as stored. Every save writes every flag, so a stored blob
 * always says what the player had. The sphere defaults off for a new device:
 * no stored blob at all. A blob that has no walkLookSphere key is older than
 * this setting's default change and belongs to an existing player, who keeps
 * the sphere they have always had (on). An explicit true or false is honoured;
 * anything else odd reads as on, as it always did. A drag on the scene looks
 * either way, so off loses nothing.
 */
export function walkLookSphereStored(p: Partial<Record<string, unknown>> | null | undefined): boolean {
  if (!p || !('walkLookSphere' in p)) return true
  return p.walkLookSphere !== false
}

/**
 * Whether the terrain volume is wanted at all: the dots and the nebulas are
 * drawn from the same one (scene/Scene.tsx TerrainField), so either keeps it
 * scanned, and only both off suspends it, as a hyperspace view does.
 */
export function terrainVolumeWanted(l: Pick<SceneLayers, 'dots' | 'nebulas'>): boolean {
  return l.dots || l.nebulas
}

/** The stored choice, or the defaults when there is none or it cannot be read. */
export function loadLayers(): SceneLayers {
  try {
    const raw = localStorage.getItem(LAYERS_KEY)
    if (!raw) return { ...DEFAULT_LAYERS }
    const p = JSON.parse(raw) as Partial<Record<SceneLayer, unknown>> | null
    return {
      // Only an explicit false turns a layer off; anything else is the default.
      dots: p?.dots !== false,
      boxes: p?.boxes !== false,
      // Off unless explicitly on.
      walkAvatarHidden: p?.walkAvatarHidden === true,
      // Off for a new device (no blob, handled above); an existing blob keeps it on unless off.
      walkLookSphere: walkLookSphereStored(p),
      // On unless explicitly off, as the dots and boxes are.
      headlamp: p?.headlamp !== false,
      // Off unless explicitly on (spatialAudioStored).
      spatialAudio: spatialAudioStored(p),
      // On unless explicitly off.
      glow: p?.glow !== false,
      // WALK's sync limit: on unless explicitly off, as it always was.
      walkLimits: p?.walkLimits !== false,
      // Block shading: on unless explicitly off.
      blockShading: p?.blockShading !== false,
      // hX boundaries: on unless explicitly off.
      hxWalls: p?.hxWalls !== false,
      // Nebulas: on unless explicitly off. Saved before they existed, they follow the dots: a device that turned
      // the dots off to spare its CPU keeps the terrain volume suspended (Scene.tsx). New devices: on (above).
      nebulas: p?.nebulas === undefined ? p?.dots !== false : p.nebulas !== false,
      // Sprites: on unless explicitly off. Saved before they existed, they follow the nebulas (which follow the
      // dots): a device that turned those off to spare itself is not handed a new layer to draw.
      sprites: p?.sprites === undefined ? (p?.nebulas === undefined ? p?.dots !== false : p.nebulas !== false) : p.sprites !== false,
      // Block stars: on unless explicitly off, for every device, whatever it saved before they existed.
      blockStars: p?.blockStars !== false,
    }
  } catch {
    return { ...DEFAULT_LAYERS }
  }
}

export function saveLayers(layers: SceneLayers): void {
  try { localStorage.setItem(LAYERS_KEY, JSON.stringify(layers)) } catch { /* storage blocked: kept in memory for this visit */ }
}

interface LayersState extends SceneLayers {
  setLayer: (layer: SceneLayer, on: boolean) => void
  toggleLayer: (layer: SceneLayer) => void
}

export const useLayers = create<LayersState>((set, get) => {
  const put = (layer: SceneLayer, on: boolean): void => {
    const next = { dots: get().dots, boxes: get().boxes, walkAvatarHidden: get().walkAvatarHidden, walkLookSphere: get().walkLookSphere, headlamp: get().headlamp, spatialAudio: get().spatialAudio, glow: get().glow, walkLimits: get().walkLimits, blockShading: get().blockShading, hxWalls: get().hxWalls, nebulas: get().nebulas, sprites: get().sprites, blockStars: get().blockStars, [layer]: on }
    set({ [layer]: on })
    saveLayers(next)
  }
  return {
    ...loadLayers(),
    setLayer: put,
    toggleLayer: (layer) => put(layer, !get()[layer]),
  }
})

// DEV window handle, the house pattern (__store, __shards): the browser captures flip a switch (points glow GLOW_OFF).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __layers?: unknown }).__layers = useLayers
}
