/**
 * TerrainLayer.tsx - the field's blocks in the cyberspace scene, in every
 * mode (owner, 2026-11-24: "the blocks are visible even when you exit
 * TERRAIN mode"), and TERRAIN's body, eye and block cursor while it is on.
 *
 * The chunks. Each loaded chunk with blocks (store/useTerrain.ts: the
 * surveyed chunks near your avatar, out to the device's ring,
 * terrain/fieldRing.ts, and in TERRAIN the 3 by 3 by 3 round the
 * body) is one mesh, greedily meshed in the blocks worker and meshed again
 * only when it or a neighbour's border changed, at most two at a time. A
 * chunk's mesh is placed as the scene places everything, against the
 * anchor at the zoom (lib/space.ts cellOffset: the gibson at q spans q to
 * q + 1 and the anchor's cell is centred on 0), so it stands where its
 * gibsons are at any zoom; past MAX_SCALE it is too small to see and is not
 * drawn. Frustum culled by its own bounds. What is drawn is what is stored:
 * no skin over a chunk's edge.
 *
 * The light. With Block shading on (Settings, Effects), each chunk's light
 * (lib/terrain/light.ts) is worked out in the blocks worker from the chunk
 * and its 26 neighbours, again only when a change could reach it, nearest
 * the eye first, and handed to the chunk's material as a 3D texture
 * (terrain/terrainMaterial.ts). A chunk drawn for the first time waits for
 * its light, so it never shows lit and then darkens, and its light waits for
 * the neighbours still to come round it (up to LIGHT_WAIT_MS), which would
 * otherwise count as open space for a moment; one whose light is being
 * worked out again keeps the light it had. Off, no light is worked out or
 * kept at all, and every chunk draws fully lit. A glowing block in hand in
 * TERRAIN lights the blocks round your eye too (scene/heldLight.ts), worked
 * out on the page only when your eye moves into another cell.
 *
 * The glow. Ordinary rock writes the world's untagged colour (alpha 0, as a
 * shard face does), which the world bloom skips (scene/worldBloom.tsx); the
 * glowing texels of Glowcore, Gibsonite, the Relic shard, Prismite and the
 * embers in Cinderrock write alpha 1, so they feed the bloom for real, while
 * GLOW is on in Settings (store/useLayers.ts glow).
 *
 * TERRAIN is WALK with block tools (store/useTerrain.ts): the camera and
 * the walker are WALK's. Here are only its marks, in the field's frame: the
 * block cursor on what the cross (or the mouse, or a tap) points at within
 * CURSOR_REACH (a plain outline, no glow), what a smash there would take
 * (SmashPreview.tsx), the chunks in reach and the chunk SURVEY would fill
 * (lit while SURVEY is held: SurveyGlow.tsx), the edge of the chunk you
 * stand in as you near it (ChunkWall.tsx);
 * and a press waiting from the HUD is done here, where the camera is.
 */

import { ParkedShip } from './ships/ParkedShip'
import { PadBlocks } from './PadBlocks'
import { padAimAt } from '../lib/ships/workPad'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, EdgesGeometry, Group, InterleavedBuffer, InterleavedBufferAttribute, LineBasicMaterial, Matrix4, Mesh,
  MeshBasicMaterial, Raycaster, Sphere, Vector2, Vector3, type Data3DTexture, type LineSegments, type Object3D, type Ray, type ShaderMaterial,
} from 'three'
import { aheadTurned, airRefusal, cellInReach, headNow, lookGone, lookingBack, lookMoved, offsetOf, slotInReach, surveyTarget, terrainSession, useTerrain, type AirAim, type TerrainSession } from '../store/useTerrain'
import { cursorLeads, lookCentre, lookPending, noteLook, resetLook } from '../terrain/lookCentre'
import { AIM_COLORS, aimAt, sceneDraws, sharedKeys } from '../store/terrainShare'
import { useCyberspace, ownStand } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { aimTest, raycast, type RayHit } from '../lib/terrain/raycast'
import { mainCell, terrainCursor, trackEye } from '../lib/terrain/terrainCursor'
import { following, seatAimOf, toolsRest } from '../store/followView'
import { eyePoint, followCam } from './followCam'
import { CURSOR_REACH, stampOf, TerrainWorld, type ChunkSlot } from '../lib/terrain/world'
import { borderSlab, FLOATS_PER_VERTEX, type Borders } from '../lib/terrain/mesh'
import { lightChunkAsync, meshChunkAsync } from '../lib/terrain/blocksClient'
import { noteFlying, workersNow } from '../lib/terrain/fieldWorkers'
import { shipFlight } from '../lib/ships/flight'
import { blockKind, clearTable, EMPTY, seeThroughTable, solid as isSolid } from '../lib/terrain/blocks'
import { aroundIndex, lightTables, shadedColumns } from '../lib/terrain/light'
import { chunkField, placeOf, slotHasCraft } from '../lib/materials/craft/field'
import { askOf } from '../lib/materials/craft/limit'
import { Retries } from '../lib/terrain/retries'
import { crafted, type CraftField } from '../lib/materials/craft/cells'
import { CraftGhost } from './CraftGhost'
import { terrainInput } from '../terrain/terrainInput'
import { blockDropped, chunkDrawn, chunkNear, lightTexture, makeTerrainMaterial, seamsHeld, type ChunkMaterials, type FieldReach, type SeamWatch } from '../terrain/terrainMaterial'
import { craftMark, craftMeshes, craftStruggles } from '../terrain/craftMaterial'
import { craftLooks, type CraftAsk } from '../terrain/craftBudget'
import { vineFrame, vinesOn, type ChunkVines } from '../terrain/mossVines'
import { comesIn, fieldRing, setAheadEdge } from '../terrain/fieldRing'
import { ahead, beside, chunkMode, chunkRank, drawnFull, fullEnd, meshWanted, noteAhead, noteSeen, noteView, onScreen } from '../terrain/ahead'
import { dropFaces, faceTo, keepFaces, type Faces } from './chunkFaces'
import { headlampUniforms } from './headlamp'
import { NO_BLOOM_BLEND } from './shardFaces'
import { mineOnWell, placeOnWell, resetWellNudge, wellAim, wellCellAt, wellCursor, wellLook, wellPending, wellShardAim, wellAirRefusal, wellPlaceAim, type WellAim } from '../store/wellBuilds'
import { alignedOrigin } from '../store/useCyberspace'
import type { Position, ViewAxes } from '../lib/space'
import { committedAnchor, committedScale } from '../lib/renderFrame'
import { TapOccluder } from './TapOccluder'
import { tapClaimNearer } from './TapTarget'
import { spriteTakesPress } from './sprites/spriteTap'
import { spritePressTook } from './sprites/spritePress'
import { SmashFx } from './SmashFx'
import { QuarryFx } from './QuarryFx'
import { LooseFx } from './LooseFx'
import { HammerPickup } from './HammerPickup'
import { SwarmFx } from './SwarmFx'
import { SeatMarks } from './SeatMarks'
import { GatlingFx } from './GatlingFx'
import { UtilityFx } from './UtilityFx'
import { SmashKick } from './SmashKick'
import { LaunchKick } from './LaunchKick'
import { SmashPreview } from './SmashPreview'
import { pickToy } from './toySpots'
import { usePrizePick } from '../store/usePrizePick'
import { useAirPlace } from '../store/useAirPlace'
import { airPlacing } from '../store/airSwitch'
import { SurveyGlow } from './SurveyGlow'
import { ChunkWall } from './ChunkWall'
import { StarredChunkMarks } from './StarredChunkMarks'
import { ChunkFarCubes } from './ChunkFarCubes'
import { FarCopies } from './FarCopies'
import { FAR_EDGE_DIM, farOn, isFullShown, noteFullShown } from '../terrain/farTerrain'
import { setNebulaFrontTargets } from './nebulaDraw'
import { PlotOutline } from './PlotOutline'
import { airCellInto, bodyCells, type Cell } from '../lib/terrain/airPlace'
import { isQuarry, placeable } from '../lib/terrain/terrainDb'
import { placeHeldFromMain } from '../store/hotbarPlace'
import { aimFollows, followCross } from '../store/mainPlace'
import { ITEM_ORANGE } from '../lib/blueprint/itemMark'
import { useSurveyHold } from '../terrain/surveyHold'
import { edgeSegments, outlineLines, outlineMaterial as sharedOutline, sizeOutline } from './hiddenParts'
import { HeldLightDriver, eyeCell, type HeldFrame } from './heldLight'
import { heldLightSource } from '../lib/terrain/heldLight'
import { tvIsOn } from '../store/tvOn'
import { lockSwallowedPress } from '../hooks/useMouseLock'
import { ChunkOutlines } from './ChunkOutlines'
import { shipDrive } from '../lib/ships/drive'
import { useShip } from '../store/useShip'
import { keepOutOfMirror } from './wellMirror'
import { lineUpOnWell, placePendingOnWell, wellQuarters, wellSpot, wellTakesPlacing } from '../store/wellShardTurn'
import { setWellSpot, wellTakes } from '../store/wellTakes'
import { buildAt } from '../lib/buildCursor'
import { wellBuildOn } from '../lib/wellGrid/switch'

/** Chunks meshing at once. */
const meshInFlight = (): number => Math.max(2, workersNow())
let seeThrough: Uint8Array | null = null
/** Chunks' light being worked out at once. */
const LIGHT_IN_FLIGHT = 2
/** The longest a chunk's light waits for neighbours still to come. */
const LIGHT_WAIT_MS = 1500
/** And one that is not beside you, where a moment of light through a chunk not there yet is not seen, and coming sooner is. */
const LIGHT_WAIT_FAR_MS = 200
/**
 * A chunk lit already is lit again (a neighbour came or went) after every one still dark, and at most this often: while
 * land arrives each of its 26 neighbours asks for it. Beside you sooner; the first time you mine there, at once.
 */
const RELIGHT_NEAR_MS = 250
const RELIGHT_FAR_MS = 700
/** How long a chunk's far copy has to be there before its real blocks begin to leave it. */
const LEAVE_AFTER_MS = 350
/**
 * However many workers hand chunks in at once, a frame takes this many new ones in, and shows this many for the first
 * time (which is when their 1.4 MB go to the graphics card); the rest wait a frame each, the first wanted first. A chunk
 * meshed again in place (you mined in it) is not new: REMESH_PER_FRAME.
 */
const LAND_PER_FRAME = 1
const REMESH_PER_FRAME = 2
/** How long a chunk drawn for the first time takes to come in, a few blocks at a time (terrain/terrainMaterial.ts `appear`). */
export const APPEAR_MS = 450

/** Which ids let light through, for a chunk's shaded columns (lib/terrain/light.ts). */
let passTable: Uint8Array | null = null

/**
 * Whether any of a chunk's 26 neighbours is still to come: held but not yet
 * generated, and being generated now or due to be (yours, or someone's
 * shared, store/useTerrain.ts sync), so it would read as open space.
 */
function neighbourPending(s: TerrainSession, slot: ChunkSlot, shared: ReadonlySet<string>): boolean {
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy && !dz) continue
    const n = s.world.slotAt(slot.off[0] + dx, slot.off[1] + dy, slot.off[2] + dz)
    // Leaning ahead: only one the field is to hold now, none left out for lying aside.
    if (n && !n.blocks && n.inSpace && (s.building.has(n.key) || ((s.surveyedKeys.has(n.key) || shared.has(n.key)) && (!ahead.on || drawnFull(n.off, false))))) return true
  }
  return false
}

/** The eye in the field's frame, for the light's order. */
const eyeField = new Matrix4()
/** The field's frame inverted, for the camera's target (lookCell); worked out again when the frame is. */
const lookInverse = new Matrix4()
const lookAt = new Vector3()
/** The camera in the field's frame (cs offsets), each frame: seams inside the rock are folded away only while it is near enough (terrain/terrainMaterial.ts seamCut). */
const eyeAtV = new Vector3()
/** The way the camera looks, in the field's frame. */
const aheadDir = new Vector3()
const viewRight = new Vector3()
const viewUp = new Vector3()
/** The time share at which three's smoothstep is `v`: where a fade broken off half way goes on from. */
const backTo = (v: number): number => 0.5 - Math.sin(Math.asin(1 - 2 * Math.min(1, Math.max(0, v))) / 3)
/** Your own eye in cs offsets, not the camera behind you (scene/followCam.ts): what crafted pieces are near is judged from it. */
const craftEyeV = new Vector3()

/**
 * The look centre's gibson's centre in cs offsets (terrain/lookCentre.ts), or
 * null: none, or one too far from the field's origin to be held as numbers
 * (the field starts again only round your head).
 */
export function lookCell(s: Pick<TerrainSession, 'world' | 'plane'>): [number, number, number] | null {
  const look = lookCentre(s.plane)
  if (!look) return null
  // Worked out again only when the centre or the field changes (every frame asks).
  if (lookMemo.look === look && lookMemo.world === s.world) return lookMemo.cell
  const o = offsetOf(s, look)
  const cell: [number, number, number] | null = o.some((v) => !Number.isFinite(v) || Math.abs(v) > 2 ** 30) ? null : [o[0] + 0.5, o[1] + 0.5, o[2] + 0.5]
  lookMemo.look = look; lookMemo.world = s.world; lookMemo.cell = cell
  return cell
}
const lookMemo: { look: Position | null; world: unknown; cell: [number, number, number] | null } = { look: null, world: null, cell: null }

/** A chunk's light on the GPU, and its two materials reading it. */
interface ChunkLight { tex: Data3DTexture; mats: ChunkMaterials }

/** Past this zoom a chunk (32 gibsons) is a few pixels at most: not drawn. */
export const MAX_SCALE = 6

/**
 * Each drawn chunk's light, its stored bytes (lib/terrain/light.ts), for what is drawn over the blocks and must look lit
 * as they are (scene/LooseFx.tsx). None for a chunk drawn in full light (Block shading off, or not worked out yet).
 */
export const chunkLights = new WeakMap<object, Uint8Array>()
/** Counts every change to chunkLights (a chunk's light set, worked out again or let go): what reads it again only on a change (scene/quarryDrops.ts). */
export const chunkLightsEpoch = { n: 0 }

/**
 * What the cursor points at now, for the HUD and the buttons (MINE and PLACE
 * act on it); with no block in reach, the ghost at arm's length PLACE would
 * fill (`air`, lib/terrain/airPlace.ts), while a block is in hand.
 */
export { terrainCursor } from '../lib/terrain/terrainCursor'

/**
 * The field's frame in the scene: a cs offset from the field's origin
 * (continuous, the cell d spanning d to d + 1) to render space, at the zoom,
 * against the anchor's aligned origin (lib/space.ts cellOffset), through the
 * view's axes. `shift` moves the frame's origin by whole gibsons first (a
 * chunk's corner).
 *
 * Against the anchor the scene was last committed with (lib/renderFrame.ts),
 * as the camera and every shard are: the store's anchor moves when a step
 * settles, a commit before the scene does, and blocks placed against it
 * jumped for a frame at every settle while the rest of the world stayed
 * (owner, 2026-11-24: "the whole world of blocks just shifted for a frame or two").
 */
export function fieldMatrix(s: Pick<TerrainSession, 'world'>, axes: ViewAxes, scaleExp: number, out: Matrix4, shift: readonly [number, number, number] = [0, 0, 0]): Matrix4 {
  return originMatrix(s.world.origin, axes, scaleExp, out, shift)
}

/**
 * The same frame for any origin in gibsons (fieldMatrix's, from the field's
 * origin): Cyberspace TV places each chunk it draws from the chunk's own
 * corner (scene/TvTerrain.tsx).
 */
export function originMatrix(o: Position, axes: ViewAxes, scaleExp: number, out: Matrix4, shift: readonly [number, number, number] = [0, 0, 0]): Matrix4 {
  const origin = alignedOrigin(drawnAnchor(), scaleExp)
  const k = 1 / 2 ** scaleExp
  const cols = [new Vector3(), new Vector3(), new Vector3()]
  const t = [0, 0, 0]
  ;[axes.right, axes.up, axes.out].forEach((a, i) => {
    const csi = a.axis === 'x' ? 0 : a.axis === 'y' ? 1 : 2
    cols[csi].setComponent(i, a.dir * k)
    const b = o[a.axis] + BigInt(shift[csi]) - origin[a.axis]
    t[i] = a.dir * (Number(b) * k - 0.5)
  })
  out.makeBasis(cols[0], cols[1], cols[2])
  out.setPosition(t[0], t[1], t[2])
  return out
}

/**
 * Whether your own field's blocks are drawn: a field in the plane you are in,
 * at a zoom where a chunk is more than a few pixels, and never while
 * Cyberspace TV is on, which draws the tape's blocks round its avatar
 * instead (scene/TvTerrain.tsx). The TV scene does not mount this layer at
 * all (Scene.tsx); this keeps your field off TV however it is mounted.
 */
export function fieldVisible(s: Pick<TerrainSession, 'plane'> | null, plane: number, zoom: number, tvOn: boolean): boolean {
  return !!s && !tvOn && s.plane === plane && zoom <= MAX_SCALE
}

/** The anchor the scene on screen is drawn against: the committed one, the store's before the first commit. */
export function drawnAnchor(): Position {
  return committedAnchor() ?? useCyberspace.getState().anchor
}

/** The zoom the scene on screen is drawn at, likewise. */
export function drawnScale(): number {
  return committedScale() ?? useCyberspace.getState().scaleExp
}

/** The borders a chunk's mesh reads from its neighbours (mesh.ts Borders). */
export function bordersOf(world: TerrainWorld, slot: ChunkSlot): Borders {
  const out: Array<Uint8Array | null> = []
  const steps: Array<[number, number, number]> = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]]
  steps.forEach(([ax, ay, az], face) => {
    const n = world.slotAt(slot.off[0] + ax, slot.off[1] + ay, slot.off[2] + az)
    out.push(n?.blocks ? borderSlab(n.blocks, face ^ 1) : null)
  })
  return out as Borders
}

/** A chunk's crafted cells with the blocks round them, as their shapes are worked out from (lib/materials/craft/field.ts). */
function craftFieldOf(world: TerrainWorld, slot: ChunkSlot): CraftField {
  const around: Array<Uint8Array | null> = new Array(27).fill(null)
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) around[aroundIndex(dx, dy, dz)] = world.slotAt(slot.off[0] + dx, slot.off[1] + dy, slot.off[2] + dz)?.blocks ?? null
  return chunkField(around, placeOf(slot.base))
}

/** Which of a chunk's materials a mesh of it wears: its rock's, its see-through blocks', or its crafted pieces'. */
export function wears(m: Mesh, p: ChunkMaterials): ShaderMaterial {
  const c = craftMark(m)
  if (c) return c.glass ? p.craft().glass : p.craft().solid
  return m.renderOrder ? p.clearMaterial : p.material
}
/** As a mesh wears it: in a list where its groups say what is drawn (scene/chunkFaces.ts). */
const dressed = (m: Mesh, p: ChunkMaterials): ShaderMaterial | ShaderMaterial[] => (craftMark(m) ? wears(m, p) : [wears(m, p)])

function Chunks({ axes }: { axes: ViewAxes }): JSX.Element {
  const group = useRef<Group>(null)
  const made = useMemo(() => makeTerrainMaterial(), [])
  const meshes = useRef(new Map<ChunkSlot, Mesh[]>())
  const inFlight = useRef(new Set<ChunkSlot>())
  const lights = useRef(new Map<ChunkSlot, ChunkLight>())
  const lightFlight = useRef(new Set<ChunkSlot>())
  /** Chunks drawn for the first time while Block shading is on, hidden until their light comes. */
  const waiting = useRef(new Set<ChunkSlot>())
  /** You, in cs offsets (your gibson's centre), as the edge of the blocks held is measured from. */
  const youAt = useRef<[number, number, number]>([0, 0, 0])
  /** The look centre likewise (terrain/lookCentre.ts), or null: the edge is measured from the nearer of the two. */
  const lookAtCell = useRef<[number, number, number] | null>(null)
  /** The camera in cs offsets, filled in place each frame (eyeAtV). */
  const eyeAt = useRef<[number, number, number]>([0, 0, 0])
  /** What seamsHeld is told each frame, filled in place. */
  const seamWatch = useRef<SeamWatch>({ hidden: 0, meshing: 0, appearing: 0, eyeInRock: false })
  const reach = useRef<FieldReach>({ fogNear: 0, fogFar: 0, fogColor: new Color(0, 0, 0), lampReach: null, youCell: youAt.current, lookCell: null })
  /** The gibson the camera's target was last in (cs offsets) and the position made for it: a new one only when it moves to another. */
  const targetWas = useRef<{ cell: [number, number, number]; at: Position | null; field: unknown }>({ cell: [NaN, NaN, NaN], at: null, field: null })
  /** The cursor and head last measured, and whether the cursor was out of your chunk then. */
  const cursorWas = useRef<{ at: Position | null; head: Position | null; away: boolean }>({ at: null, head: null, away: false })
  /** What noteLook was last told: asked again only when one of them changes, or a change waits on the target's rest. */
  const lookTold = useRef<{ target: Position | null; head: Position | null; plane: number }>({ target: null, head: null, plane: -1 })
  /** The head `youAt` was last worked out from, and in which field: worked out again only when either changes. */
  const youFrom = useRef<{ head: unknown; field: unknown }>({ head: null, field: null })
  /** A chunk's meshes shown unless it waits for its light or lies wholly past the edge of the blocks held round you (all background there). */
  const showChunk = (slot: ChunkSlot, ms: readonly Mesh[] = meshes.current.get(slot) ?? []): void => {
    const way = coming.current.get(slot)
    // While the field leans ahead each chunk comes and goes whole, by its rank (terrain/ahead.ts); one on its way out is still drawn.
    const on = !waiting.current.has(slot) && (ahead.on ? fullNow.current.has(slot) || way === 'out' : chunkDrawn(slot.off, youAt.current, lookAtCell.current))
    const first = on && !chunkMode.old && ms.length > 0 && !sent.current.has(slot)
    if (first && sends.current <= 0) { toSend.current.add(slot); for (const m of ms) m.visible = false; noteFullShown(slot, false); return }
    // Sent to the graphics card now, in view or not, so that a quick look round finds it there and sends nothing.
    if (first) { sends.current--; sent.current.add(slot); for (const m of ms) { m.frustumCulled = false; uncull.current.push(m) } }
    for (const m of ms) m.visible = on
    // Its far copy is drawn cell by cell only once all its real blocks are on screen (terrain/farTerrain.ts).
    noteFullShown(slot, on && way !== 'out' && ms.length > 0 && appearFor(slot).value >= 1)
    // Coming in from when it is first seen.
    if (on && appearing.current.get(slot) === null) appearing.current.set(slot, performance.now())
  }
  /** The chunks whose mesh has been drawn once, those waiting for their first turn, how many turns this frame has left, and the meshes sent this frame. */
  const sent = useRef(new WeakSet<ChunkSlot>())
  const toSend = useRef(new Set<ChunkSlot>())
  const sends = useRef(0)
  const uncull = useRef<Mesh[]>([])
  /** Meshes handed in and not taken in yet (LAND_PER_FRAME). */
  const landing = useRef(new Map<ChunkSlot, () => void>())
  /** The chunks drawn in full while the field leans ahead, and those on their way in or out. */
  const fullNow = useRef(new Set<ChunkSlot>())
  const coming = useRef(new Map<ChunkSlot, 'in' | 'out'>())
  const halfWas = useRef(0)
  const aheadFor = useRef<{ version: number; at: number }>({ version: -1, at: 0 })
  /** Each chunk's solid mesh, for the ways of facing it draws (scene/chunkFaces.ts). */
  const facing = useRef(new Map<ChunkSlot, Faces>())
  /** The version of its own blocks each chunk was last meshed from, and whether it has see-through blocks on its border: only then does a neighbour matter to it. */
  const meshedFrom = useRef(new WeakMap<ChunkSlot, { version: number; border: boolean }>())
  /** When each chunk's light was last asked for. */
  const litAt = useRef(new WeakMap<ChunkSlot, number>())
  const seesThrough = useMemo(() => seeThroughTable(), [])
  const clearAtBorder = (blocks: Uint8Array): boolean => {
    for (let f = 0; f < 6; f++) { const slab = borderSlab(blocks, f); for (let i = 0; i < slab.length; i++) if (slab[i] !== 0 && seesThrough[slab[i]]) return true }
    return false
  }
  const dropMesh = (slot: ChunkSlot, g: Group | null): void => {
    for (const m of meshes.current.get(slot) ?? []) { g?.remove(m); m.geometry.dispose() }
    meshes.current.delete(slot)
    const f = facing.current.get(slot)
    if (f) { dropFaces(f); facing.current.delete(slot) }
    sent.current.delete(slot); toSend.current.delete(slot)
  }
  /** Which chunks are drawn in full now (terrain/ahead.ts drawnFull), and the ones that change set on their way. */
  const lean = (s: TerrainSession, now: number): void => {
    const full = fullNow.current
    for (const slot of s.world.chunks.values()) {
      if (!slot.blocks) continue
      // On the screen now: it keeps its place in the budget a while after it leaves (terrain/ahead.ts SEEN_HOLD_MS).
      if (onScreen(slot.off)) noteSeen(slot.off, now)
      const was = full.has(slot), is = drawnFull(slot.off, was)
      if (is === was) continue
      // Its mesh or its light may be owed from while it was not wanted.
      seen.current = -1
      const has = meshes.current.has(slot), a = appearFor(slot)
      if (is) {
        full.add(slot)
        // Beside you at once, as ever; further, a few blocks at a time from as much as is there.
        if (beside(slot.off) || !has) { coming.current.delete(slot); appearing.current.delete(slot); a.value = 1 }
        else { if (coming.current.get(slot) !== 'out') a.value = 0; coming.current.set(slot, 'in'); appearing.current.set(slot, now - backTo(a.value) * APPEAR_MS) }
      } else {
        full.delete(slot)
        if (has && meshes.current.get(slot)!.some((m) => m.visible)) { coming.current.set(slot, 'out'); appearing.current.set(slot, now + (a.value >= 1 ? LEAVE_AFTER_MS : -backTo(1 - a.value) * APPEAR_MS)) }
        else { coming.current.delete(slot); appearing.current.delete(slot) }
      }
      showChunk(slot)
    }
    for (const slot of full) if (s.world.chunks.get(slot.off.join(',')) !== slot) full.delete(slot)
  }
  const reveal = (slot: ChunkSlot): void => {
    if (!waiting.current.delete(slot)) return
    showChunk(slot)
  }
  /** The chunks that hold crafted pieces: what each asks for and how it is drawn (terrain/craftBudget.ts); `craftSeen`, the eye's cell and the field's version that was last worked out for. */
  const crafts = useRef(new Map<ChunkSlot, CraftAsk>())
  const craftSeen = useRef('')
  /** Each chunk's Mossweave vines (terrain/mossVines.ts), one instanced draw, none drawn past VINE_FADE. */
  const vines = useRef(new Map<ChunkSlot, ChunkVines>())
  /** Chunks whose mesh or light failed, and when each may be asked for again. */
  const missed = useRef({ mesh: new Retries<ChunkSlot>(), light: new Retries<ChunkSlot>() })
  /** Each chunk's `appear` (terrain/terrainMaterial.ts), shared by every pair of materials it is drawn with. */
  const appearOf = useRef(new WeakMap<ChunkSlot, { value: number }>())
  const appearFor = (slot: ChunkSlot): { value: number } => {
    let a = appearOf.current.get(slot)
    if (!a) { a = { value: 1 }; appearOf.current.set(slot, a) }
    return a
  }
  /** Chunks coming in: since when (ms), or null until they are first shown (one waiting for its light starts when it comes). */
  const appearing = useRef(new Map<ChunkSlot, number | null>())
  const shaded = useRef(new WeakMap<ChunkSlot, { version: number; cols: Uint8Array }>())
  /** When a chunk's light was first held back for neighbours still to come. */
  const heldSince = useRef(new WeakMap<ChunkSlot, number>())
  /** When the soonest held-back light stops waiting: the scheduling looks again then, not every frame. */
  const holdUntil = useRef<number | null>(null)
  const seen = useRef(-1)
  const shadingWas = useRef(false)
  const placedFor = useRef('')
  const field = useRef<TerrainSession | null>(null)
  // A glowing block in hand: its light round your eye (scene/heldLight.ts), and the field's frame and eye cell it is placed by.
  const held = useMemo(() => new HeldLightDriver(made), [made])
  const heldField = useRef(new Matrix4())
  const heldEye = useRef<[number, number, number]>([NaN, NaN, NaN])
  /** What each frame tells it, filled in place: nothing is made per frame. */
  const heldAsk = useRef<HeldFrame>({ world: null, version: 0, glow: null, shading: false, eye: heldEye.current })
  useEffect(() => {
    // The dev probe (scripts/held-light-shots.mjs reads it): only in the dev build, only where there is a page.
    if (!import.meta.env.DEV || typeof window === 'undefined') return
    const w = window as unknown as { __heldLight?: HeldLightDriver }
    w.__heldLight = held
    return () => { delete w.__heldLight }
  }, [held])
  const dropLight = (slot: ChunkSlot): void => {
    const l = lights.current.get(slot)
    if (!l) return
    l.tex.dispose(); l.mats.dispose()
    lights.current.delete(slot)
    chunkLights.delete(slot)
    chunkLightsEpoch.n++
  }
  /**
   * A chunk's materials with no light of its own (full light: Block shading
   * off, or before its light comes): its own pair all the same, so the shader
   * knows where the chunk is and can drop its blocks at the edge
   * (terrain/terrainMaterial.ts). One program with every other chunk's.
   */
  const plain = useRef(new Map<ChunkSlot, ChunkMaterials>())
  const dropPlain = (slot: ChunkSlot): void => {
    const p = plain.current.get(slot)
    if (!p) return
    p.dispose()
    plain.current.delete(slot)
  }
  /** The materials a chunk draws with now: its light's, or its plain pair. */
  const matsFor = (slot: ChunkSlot): ChunkMaterials => {
    const lit = lights.current.get(slot)
    if (lit) return lit.mats
    let p = plain.current.get(slot)
    if (!p) { p = made.forChunk(null, slot.off, appearFor(slot)); plain.current.set(slot, p) }
    return p
  }
  // No look centre once the field is gone from the scene: the chunks held for it go (one sync, only if there was one;
  // none waits on a timer, which would land on whatever field is there by then).
  useEffect(() => () => { lookGone(resetLook()) }, [])
  // The chunks of blocks drawn, for a nebula to lie over (nebulaDraw setNebulaFrontTargets): none once they go.
  const nebulaOwner = useRef({})
  useEffect(() => { const o = nebulaOwner.current; return () => setNebulaFrontTargets(o, 0) }, [])
  useEffect(() => () => {
    for (const slot of [...meshes.current.keys()]) dropMesh(slot, null)
    for (const slot of [...lights.current.keys()]) dropLight(slot)
    for (const slot of [...plain.current.keys()]) dropPlain(slot)
    made.dispose()
    noteAhead(false, [0, 0, 0], [0, 0, 0], false, 2, 0); setAheadEdge(null)
    // No frame will say that the ship has stopped: the extra workers go now.
    noteFlying(null, Infinity)
  }, [made])
  useFrame((state, dt) => {
    const g = group.current
    if (!g) return
    const s = terrainSession
    const cs = useCyberspace.getState()
    sends.current = LAND_PER_FRAME
    for (const m of uncull.current) m.frustumCulled = true
    uncull.current.length = 0
    // A new field (another identity, another plane): what the old one drew goes.
    if (field.current !== s) {
      for (const slot of [...meshes.current.keys()]) dropMesh(slot, g)
      fullNow.current.clear(); coming.current.clear(); aheadFor.current.version = -1
      for (const slot of landing.current.keys()) inFlight.current.delete(slot)
      landing.current.clear()
      crafts.current.clear()
      missed.current.mesh.clear()
      missed.current.light.clear()
      for (const slot of [...lights.current.keys()]) dropLight(slot)
      for (const slot of [...plain.current.keys()]) dropPlain(slot)
      waiting.current.clear()
      appearing.current.clear()
      field.current = s
      seen.current = -1
      placedFor.current = ''
    }
    const zoom = drawnScale()
    const show = fieldVisible(s, cs.plane, zoom, tvIsOn())
    g.visible = show
    // Extra workers only for land that is drawn: none over TV, or zoomed out past the blocks.
    noteFlying(chunkMode.old || !show || !shipDrive.seated ? null : shipFlight.speed, performance.now())
    setNebulaFrontTargets(nebulaOwner.current, show ? meshes.current.size : 0)
    if (!s || !show) {
      if ((lookCentre(cs.plane) || lookPending()) && noteLook(null, headNow(), cs.plane, performance.now())) lookMoved()
      lookTold.current.target = null
      return
    }
    const layers = useLayers.getState()
    const shading = layers.blockShading
    const unit = 2 ** -zoom
    made.setView(unit, layers.glow, shading, layers.headlamp)
    if (shading !== shadingWas.current) {
      shadingWas.current = shading
      seen.current = -1
      if (!shading) {
        // Off: nothing waits, and no light is kept; on again, every chunk's light is worked out afresh.
        for (const slot of [...waiting.current]) reveal(slot)
        for (const slot of [...lights.current.keys()]) dropLight(slot)
        for (const [slot, ms] of meshes.current) { const p = matsFor(slot); for (const m of ms) m.material = dressed(m, p) }
        for (const slot of s.world.slots) if (slot.blocks) slot.lightDirty = true
      }
    }
    // Placed again when the drawn anchor, the zoom or the axes change.
    const a = drawnAnchor()
    const place = `${a.x},${a.y},${a.z}|${zoom}|${axes.right.axis}${axes.right.dir}${axes.up.axis}${axes.up.dir}${axes.out.axis}${axes.out.dir}`
    const replace = place !== placedFor.current
    placedFor.current = place
    // Chunks let go: their meshes and light go.
    for (const slot of [...meshes.current.keys()]) {
      if (s.world.chunks.get(slot.off.join(',')) === slot && slot.blocks) continue
      dropMesh(slot, g)
      waiting.current.delete(slot)
      appearing.current.delete(slot)
      coming.current.delete(slot)
      crafts.current.delete(slot)
      missed.current.mesh.done(slot)
      missed.current.light.done(slot)
    }
    for (const slot of landing.current.keys()) if (s.world.chunks.get(slot.off.join(',')) !== slot) { landing.current.delete(slot); inFlight.current.delete(slot) }
    for (const slot of [...lights.current.keys()]) if (s.world.chunks.get(slot.off.join(',')) !== slot || !slot.blocks) dropLight(slot)
    for (const slot of [...plain.current.keys()]) if (!meshes.current.has(slot) && !inFlight.current.has(slot)) dropPlain(slot)
    if (replace) for (const [slot, ms] of meshes.current) for (const m of ms) { fieldMatrix(s, axes, zoom, m.matrix, [32 * slot.off[0], 32 * slot.off[1], 32 * slot.off[2]]); m.matrixWorldNeedsUpdate = true }
    if (replace) { fieldMatrix(s, axes, zoom, heldField.current); lookInverse.copy(heldField.current).invert() }
    // How far the blocks are seen: the scene's fog and the shards' headlamp (what every shard wears), and the edge of the blocks held round you.
    const head = headNow()
    const at = youAt.current
    let moved = false
    if (head !== youFrom.current.head || s !== youFrom.current.field) {
      youFrom.current.head = head; youFrom.current.field = s
      const you = offsetOf(s, head)
      moved = you[0] + 0.5 !== at[0] || you[1] + 0.5 !== at[1] || you[2] + 0.5 !== at[2]
      at[0] = you[0] + 0.5; at[1] = you[1] + 0.5; at[2] = you[2] + 0.5
    }
    // Where you look: the cursor (VIEW's, what HOP HERE goes to) when it is out of your chunk, else the orbit's target.
    // Never in first-person WALK, where the camera is your eye. A second centre for the field when it is far from you
    // (terrain/lookCentre.ts).
    const controls = state.controls as unknown as { target?: Vector3 } | null
    let target: Position | null = null
    const cur = cs.walking ? null : cs.cursor
    const cw = cursorWas.current
    if (cur && (cur !== cw.at || head !== cw.head)) { cw.at = cur; cw.head = head; cw.away = cursorLeads(cur, head) }
    if (cur && cw.away) target = cur
    else if (!cs.walking && controls?.target) {
      lookAt.copy(controls.target).applyMatrix4(lookInverse)
      const tw = targetWas.current
      const cx = Math.floor(lookAt.x), cy = Math.floor(lookAt.y), cz = Math.floor(lookAt.z)
      if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(cz) && Math.abs(cx) <= 2 ** 30 && Math.abs(cy) <= 2 ** 30 && Math.abs(cz) <= 2 ** 30) {
        if (cx !== tw.cell[0] || cy !== tw.cell[1] || cz !== tw.cell[2] || tw.field !== s) {
          const o = s.world.origin
          tw.cell = [cx, cy, cz]; tw.field = s
          tw.at = { x: o.x + BigInt(cx), y: o.y + BigInt(cy), z: o.z + BigInt(cz) }
        }
        target = tw.at
      }
    }
    const told = lookTold.current
    if (target !== told.target || head !== told.head || s.plane !== told.plane || lookPending()) {
      told.target = target; told.head = head; told.plane = s.plane
      if (noteLook(target, head, s.plane, performance.now())) lookMoved()
    }
    const lc = lookCell(s)
    const lw = lookAtCell.current
    if ((lc === null) !== (lw === null) || (lc && lw && (lc[0] !== lw[0] || lc[1] !== lw[1] || lc[2] !== lw[2]))) { lookAtCell.current = lc; moved = true }
    const r = reach.current
    r.lookCell = lookAtCell.current
    eyeAtV.copy(state.camera.position).applyMatrix4(lookInverse)
    r.eyeAt = Number.isFinite(eyeAtV.x) && Number.isFinite(eyeAtV.y) && Number.isFinite(eyeAtV.z) ? eyeAtV.toArray(eyeAt.current) : null
    // The way ahead, while you walk or fly in first person or follow behind yourself: what is drawn in full leans that way (terrain/ahead.ts).
    const nowMs = performance.now()
    state.camera.getWorldDirection(aheadDir).transformDirection(lookInverse)
    // The screen as it is, to every corner (terrain/ahead.ts onScreen): only the order chunks are made in and who keeps a place in the budget, never their detail.
    if (r.eyeAt) {
      const cam = state.camera as { fov?: number; aspect?: number; zoom?: number }
      const ty = typeof cam.fov === 'number' ? Math.tan((cam.fov * Math.PI) / 360) / (cam.zoom || 1) : 1
      const tx = ty * (typeof cam.aspect === 'number' && cam.aspect > 0 ? cam.aspect : state.size.width / Math.max(1, state.size.height))
      viewRight.setFromMatrixColumn(state.camera.matrixWorld, 0).transformDirection(lookInverse)
      viewUp.setFromMatrixColumn(state.camera.matrixWorld, 1).transformDirection(lookInverse)
      noteView([r.eyeAt[0] / 32, r.eyeAt[1] / 32, r.eyeAt[2] / 32], [aheadDir.x, aheadDir.y, aheadDir.z], [viewRight.x, viewRight.y, viewRight.z], [viewUp.x, viewUp.y, viewUp.z], tx, ty, nowMs)
    }
    const leans = !chunkMode.old && cs.walking && r.lookCell === null && cs.atHead()
    const leant = ahead.on
    const turned = noteAhead(leans, [aheadDir.x, aheadDir.y, aheadDir.z], [at[0] / 32, at[1] / 32, at[2] / 32], shipDrive.seated, fieldRing(), nowMs)
    if (turned) { setAheadEdge(ahead.on ? fullEnd() : null); seen.current = -1 }
    // Leaning begins (HOP to walking, a view of elsewhere closed): what is on screen is in already, and stays or leaves from there.
    if (ahead.on && !leant) for (const [slot, ms] of meshes.current) if (ms.some((m) => m.visible)) fullNow.current.add(slot)
    // Half a chunk on, or turned: the field looks again at what it holds.
    const half = ahead.on ? Math.floor(at[0] / 16) + 31 * Math.floor(at[1] / 16) + 1009 * Math.floor(at[2] / 16) : 0
    if (turned || half !== halfWas.current) { halfWas.current = half; aheadTurned(turned) }
    const af = aheadFor.current
    if (ahead.on ? turned || moved || af.version !== ahead.version || nowMs - af.at >= 100 : af.version !== ahead.version) {
      af.at = nowMs
      if (ahead.on) { lean(s, nowMs); af.version = ahead.version }
      else {
        af.version = ahead.version
        fullNow.current.clear()
        for (const [slot] of coming.current) { appearFor(slot).value = 1; appearing.current.delete(slot) }
        coming.current.clear()
        for (const [slot, ms] of meshes.current) showChunk(slot, ms)
      }
    }
    for (const [slot, f] of facing.current) faceTo(f, slot.off, r.eyeAt)
    // Every seam drawn while the blocks are not at rest, or from inside the rock (terrain/terrainMaterial.ts seamsHeld).
    const watch = seamWatch.current
    watch.hidden = waiting.current.size
    watch.meshing = inFlight.current.size
    if (watch.meshing === 0) for (const sl of s.world.slots) if (sl.dirty && sl.blocks) { watch.meshing = 1; break }
    watch.appearing = appearing.current.size
    watch.eyeInRock = r.eyeAt !== null && cellReaders(s).solid(Math.floor(eyeAtV.x), Math.floor(eyeAtV.y), Math.floor(eyeAtV.z))
    // Leaning ahead no block is dropped by distance, and a chunk's own border faces are always there: only from inside the rock is a seam seen.
    if (ahead.on) { watch.hidden = 0; watch.meshing = 0; watch.appearing = 0 }
    r.seamsHeld = seamsHeld(watch)
    const fog = state.scene.fog as { near?: number; far?: number; color?: Color } | null
    if (fog && typeof fog.near === 'number' && typeof fog.far === 'number' && fog.far > fog.near) {
      r.fogNear = fog.near / unit
      r.fogFar = fog.far / unit
      if (fog.color) r.fogColor.copy(fog.color)
    } else {
      // No fog in the scene: none on the blocks either, as none on the shards.
      r.fogNear = 1e9; r.fogFar = 2e9
    }
    r.lampReach = headlampUniforms.uHeadlamp.value > 0.5 ? headlampUniforms.uHeadlampReach.value : null
    // With far copies past the band the blocks dim less across it: no black box waits there (terrain/farTerrain.ts).
    r.edgeDim = farOn() ? FAR_EDGE_DIM : undefined
    made.setReach(r)
    if (moved) for (const [slot, ms] of meshes.current) showChunk(slot, ms)
    craftEyeV.copy(eyePoint(state.camera)).applyMatrix4(lookInverse)
    const craftEye: [number, number, number] | null = Number.isFinite(craftEyeV.x + craftEyeV.y + craftEyeV.z) ? [craftEyeV.x, craftEyeV.y, craftEyeV.z] : null
    // Each chunk's crafted pieces as the eye's place and the whole view's limit have them: one to be drawn another way is meshed again.
    if (vines.current.size) vineFrame(state.size.height * state.viewport.dpr)
    if (crafts.current.size) {
      craftStruggles(dt)
      const eyeCellNow = craftEye ? `${Math.floor(craftEye[0] / 2)},${Math.floor(craftEye[1] / 2)},${Math.floor(craftEye[2] / 2)}|${s.version}|${crafts.current.size}` : ''
      if (craftEye && eyeCellNow !== craftSeen.current) {
        craftSeen.current = eyeCellNow
        for (const [slot, c] of crafts.current) if (s.world.chunks.get(slot.off.join(',')) === slot) c.away = chunkNear(slot.off, craftEye); else crafts.current.delete(slot)
        for (const [slot, look] of craftLooks(crafts.current)) if (look !== crafts.current.get(slot)!.look && !slot.dirty) { slot.dirty = true; seen.current = -1 }
        for (const [slot, v] of vines.current) v.cut([craftEye[0] - 32 * slot.off[0], craftEye[1] - 32 * slot.off[1], craftEye[2] - 32 * slot.off[2]])
      }
    }
    // The chunks coming in (few, and none most frames).
    if (appearing.current.size) {
      const now = performance.now()
      for (const [slot, since] of appearing.current) {
        if (since === null) continue
        const t = Math.max(0, Math.min(1, (now - since) / APPEAR_MS)), share = t * t * (3 - 2 * t)
        const out = coming.current.get(slot) === 'out'
        appearFor(slot).value = out ? 1 - share : share
        if (t >= 1) { appearing.current.delete(slot); coming.current.delete(slot); showChunk(slot) }
      }
    }
    // What the workers handed in: a chunk a frame, and those waiting to be shown for the first time.
    if (landing.current.size) {
      let fresh = LAND_PER_FRAME, again = REMESH_PER_FRAME
      for (const slot of inOrder([...landing.current.keys()], s)) {
        if (meshes.current.has(slot) ? again-- <= 0 : fresh-- <= 0) continue
        const land = landing.current.get(slot)!
        landing.current.delete(slot)
        land()
      }
    }
    if (toSend.current.size && sends.current > 0) for (const slot of inOrder([...toSend.current], s)) {
      if (sends.current <= 0) break
      toSend.current.delete(slot)
      if (meshes.current.has(slot)) showChunk(slot)
    }
    const st = useTerrain.getState()
    const ask = heldAsk.current
    ask.world = st.active ? s.world : null
    ask.version = s.version
    ask.glow = st.active ? heldLightSource(st.inventory) : null
    ask.shading = shading
    // Round your eye, not round the camera behind you (scene/followCam.ts).
    ask.eye = eyeCell(eyePoint(state.camera), heldField.current, heldEye.current)
    held.frame(ask)
    const now = performance.now()
    const holdOver = holdUntil.current !== null && now >= holdUntil.current
    if (s.version === seen.current && inFlight.current.size === 0 && lightFlight.current.size === 0 && !holdOver) return
    seen.current = s.version
    // A light held back for neighbours still to come is looked at again when its wait runs out (or sooner, when the field changes), and so is a chunk that failed.
    holdUntil.current = shading ? scheduleLight(s, state.camera.position) : null
    const { mesh: missedMesh, light: missedLight } = missed.current
    for (const at of [missedMesh.next(now), missedLight.next(now)]) if (at !== null) holdUntil.current = Math.min(holdUntil.current ?? Infinity, at)
    const line = inFlight.current.size < meshInFlight() ? s.world.dirtySlots().filter((slot) => {
      if (inFlight.current.has(slot)) return false
      if (!missedMesh.ready(slot, now, (sl) => stampOf(s.world, sl))) return false
      // A neighbour came or went, and nothing of this one's own: its mesh is right as it is. Not where it holds crafted pieces: their shapes follow the cells across the border.
      const from = meshedFrom.current.get(slot)
      if (!chunkMode.old && from && from.version === slot.version && !from.border && !slot.crafted) { slot.dirty = false; return false }
      return !ahead.on || meshWanted(slot.off)
    }) : []
    // The nearest first, the way ahead before the sides, what is behind you last.
    if (!chunkMode.old) inOrder(line, s)
    for (const slot of line) {
      if (inFlight.current.size >= meshInFlight()) break
      slot.dirty = false
      const version = slot.version, border = clearAtBorder(slot.blocks!), stamp = stampOf(s.world, slot)
      inFlight.current.add(slot)
      slot.crafted = slotHasCraft(slot)
      let craft: CraftField | undefined
      if (slot.crafted) {
        const field = craftFieldOf(s.world, slot), had = crafts.current.get(slot)
        crafts.current.set(slot, { ...askOf(field, (seeThrough ??= clearTable())), away: craftEye ? chunkNear(slot.off, craftEye) : 0, look: had?.look ?? null })
        const look = craftLooks(crafts.current).get(slot)!
        crafts.current.get(slot)!.look = look
        craftSeen.current = ''
        // Its own shapes, unless there is no room for them or they have failed: then as every other block.
        if (look !== 'blocks' && missedMesh.times(slot) < 2) craft = look === 'near' ? field : { ...field, look }
      } else crafts.current.delete(slot)
      void meshChunkAsync(slot.blocks!, bordersOf(s.world, slot), craft, !chunkMode.old).then((m) => {
        missedMesh.done(slot)
        const land = (): void => {
          inFlight.current.delete(slot)
          seen.current = -1
          if (terrainSession !== s || s.world.chunks.get(slot.off.join(',')) !== slot) return
          meshedFrom.current.set(slot, { version, border })
          const old = meshes.current.get(slot)
          const wasSent = sent.current.has(slot)
          if (old) dropMesh(slot, g)
          // Meshed again in place: shown at once, never a hole while it waits for a turn.
          if (old && wasSent) sent.current.add(slot)
          if (m.quads === 0 && !m.craft) { noteFullShown(slot, false); return }
          const made2: Mesh[] = []
          const lit = lights.current.get(slot)
          // Drawn for the first time past the old ring of two: it comes in a few blocks at a time (terrain/terrainMaterial.ts
          // `appear`, terrain/fieldRing.ts comesIn). Nearer, at once: your own edits show as they land.
          if (!old && (ahead.on ? !beside(slot.off) : comesIn(slot.off, youAt.current))) { appearFor(slot).value = 0; appearing.current.set(slot, null) }
          // First drawn with Block shading on: hidden until its light comes (a chunk meshed again while it waits keeps waiting).
          if (useLayers.getState().blockShading && !lit && (!old || waiting.current.has(slot))) waiting.current.add(slot)
          // The solid blocks, then the see-through ones (drawn after, blended over what is behind).
          for (const [vertices, indices, material, order] of [[m.vertices, m.indices, matsFor(slot).material, 0], [m.clearVertices, m.clearIndices, matsFor(slot).clearMaterial, 1]] as const) {
            if (indices.length === 0) continue
            const geo = new BufferGeometry()
            const ib = new InterleavedBuffer(vertices, FLOATS_PER_VERTEX)
            geo.setAttribute('position', new InterleavedBufferAttribute(ib, 3, 0))
            geo.setAttribute('tile', new InterleavedBufferAttribute(ib, 1, 3))
            geo.setAttribute('face', new InterleavedBufferAttribute(ib, 1, 4))
            geo.setIndex(new BufferAttribute(indices, 1))
            if (order === 0 && m.laid) {
              const f = keepFaces(geo, m.laid.starts, m.laid.all)
              facing.current.set(slot, f)
              faceTo(f, slot.off, reach.current.eyeAt ?? null)
            } else geo.addGroup(0, indices.length, 0)
            const ball = order === 0 ? m.ball : m.clearBall
            if (ball) geo.boundingSphere = new Sphere(new Vector3(ball.x, ball.y, ball.z), ball.r)
            else geo.computeBoundingSphere()
            // A list of one, so that the groups say what is drawn.
            const mesh = new Mesh(geo, [material])
            mesh.matrixAutoUpdate = false
            mesh.renderOrder = order
            fieldMatrix(s, axes, drawnScale(), mesh.matrix, [32 * slot.off[0], 32 * slot.off[1], 32 * slot.off[2]])
            mesh.name = `terrain-chunk-${slot.key}${order ? '-clear' : ''}`
            g.add(mesh)
            made2.push(mesh)
          }
          if (m.craft) {
            for (const mesh of craftMeshes(m.craft, matsFor(slot).craft())) {
              mesh.matrixAutoUpdate = false
              fieldMatrix(s, axes, drawnScale(), mesh.matrix, [32 * slot.off[0], 32 * slot.off[1], 32 * slot.off[2]])
              mesh.name = `terrain-craft-${slot.key}`
              g.add(mesh)
              made2.push(mesh)
              // The Mossweave's vines ride on its own mesh, shown, hidden and let go with it.
              if (m.craft.vines && !vines.current.has(slot)) {
                // Never at the cost of the chunk: vines that cannot be made are left out (vinesOn).
                const v = vinesOn(mesh, m.craft.vines, matsFor(slot).craft().solid.uniforms, Number.isFinite(craftEyeV.x + craftEyeV.y + craftEyeV.z) ? [craftEyeV.x - 32 * slot.off[0], craftEyeV.y - 32 * slot.off[1], craftEyeV.z - 32 * slot.off[2]] : null, (w) => { if (vines.current.get(slot) === w) vines.current.delete(slot) })
                if (v) vines.current.set(slot, v)
              }
            }
          }
          meshes.current.set(slot, made2)
          if (ahead.on && drawnFull(slot.off, fullNow.current.has(slot))) fullNow.current.add(slot)
          showChunk(slot, made2)
        }
        if (chunkMode.old) land(); else landing.current.set(slot, land)
      }, () => { inFlight.current.delete(slot); missedMesh.failed(slot, performance.now(), stamp); slot.dirty = true; seen.current = -1 })
    }
  })

  /** Sorted in place: by rank while the field leans ahead (terrain/ahead.ts), those beside you first; else by how near you they are. */
  const inOrder = (list: ChunkSlot[], s: TerrainSession): ChunkSlot[] => {
    if (list.length < 2) return list
    const you = youAt.current, look = lookCell(s)
    const near = (sl: ChunkSlot, c: readonly number[]): number => Math.hypot(sl.off[0] + 0.5 - c[0] / 32, sl.off[1] + 0.5 - c[1] / 32, sl.off[2] + 0.5 - c[2] / 32)
    const rank = new Map(list.map((sl) => [sl, ahead.on ? chunkRank(sl.off) - (beside(sl.off) ? 100 : 0) : Math.min(near(sl, you), look ? 3 + near(sl, look) : Infinity)] as const))
    return list.sort((a, b) => rank.get(a)! - rank.get(b)!)
  }

  /** A chunk's shaded columns, kept while its blocks stay the same. */
  const shadedOf = (slot: ChunkSlot): Uint8Array => {
    const had = shaded.current.get(slot)
    if (had && had.version === slot.version) return had.cols
    passTable ??= lightTables().pass
    const cols = shadedColumns(slot.blocks!, passTable)
    shaded.current.set(slot, { version: slot.version, cols })
    return cols
  }

  /** Work out the light of the chunks that need it, nearest the eye first; each answer goes to its chunk's materials. Returns when the soonest held-back one stops waiting, or null. */
  const scheduleLight = (s: TerrainSession, eye: Vector3): number | null => {
    const missedLight = missed.current.light
    const want = s.world.lightDirtySlots().filter((sl) => !lightFlight.current.has(sl) && (!ahead.on || meshWanted(sl.off)) && missedLight.ready(sl, performance.now(), (x) => stampOf(s.world, x)))
    if (want.length === 0 || lightFlight.current.size >= LIGHT_IN_FLIGHT) return null
    let until: number | null = null
    const shared = sharedKeys()
    // The eye in the field's frame, in chunks.
    const at = eye.clone().applyMatrix4(fieldMatrix(s, axes, drawnScale(), eyeField).invert()).divideScalar(32)
    const far = (sl: ChunkSlot): number => Math.max(Math.abs(sl.off[0] + 0.5 - at.x), Math.abs(sl.off[1] + 0.5 - at.y), Math.abs(sl.off[2] + 0.5 - at.z))
    if (ahead.on) inOrder(want, s)
    else want.sort((a, b) => far(a) - far(b))
    const now = performance.now()
    if (ahead.on) want.sort((a, b) => Number(lights.current.has(a)) - Number(lights.current.has(b)))
    for (const slot of want) {
      if (lightFlight.current.size >= LIGHT_IN_FLIGHT) break
      if (ahead.on && lights.current.has(slot)) {
        const again = (litAt.current.get(slot) ?? -Infinity) + (beside(slot.off) ? RELIGHT_NEAR_MS : RELIGHT_FAR_MS)
        if (now < again) { until = Math.min(until ?? Infinity, again); continue }
      }
      // A neighbour still being generated would read as open space: wait for it, a while at most.
      if (neighbourPending(s, slot, shared)) {
        const since = heldSince.current.get(slot) ?? now
        heldSince.current.set(slot, since)
        const wait = ahead.on && !beside(slot.off) ? LIGHT_WAIT_FAR_MS : LIGHT_WAIT_MS
        if (now - since < wait) { until = Math.min(until ?? Infinity, since + wait); continue }
      }
      heldSince.current.delete(slot)
      slot.lightDirty = false
      litAt.current.set(slot, now)
      lightFlight.current.add(slot)
      const stamp = stampOf(s.world, slot)
      const { around, skyTop, crafted: any } = s.world.lightInputs(slot, shadedOf)
      void lightChunkAsync(around, skyTop, any).then((bytes) => {
        lightFlight.current.delete(slot)
        missedLight.done(slot)
        seen.current = -1
        if (terrainSession !== s || s.world.chunks.get(slot.off.join(',')) !== slot) return
        if (!useLayers.getState().blockShading) return
        // Worked out again: the same texture takes the new bytes, and the materials stay.
        const had = lights.current.get(slot)
        if (had) {
          ;(had.tex.image.data as Uint8Array).set(bytes)
          chunkLights.set(slot, had.tex.image.data as Uint8Array)
          chunkLightsEpoch.n++
          had.tex.needsUpdate = true
          reveal(slot)
          return
        }
        const tex = lightTexture(bytes)
        const mats = made.forChunk(tex, slot.off, appearFor(slot))
        lights.current.set(slot, { tex, mats })
        chunkLights.set(slot, bytes)
        chunkLightsEpoch.n++
        for (const m of meshes.current.get(slot) ?? []) m.material = dressed(m, mats)
        dropPlain(slot)
        reveal(slot)
      }, () => { lightFlight.current.delete(slot); missedLight.failed(slot, performance.now(), stamp); slot.lightDirty = true; seen.current = -1; if (missedLight.times(slot) > 1) reveal(slot) })
    }
    return until
  }
  return <group ref={group} name="terrain-chunks" />
}

/** How far a ray is walked through the blocks for what hides a shard, in blocks from where it enters them: well past the chunks round you (3 by 3 by 3 is 96 across). */
export const OCCLUSION_REACH = 1024

const occField = new Matrix4()
const occInverse = new Matrix4()
const occFrom = new Vector3()
const occDir = new Vector3()
const occPoint = new Vector3()

/**
 * `test` (a cell test for raycast.ts) narrowed to the blocks drawn: a block
 * dropped at the edge of the blocks held round you (the shader's own rule,
 * terrain/terrainMaterial.ts blockDropped, from the head as it stands now
 * and the look centre, terrain/lookCentre.ts) is
 * not drawn, so it takes no tap and hides nothing; every one drawn does. The
 * cell is asked of `test` first, every time: the cursor's rule remembers what
 * it has passed (raycast.ts aimTest). What blockOcclusion and VIEW's tap
 * (ViewTapLayer.tsx) walk the blocks with.
 */
export function drawnOnly(s: Pick<TerrainSession, 'world' | 'plane'>, test: (i: number, j: number, k: number) => boolean): (i: number, j: number, k: number) => boolean {
  const h = offsetOf(s, headNow())
  const you: [number, number, number] = [h[0] + 0.5, h[1] + 0.5, h[2] + 0.5]
  // The look centre too, when there is one: the shader measures from the nearer of the two (terrain/terrainMaterial.ts).
  const look = lookCell(s)
  const cell: [number, number, number] = [0, 0, 0]
  // Leaning ahead a chunk is drawn whole or not at all: one kept made and not drawn hides nothing.
  if (ahead.on) return (i, j, k) => { if (!test(i, j, k)) return false; const sl = s.world.slotAtCs(i, j, k); return !sl || beside(sl.off) || isFullShown(sl) }
  return (i, j, k) => { if (!test(i, j, k)) return false; cell[0] = i; cell[1] = j; cell[2] = k; return !blockDropped(cell, you, look) }
}

/**
 * How far along `ray` (render space, the scene's) the first block that hides
 * what is behind it lies, in render units, or null: the blocks as Chunks
 * draws them (same field, plane and zoom), walked cell by cell (raycast.ts),
 * only across the box of the chunks held. A ray that starts inside a mass of
 * blocks is not hidden by it (their faces are drawn on the outside only, so
 * from within nothing of it is seen): the first block after open space is.
 * What TapOccluder asks at a tap; nothing here runs a frame.
 */
export function blockOcclusion(s: TerrainSession | null, axes: ViewAxes, ray: Ray): number | null {
  if (!s || s.plane !== useCyberspace.getState().plane) return null
  const zoom = drawnScale()
  if (zoom > MAX_SCALE) return null
  // The box of the chunks with blocks, in the field's frame (a cell d spans d to d + 1).
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const sl of s.world.chunks.values()) {
    if (!sl.blocks) continue
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], 32 * sl.off[a]); hi[a] = Math.max(hi[a], 32 * sl.off[a] + 32) }
  }
  if (!(lo[0] < hi[0])) return null
  // The scene's world group stands untransformed, so the field's frame is render space (as Marks has it).
  fieldMatrix(s, axes, zoom, occField)
  occInverse.copy(occField).invert()
  occFrom.copy(ray.origin).applyMatrix4(occInverse)
  occDir.copy(ray.origin).add(ray.direction).applyMatrix4(occInverse).sub(occFrom).normalize()
  // Clipped to the box: where the ray enters it and leaves it.
  let enter = 0, leave = Infinity
  const o = [occFrom.x, occFrom.y, occFrom.z], d = [occDir.x, occDir.y, occDir.z]
  for (let a = 0; a < 3; a++) {
    if (d[a] === 0) { if (o[a] < lo[a] || o[a] > hi[a]) return null; continue }
    let t0 = (lo[a] - o[a]) / d[a], t1 = (hi[a] - o[a]) / d[a]
    if (t0 > t1) [t0, t1] = [t1, t0]
    enter = Math.max(enter, t0)
    leave = Math.min(leave, t1)
  }
  // As far in as OCCLUSION_REACH blocks from where the ray enters (from the eye, zoomed out, the blocks can be thousands of blocks off).
  leave = Math.min(leave, enter + OCCLUSION_REACH)
  if (enter > leave) return null
  // From where the ray enters the box (a hair in, so the first cell is the box's own); from the eye when it starts inside.
  const start = enter > 0 ? enter + 1e-6 : 0
  // In TERRAIN, the cursor's own rule (aimTest), so a liquid in front hides a shard from taps exactly as it takes the
  // cursor's press: the nearest thing takes the tap, never both. Elsewhere only solid blocks hide (a shard in see-through water is tapped).
  const read = cellReaders(s)
  const test = useTerrain.getState().active ? aimTest(read.blockAt, start > 0) : read.solid
  const hides = drawnOnly(s, test)
  const at: [number, number, number] = [o[0] + d[0] * start - 0.5, o[1] + d[1] * start - 0.5, o[2] + d[2] * start - 0.5]
  const hit = raycast(at, d as [number, number, number], leave - start, hides, start > 0 ? 'hit' : 'skip')
  if (!hit) return null
  // Back to render space: the point where the ray meets the block, measured from the ray's origin.
  occPoint.copy(occDir).multiplyScalar(start + hit.distance).add(occFrom).applyMatrix4(occField)
  return occPoint.distanceTo(ray.origin)
}

/** One field's cell lookups, made once per field, not per ray (the cursor casts every frame; VIEW's tap too, scene/ViewTapLayer.tsx). */
const readers = new WeakMap<TerrainSession, { blockAt: (i: number, j: number, k: number) => number; solid: (i: number, j: number, k: number) => boolean }>()
export function cellReaders(s: TerrainSession): { blockAt: (i: number, j: number, k: number) => number; solid: (i: number, j: number, k: number) => boolean } {
  let r = readers.get(s)
  if (!r) {
    // A ship's WORK PAD set down here (lib/ships/workPad.ts): its blocks and its floor stop the cursor too.
    const blockAt = (i: number, j: number, k: number): number => s.world.blockCs(i, j, k) || padAimAt(s, i, j, k)
    r = { blockAt, solid: (i, j, k) => isSolid(blockAt(i, j, k)) }
    readers.set(s, r)
  }
  return r
}

/** The targeted block's outline: a hair bigger than the block (OUTLINE_PULL keeps it off the block's own faces). */
const CURSOR_EDGES = new EdgesGeometry(new BoxGeometry(1.004, 1.004, 1.004))
/** How far the outline is drawn toward the eye, in blocks, so its edges never fight the faces they lie on, while a block in front still hides them. */
export const OUTLINE_PULL = 0.03

/**
 * The outline's material (owner, 2026-11-26: "can we make that outline
 * occluded by the surrounding blocks? its not occluded and it ruins my
 * depth perception"): depth tested, so the blocks round it (and its own
 * block's far edges) hide what is behind them, each vertex drawn
 * OUTLINE_PULL blocks toward the eye (in blocks at any zoom: the field's
 * scale) as a polygon offset would (lines take none).
 * Never blooms.
 */
export function makeOutlineMaterial(color: string): LineBasicMaterial {
  const m = new LineBasicMaterial({ color, transparent: true, opacity: 0.6, depthTest: true, depthWrite: false, ...NO_BLOOM_BLEND })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  float pullBlocks = ${OUTLINE_PULL.toFixed(3)} * length(modelViewMatrix[0].xyz);
  mvPosition.xyz *= 1.0 - pullBlocks / max(length(mvPosition.xyz), 2.0 * pullBlocks);
  gl_Position = projectionMatrix * mvPosition;`)
  }
  m.customProgramCacheKey = () => 'terrain-outline-pull'
  return m
}
/** The targeted block's outline: by whose block it is (AIM_COLORS), a dull red out of reach. */
const OUTLINE = '#ffffff'
const OUTLINE_FAR = '#c86464'
const UNIT_EDGES = new EdgesGeometry(new BoxGeometry(1, 1, 1))

/** The most chunks in reach outlined at once (the 2 by 2 by 2 round you). */
export const REACH_BOXES = 8
/** A chunk's twelve edges, as UNIT_EDGES scaled to a chunk's side. */
const CHUNK_EDGE_POINTS = (UNIT_EDGES.getAttribute('position').array as Float32Array).map((v) => v * 32)

/**
 * The outlines of the chunks in reach, as one line set (placeReachBoxes): it was
 * one LineSegments a chunk, eight draws for what is one colour and one material.
 * Drawn the same: the same edges, in the same order, so where two chunks share
 * an edge it is drawn twice, as before.
 */
export function makeReachBoxes(): BufferGeometry {
  const g = new BufferGeometry()
  const pos = new BufferAttribute(new Float32Array(CHUNK_EDGE_POINTS.length * REACH_BOXES), 3)
  g.setAttribute('position', pos)
  g.setDrawRange(0, 0)
  g.userData.reachKey = ''
  return g
}

/** Put the outlines on these chunks (their `off`, in chunks), only when the set changed; hidden when there are none. */
export function placeReachBoxes(lines: { geometry: BufferGeometry; visible: boolean }, offs: ReadonlyArray<readonly number[]>): void {
  const g = lines.geometry
  const key = offs.map((o) => o.join(',')).join(';')
  lines.visible = offs.length > 0
  if (g.userData.reachKey === key) return
  g.userData.reachKey = key
  const pos = g.getAttribute('position') as BufferAttribute
  const a = pos.array as Float32Array
  const per = CHUNK_EDGE_POINTS.length
  for (let b = 0; b < offs.length; b++) {
    const cx = 32 * offs[b][0] + 16, cy = 32 * offs[b][1] + 16, cz = 32 * offs[b][2] + 16
    for (let i = 0; i < per; i += 3) {
      a[b * per + i] = CHUNK_EDGE_POINTS[i] + cx
      a[b * per + i + 1] = CHUNK_EDGE_POINTS[i + 1] + cy
      a[b * per + i + 2] = CHUNK_EDGE_POINTS[i + 2] + cz
    }
  }
  pos.needsUpdate = true
  g.setDrawRange(0, (offs.length * per) / 3)
  g.computeBoundingSphere()
}

/**
 * The ghost at arm's length (lib/terrain/airPlace.ts): the block in hand, see
 * through, in its own colour, with the shared 1.5 px outline (lib/hiddenLook.ts
 * OUTLINE_PX); dim red where it cannot go. Neither blooms.
 */
const GHOST_BOX = new BoxGeometry(0.98, 0.98, 0.98)
const GHOST_EDGES = edgeSegments(new BoxGeometry(1.004, 1.004, 1.004))
const GHOST_LINE = '#ffffff'
const GHOST_FILL = 0.32
const GHOST_BAD_FILL = 0.12
const GHOST_LINE_COLOUR = new Color(GHOST_LINE)
const GHOST_BAD_COLOUR = new Color(OUTLINE_FAR)

/**
 * The air ghost's colours: the block in hand's (a quarry's orange), see through, or dim red where it cannot go; `shaped`,
 * a crafted block's own ghost drawn instead, leaves the fill clear. Also the ghost at arm's length on a gravity well's
 * grid (scene/WellBuilds.tsx), so both look the same.
 */
export function paintAirGhost(fill: { color: Color; opacity: number }, line: { color: Color }, id: number, bad: boolean, shaped = false): void {
  if (bad) fill.color.copy(GHOST_BAD_COLOUR)
  else fill.color.set(isQuarry(id) ? ITEM_ORANGE : blockKind(id)?.color ?? GHOST_LINE)
  fill.opacity = bad ? GHOST_BAD_FILL : shaped ? 0 : GHOST_FILL
  line.color.copy(bad ? GHOST_BAD_COLOUR : GHOST_LINE_COLOUR)
}
/** How often a ghost that stays in one cell asks again whether a block can go there (a chunk surveyed meanwhile), in milliseconds. */
const GHOST_RECHECK_MS = 250
/** What PLACE would put down from the hand, or null (an empty slot, none left, the Compiler): a block, or the charges (terrainDb.ts placeable). */
function heldPlaceable(): number | null {
  return placeable(useTerrain.getState().inventory)
}

/** A ghost's cell and eye, kept and written over, so a frame allocates nothing: one for the cursor, one for a press at a point. */
interface AirScratch { cell: Cell; eye: [number, number, number] }
const hoverAir: AirScratch = { cell: [0, 0, 0], eye: [0, 0, 0] }
const pressAir: AirScratch = { cell: [0, 0, 0], eye: [0, 0, 0] }
/** The cell as far along the look as the ghost would stand, whatever is in hand (terrainCursor `ahead`), and the cross's own while placing in MAIN. */
const aheadCell: Cell = [0, 0, 0]
/** The eye in the field's cells, for the body MAIN's placing never aims into (store/mainPlace.ts bodyNow). */
const eyeNow: [number, number, number] = [0, 0, 0]
/** Where the cross looks, unit, in the field's frame (terrainCursor `look`). */
const lookNow: [number, number, number] = [0, 0, 1]
const followCell: Cell = [0, 0, 0]

/**
 * The ghost along a ray in the field's frame (`from`, `toward`, as Marks
 * casts them), written into `out`: none when a block was hit, none is in
 * hand, or air placing is switched off (store/airSwitch.ts; lib/terrain/airPlace.ts).
 */
/**
 * What the cross points at on a gravity well (`?wellbuild=1`, store/wellBuilds.ts), for the ray `aim` just cast (`from`,
 * `toward`): a well's cell or core it meets, when nearer than the block `hit`; else, with nothing met at all and a block
 * in hand with air placing on, the well's cell at arm's length when that is in its shell. Null: the world's, as ever.
 */
/** Scratch for the build cursor's well cell (wellCursor): the cursor in the field's frame, the camera there, the inverse frame. */
const cursorAt = { x: 0, y: 0, z: 0 }
const camAt = new Vector3()
const cursorM = new Matrix4()
const lookV = new Vector3()
/** The camera's own axis (x, y, z) in the field's frame (cursorM, the field matrix inverted), a unit vector into `out`. */
function lookInto(out: [number, number, number], x: number, y: number, z: number, camera: Matrix4): void {
  lookV.set(x, y, z).transformDirection(camera).transformDirection(cursorM)
  out[0] = lookV.x; out[1] = lookV.y; out[2] = lookV.z
}

function wellTarget(s: TerrainSession, hit: RayHit | null, airDistance: number): WellAim | null {
  return wellPlaceAim(s.world.origin, s.plane, from, toward, hit ? hit.distance : null, airDistance, airPlacing())
}

function airAimInto(out: AirScratch, hit: RayHit | null, origin: Vector3, dir: Vector3, distance: number): AirAim | null {
  if (hit || heldPlaceable() === null || !airPlacing()) return null
  out.eye[0] = origin.x - 0.5; out.eye[1] = origin.y - 0.5; out.eye[2] = origin.z - 0.5
  return airCellInto(out.cell, out.eye[0], out.eye[1], out.eye[2], dir.x, dir.y, dir.z, distance) ? out : null
}

/**
 * The placement from MAIN onto what the cross points at now (lib/terrain/terrainCursor.ts mainCell: the cell on the
 * face it looks at, else as far along as the ghost would stand), written only when it changes (mainPlace followCross,
 * at the offset the MOVE card's arrows set, store/cursorStep.ts aimFrom). Never past
 * the block it looks at: when that cell is one your body takes (looking down at your feet), the aim stays where it was.
 */
function followAim(s: TerrainSession, aim: (p: null) => RayHit | null, airDistance: number): void {
  const hit = aim(null)
  const eye: [number, number, number] = [from.x - 0.5, from.y - 0.5, from.z - 0.5]
  const ahead = !hit && airCellInto(followCell, eye[0], eye[1], eye[2], toward.x, toward.y, toward.z, airDistance) ? followCell : null
  const m = mainCell({ hit, air: null, ahead }, bodyCells(offsetOf(s, headNow()), eye))
  if (!m || !('cell' in m)) return
  const o = s.world.origin
  followCross({ x: o.x + BigInt(m.cell[0]), y: o.y + BigInt(m.cell[1]), z: o.z + BigInt(m.cell[2]) })
}

const ray = new Raycaster()
const ndc = new Vector2()
const inverse = new Matrix4()
const from = new Vector3()
const toward = new Vector3()
const point = new Vector3()
/** How often the block outline asks whether a shard stands in front of it, in milliseconds. */
const SHARD_LOOK_MS = 150

/**
 * TERRAIN's marks, in the field's frame (fieldMatrix): the block cursor, the
 * chunks in reach, the chunk SURVEY would fill. None of them blooms.
 * Each frame the cross (or the mouse) is cast into the blocks from WALK's
 * camera, and a press waiting from the HUD is done. Exported for tests.
 */
export function Marks({ axes }: { axes: ViewAxes }): JSX.Element {
  const frame = useRef<Group>(null)
  const outline = useRef<LineSegments>(null)
  const survey = useRef<LineSegments>(null)
  const reachGroup = useRef<LineSegments>(null)
  const reachBoxes = useMemo(makeReachBoxes, [])
  useEffect(() => () => reachBoxes.dispose(), [reachBoxes])
  const last = useRef(0)
  /** When the outline last asked whether a shard stands in front of its block, and the answer. */
  const looked = useRef(-Infinity)
  const hidden = useRef(false)
  const outlineMaterial = useMemo(() => makeOutlineMaterial(OUTLINE), [])
  useEffect(() => () => outlineMaterial.dispose(), [outlineMaterial])
  const ghostGroup = useRef<Group>(null)
  // The targeted block's outline and PLACE's ghost: cursors, never in a gravity well's reflection (MirrorOut.tsx).
  useEffect(() => {
    const offs = [outline.current, ghostGroup.current].map((o) => (o ? keepOutOfMirror(o) : null))
    return () => { for (const off of offs) off?.() }
  }, [])
  /** The ghost's last answer (can a block go there?), asked again only when what it depends on changes, or every GHOST_RECHECK_MS; and the colours last set. */
  const ghostSeen = useRef({ cx: NaN, cy: NaN, cz: NaN, ex: NaN, ey: NaN, ez: NaN, head: null as unknown, version: -1, at: -Infinity, bad: false, drawnId: -1, drawnBad: false })
  const ghost = useMemo(() => {
    const fill = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: GHOST_FILL, depthWrite: false, ...NO_BLOOM_BLEND })
    fill.toneMapped = false
    // Both sides: the field's frame can be mirrored (an axis running -1), which turns a screen-space line's quads round.
    const line = Object.assign(sharedOutline({ color: GHOST_LINE, opacity: 0.9 }), NO_BLOOM_BLEND, { side: DoubleSide })
    return { fill, line, lines: outlineLines(GHOST_EDGES, line) }
  }, [])
  useEffect(() => () => { ghost.fill.dispose(); ghost.line.dispose(); ghost.lines.geometry.dispose() }, [ghost])
  /** A crafted material in hand: its own shape where PLACE would put it, joined to what is there (CraftGhost.ts). */
  const craftGhost = useMemo(() => new CraftGhost(), [])
  useEffect(() => { const f = frame.current; f?.add(craftGhost.group); return () => { f?.remove(craftGhost.group); craftGhost.dispose() } }, [craftGhost])
  useFrame((state) => {
    const s = terrainSession
    const f = frame.current, o = outline.current, sv = survey.current, rg = reachGroup.current, gg = ghostGroup.current
    if (!f || !o || !sv || !rg || !gg) return
    const st = useTerrain.getState()
    const cs = useCyberspace.getState()
    // A shard lined up with the build cursor inside a sandbox well's height (`?wellbuild=1`): VIEW's cursor in third person,
    // MAIN's aim when the cross meets no cell. The well takes it there (store/wellShardTurn.ts), seen from the camera.
    // VIEW and BUILD too, where the terrain is not the active mode but the field and the wells stand.
    if (s && s.plane === cs.plane && wellBuildOn() && wellPending.shard()) {
      const at = buildAt(cs)
      const o = s.world.origin
      cursorAt.x = Number(at.x - o.x) + 0.5; cursorAt.y = Number(at.y - o.y) + 0.5; cursorAt.z = Number(at.z - o.z) + 0.5
      fieldMatrix(s, axes, drawnScale(), cursorM).invert()
      camAt.copy(state.camera.position).applyMatrix4(cursorM)
      const dx = cursorAt.x - camAt.x, dy = cursorAt.y - camAt.y, dz = cursorAt.z - camAt.z
      const dl = Math.hypot(dx, dy, dz) || 1
      // The camera's way in the wells' axes: what the placing cursor's arrows step by on a well (lib/wellGrid/wellStep.ts).
      lookInto(wellLook.forward, 0, 0, -1, state.camera.matrixWorld)
      lookInto(wellLook.right, 1, 0, 0, state.camera.matrixWorld)
      lookInto(wellLook.up, 0, 1, 0, state.camera.matrixWorld)
      // Over the well's height or in its core, near it: held to the layer under or over, on the well's own up.
      wellCursor.now = wellCellAt(o, s.plane, cursorAt, [dx / dl, dy / dl, dz / dl], true)
    } else { wellCursor.now = null; if (!wellPending.shard()) resetWellNudge() }
    // Looking back along your chain from MAIN (store/mainHistory.ts), the eye is out of your head: no outline, no ghost,
    // and a press that reached here is dropped, never made from the past position or later at your head.
    // VIEW behind you (store/followView.ts) the same: the tools are first person's, so nothing is outlined or aimed at, until the camera is back in your eye.
    const lookingBackNow = (st.active && !cs.walking && lookingBack(cs)) || toolsRest()
    // The look-ahead cell a placement from MAIN falls back on goes too (store/mainPlace.ts mainAim): it was cast from
    // your head before you looked back, and nothing may be aimed by it until the eye is home and casts again.
    // In a ship (lib/ships/drive.ts; owner, 2026-12-21: SMASH, PLACE and SURVEY "arent useful while flying anyway"): the
    // same. No block outline, no ghost, no reach marks, and a press that reached here (a tap on the scene, a key) is
    // dropped, so nothing is mined or placed from the cockpit by accident.
    const flying = shipDrive.seated
    if (lookingBackNow || flying) { terrainInput.action = null; terrainCursor.ahead = null }
    const on = !!s && st.active && s.plane === cs.plane && !lookingBackNow && !flying
    // A seat with a WEAPON (store/useSeatWeapon.ts) aims along the flight line: the eye and the look are kept, so its
    // LAUNCH and FIRE know where they point, while still nothing is outlined, ghosted, mined or placed from the seat.
    // From VIEW behind you (owner, 2026-12-28: "i cant use the weapons in 3rd person") it aims from the ship itself: its
    // pilot's eye and its nose, as the ship is drawn there (scene/ships/ShipOutside.tsx).
    // And with the camera slid back into the cockpit for want of room, through the camera at the eye (store/followView.ts
    // seatAimOf): held weapons go on firing (owner, 2026-12-29, round 11).
    const seatAim = seatAimOf(flying, lookingBackNow, following(), followCam.applied)
    const seatAims = !!s && seatAim !== null && st.active && s.plane === cs.plane && !!useShip.getState().seated?.weapon?.length
    shipDrive.outsideAim = seatAims && seatAim === 'ship'
    f.visible = on
    // The eye and the look go too: nothing (crossToy, SMASH over a toy) is aimed by the last frame's ray.
    if (!s || (!on && !seatAims)) { terrainCursor.hit = null; terrainCursor.air = null; terrainCursor.eye = null; terrainCursor.look = null; useAirPlace.getState().setGhost('off'); wellAim.now = null; wellTakes.now = wellTakesPlacing(); wellTakes.aim = false; setWellSpot(wellTakes.now ? wellSpot(wellShardAim()!) : null); return }
    fieldMatrix(s, axes, drawnScale(), f.matrix)
    f.matrixWorldNeedsUpdate = true
    // The cross, the mouse or a tap, cast into the blocks: in the field's frame, where a cell d is centred on d + 0.5.
    inverse.copy(f.matrix).invert()
    if (!on) {
      terrainCursor.hit = null; terrainCursor.air = null
      useAirPlace.getState().setGhost('off')
      if (shipDrive.outsideAim) {
        from.copy(followCam.eye).applyMatrix4(inverse)
        toward.set(0, 0, -1).applyQuaternion(followCam.pilot).add(followCam.eye).applyMatrix4(inverse).sub(from)
      } else {
        ndc.set(0, 0)
        ray.setFromCamera(ndc, state.camera)
        from.copy(ray.ray.origin).applyMatrix4(inverse)
        toward.copy(ray.ray.origin).add(ray.ray.direction).applyMatrix4(inverse).sub(from)
      }
      eyeNow[0] = from.x - 0.5; eyeNow[1] = from.y - 0.5; eyeNow[2] = from.z - 0.5
      terrainCursor.eye = eyeNow
      trackEye(eyeNow, performance.now())
      const len = Math.hypot(toward.x, toward.y, toward.z) || 1
      lookNow[0] = toward.x / len; lookNow[1] = toward.y / len; lookNow[2] = toward.z / len
      terrainCursor.look = lookNow
      wellAim.now = null; wellTakes.now = wellTakesPlacing(); wellTakes.aim = false; setWellSpot(wellTakes.now ? wellSpot(wellShardAim()!) : null)
      return
    }
    const aim = (p: { x: number; y: number } | null): RayHit | null => {
      ndc.set(p?.x ?? 0, p?.y ?? 0)
      ray.setFromCamera(ndc, state.camera)
      from.copy(ray.ray.origin).applyMatrix4(inverse)
      toward.copy(ray.ray.origin).add(ray.ray.direction).applyMatrix4(inverse).sub(from)
      // Every block stops it, a liquid too (so Tidewater and Magmaflow can be mined), but the one the eye is in (aimTest).
      return raycast([from.x - 0.5, from.y - 0.5, from.z - 0.5], [toward.x, toward.y, toward.z], CURSOR_REACH, aimTest(cellReaders(s).blockAt))
    }
    // Whether a shard (any tap target) stands nearer along the ray than `distance` blocks (a hit's face, the ghost): the nearest thing wins, so a tap there is the shard's, never the block's behind it (TapOccluder.tsx).
    // `aim` left the ray and the field's frame: how far along the ray, in render space, a point `distance` blocks along it is.
    const renderDistance = (distance: number): number => point.copy(toward).normalize().multiplyScalar(distance).add(from).applyMatrix4(f.matrix).distanceTo(ray.ray.origin)
    const shardInFront = (distance: number): boolean => tapClaimNearer(ray, state.internal.interaction as Object3D[], renderDistance(distance))
    // With no block in reach along the ray `aim` just cast, the ghost at arm's length, while a block is in hand (lib/terrain/airPlace.ts).
    const airDistance = useAirPlace.getState().distance
    terrainCursor.hit = aim(terrainInput.hover)
    terrainCursor.air = airAimInto(hoverAir, terrainCursor.hit, from, toward, airDistance)
    // Building on a gravity well's curved surface (`?wellbuild=1`, store/wellBuilds.ts): the well's own aim, exact in its
    // frame, takes the cross when it is nearer than a block; with nothing met at all, the ghost at arm's length is the
    // well's cell there when that is in its shell (wellAirAt), else world air place's as anywhere.
    wellAim.now = wellTarget(s, terrainCursor.hit, airDistance)
    if (wellAim.now) { terrainCursor.hit = null; terrainCursor.air = null }
    wellTakes.now = wellTakesPlacing()
    wellTakes.aim = !!wellAim.now?.target
    setWellSpot(wellTakes.now ? wellSpot(wellShardAim()!) : null)
    // Where a placement from MAIN lands with no block met and no ghost (a shard in hand): as far along as the ghost would stand.
    terrainCursor.ahead = airCellInto(aheadCell, from.x - 0.5, from.y - 0.5, from.z - 0.5, toward.x, toward.y, toward.z, airDistance) ? aheadCell : null
    eyeNow[0] = from.x - 0.5; eyeNow[1] = from.y - 0.5; eyeNow[2] = from.z - 0.5
    terrainCursor.eye = eyeNow
    trackEye(eyeNow, performance.now())
    const lookLen = Math.hypot(toward.x, toward.y, toward.z) || 1
    lookNow[0] = toward.x / lookLen; lookNow[1] = toward.y / lookLen; lookNow[2] = toward.z / lookLen
    terrainCursor.look = lookNow
    const act = terrainInput.action
    const now = performance.now()
    if (act) {
      terrainInput.action = null
      let hit = act.at ? aim(act.at) : terrainCursor.hit
      let air = act.at ? airAimInto(pressAir, hit, from, toward, airDistance) : terrainCursor.air
      // On a well's surface (`?wellbuild=1`): the well takes the press, kept on this device (store/wellBuilds.ts).
      // A shard lined up goes where its ghost stands (the arrows' steps on the well included); MINE takes what the cross meets.
      const pressWell = act.at ? wellTarget(s, hit, airDistance) : act.kind !== 'mine' && wellPending.shard() ? wellShardAim() ?? wellAim.now : wellAim.now
      if (pressWell) {
        if (act.kind === 'mine') mineOnWell(pressWell)
        // A shard lined up (from the hand, the bag, the workshop or the shard feed) goes in; else one in hand is lined up first, as anywhere (store/wellShardTurn.ts).
        else if (placePendingOnWell(pressWell)) { /* placed */ }
        else if (lineUpOnWell()) { /* lined up */ }
        else placeOnWell(pressWell, wellQuarters())
        hidden.current = false
        return
      }
      // One ray for the press: a shard in front takes the tap (R3F's click) and the block behind stays, or the ghost's cell stays open.
      if (hit && shardInFront(hit.distance)) hit = null
      if (air && shardInFront(airDistance)) air = null
      // A sprite's light in front of the block has a real tap on it, and the block stays (sprites/spriteTap.ts). Only a
      // tap made at a place on the screen: Q, E, the captured mouse's press and the outline above never ask the sprites.
      if (hit && act.kind === 'mine' && spriteTakesPress(act.at, ray, state.internal.interaction as Object3D[], renderDistance(hit.distance))) hit = null
      // A free mouse's click that mines as it is let go was judged as it landed (sprites/spritePress.ts).
      if (act.at !== null && act.kind === 'mine' && spritePressTook()) hit = null
      // A prize toy in front takes the tap: its card opens (scene/PrizeToys.tsx), and the block behind stays.
      if (act.at === null) aim(null)
      // As far as the block hit, or the ghost: the nearest thing takes the press.
      const toy = pickToy(from, toward, hit ? hit.distance + 0.5 : air ? airDistance + 0.5 : CURSOR_REACH + 1)
      if (toy) { usePrizePick.getState().select(toy); hidden.current = false; return }
      if (act.kind === 'mine') st.mine(hit)
      // A typed slot's PLACE opens its cards over MAIN, and with them up PLACE presses theirs (store/hotbarPlace.ts); a block's places as ever.
      else if (!placeHeldFromMain(act.at !== null)) st.place(hit, air)
      if (act.at) { terrainCursor.hit = hit; terrainCursor.air = air }
      hidden.current = false
    } else if (terrainCursor.hit && now - looked.current >= SHARD_LOOK_MS) {
      // The outline follows the same rule, looked at a few times a second, not every frame.
      looked.current = now
      hidden.current = shardInFront(terrainCursor.hit.distance)
    } else if (terrainCursor.air && now - looked.current >= SHARD_LOOK_MS) {
      looked.current = now
      hidden.current = shardInFront(airDistance)
    } else if (!terrainCursor.hit && !terrainCursor.air) hidden.current = false
    // Over a prize toy the cross points at the toy, not the block behind it: no cell outlined, no ghost (a tap takes it).
    const onToy = pickToy(from, toward) !== null
    const hit = hidden.current || onToy ? null : terrainCursor.hit
    // The ghost: where PLACE would put the block in open air, dim red where it cannot go.
    const air = hidden.current || onToy ? null : terrainCursor.air
    gg.visible = !!air
    const inHand = heldPlaceable()
    const to = air ? air.cell : hit ? [hit.cell[0] + hit.normal[0], hit.cell[1] + hit.normal[1], hit.cell[2] + hit.normal[2]] as const : null
    const shaped = craftGhost.show(s.world, s.version, to && inHand !== null && crafted(inHand) && s.world.blockCs(to[0], to[1], to[2]) === EMPTY && (air || cellInReach(s, [to[0], to[1], to[2]])) ? to : null, inHand ?? 0)
    if (air) {
      gg.position.set(air.cell[0] + 0.5, air.cell[1] + 0.5, air.cell[2] + 0.5)
      // Asked again only when the cell, the eye's cell, where you stand or the blocks change (or every GHOST_RECHECK_MS).
      const g = ghostSeen.current
      const ex = Math.floor(air.eye![0] + 0.5), ey = Math.floor(air.eye![1] + 0.5), ez = Math.floor(air.eye![2] + 0.5)
      const head = ownStand(cs)
      if (air.cell[0] !== g.cx || air.cell[1] !== g.cy || air.cell[2] !== g.cz || ex !== g.ex || ey !== g.ey || ez !== g.ez || head !== g.head || s.version !== g.version || now - g.at >= GHOST_RECHECK_MS) {
        g.cx = air.cell[0]; g.cy = air.cell[1]; g.cz = air.cell[2]; g.ex = ex; g.ey = ey; g.ez = ez; g.head = head; g.version = s.version; g.at = now
        g.bad = airRefusal(s, air) !== null
      }
      const bad = g.bad
      // The colours change only with the block in hand or the answer.
      const id = heldPlaceable() ?? 0
      if (id !== g.drawnId || bad !== g.drawnBad) {
        g.drawnId = id; g.drawnBad = bad
        paintAirGhost(ghost.fill, ghost.line, id, bad, !!shaped)
      }
      sizeOutline(ghost.line, state.size)
      useAirPlace.getState().setGhost(bad ? 'bad' : 'ok')
    } else if (wellAim.now?.air) {
      // The well's ghost at arm's length (scene/WellBuilds.tsx draws it): the stepper as world air place's.
      useAirPlace.getState().setGhost(wellAirRefusal(wellAim.now) ? 'bad' : 'ok')
    } else {
      // Switched off where a ghost would stand (no block at the cross, one in hand): none drawn, and the stepper shows
      // its off state there, so a tap on it turns air placing back on (store/airSwitch.ts).
      useAirPlace.getState().setGhost(!terrainCursor.hit && !hidden.current && !onToy && !airPlacing() && heldPlaceable() !== null ? 'hidden' : 'off')
    }
    o.visible = !!hit
    if (hit) {
      o.position.set(hit.cell[0] + 0.5, hit.cell[1] + 0.5, hit.cell[2] + 0.5)
      // Whose block it is (store/terrainShare.ts): mint yours or in your home, amber someone else's, white unbuilt ground.
      const at = s.world.locate(hit.cell[0], hit.cell[1], hit.cell[2])
      ;(o.material as LineBasicMaterial).color.set(cellInReach(s, hit.cell) ? AIM_COLORS[aimAt(at.slot?.key ?? null, at.cell)] : OUTLINE_FAR)
    }
    // The cards up over MAIN (store/mainPlace.ts): the placement follows the cross as you look round, never the mouse
    // resting on the cards. Last, as the cross's ray is cast again here.
    if (cs.placeAim !== null && aimFollows()) followAim(s, aim, airDistance)
    if (now - last.current < 200) return
    last.current = now
    // The chunks in reach of where the walk has taken you, and the one SURVEY would fill.
    const offs: Array<readonly number[]> = []
    for (const sl of s.world.slots) {
      if (offs.length >= REACH_BOXES) break
      if (slotInReach(s, sl.key)) offs.push(sl.off)
    }
    placeReachBoxes(rg, offs)
    const key = surveyTarget(s)
    const sl = key ? s.world.slotByKey(key) : null
    // While SURVEY is held, its own chunk glows instead (SurveyGlow.tsx).
    sv.visible = !!sl && useSurveyHold.getState().since === null
    if (sl) sv.position.set(32 * sl.off[0] + 16, 32 * sl.off[1] + 16, 32 * sl.off[2] + 16)
  })
  return (
    <group ref={frame} name="terrain-marks" visible={false} matrixAutoUpdate={false}>
      {/* The targeted block: a thin plain outline that never blooms (owner, 2026-11-24: "get rid of the block preview glow"). */}
      <lineSegments ref={outline} name="terrain-target-outline" geometry={CURSOR_EDGES} renderOrder={5} material={outlineMaterial} />
      {/* What a smash there would take, pulsing (SmashPreview.tsx): the Compiler in hand, or the Hammer while SMASH is held. */}
      <SmashPreview />
      {/* The ghost at arm's length: the block in hand, see through, where PLACE puts it in open air. */}
      <group ref={ghostGroup} name="terrain-place-ghost" visible={false}>
        <mesh geometry={GHOST_BOX} material={ghost.fill} renderOrder={4} raycast={() => {}} />
        <primitive object={ghost.lines} renderOrder={5} />
      </group>
      {/* Settings > Chunk outlines hides both (ChunkOutlines.tsx). Every chunk in reach in one line set: one draw, not
          one a chunk. Then the brighter box on the chunk SURVEY would fill. */}
      <ChunkOutlines>
        <lineSegments ref={reachGroup} name="terrain-reach-boxes" geometry={reachBoxes} visible={false}>
          <lineBasicMaterial color="#7cffc4" transparent opacity={0.18} {...NO_BLOOM_BLEND} />
        </lineSegments>
        <lineSegments ref={survey} name="terrain-survey-box" geometry={UNIT_EDGES} scale={32} visible={false}>
          <lineBasicMaterial color="#7cffc4" transparent opacity={0.5} {...NO_BLOOM_BLEND} />
        </lineSegments>
      </ChunkOutlines>
      {/* The chunk a SURVEY hold will fill, lit while it is held, flashing as it completes. */}
      <SurveyGlow />
      {/* The edge of the chunk you stand in, glowing as you near it, solid while STAY IN THIS CHUNK is on (ChunkWall.tsx). */}
      <ChunkWall />
      {/* Every developed plot near you keeps a blue outline (DECK-0009 §3.10a); Settings > Chunk outlines hides it. */}
      <ChunkOutlines name="plot-outlines-shown">
        <PlotOutline />
      </ChunkOutlines>
    </group>
  )
}

/** A tap on the blocks means something while TERRAIN is on (it mines; not from behind you in VIEW, where a tap on you is yours), or while a press is TERRAIN's alone. */
function terrainClaims(): boolean {
  return swallowed() || (useTerrain.getState().active && !toolsRest())
}

/** A press TERRAIN took for its own, or one that freed or took the captured mouse in WALK (hooks/useMouseLock.ts): nothing in the scene hears it. */
function swallowed(): boolean {
  return terrainInput.swallowTap || lockSwallowedPress()
}

export function TerrainLayer({ axes }: { axes: ViewAxes }): JSX.Element {
  // Others' blocks round you are read while the scene draws blocks, in every mode (store/terrainShare.ts), as shards are scanned while the app shows them.
  useEffect(() => { sceneDraws(true); return () => sceneDraws(false) }, [])
  return (
    <>
      <Chunks axes={axes} />
      {/* Past where the chunks are drawn in full, a dark grey box for each with blocks, fading in as its blocks drop out. */}
      {/* Terrain far away, as simplified copies in one draw (terrain/farTerrain.ts): where one stands, no box does. */}
      <FarCopies axes={axes} />
      <ChunkFarCubes axes={axes} />
      <Marks axes={axes} />
      {/* Your saved chunks: their gold outlines near you, and the beacon over the one you set as a waypoint. */}
      <StarredChunkMarks axes={axes} />
      <SmashFx axes={axes} />
      <QuarryFx axes={axes} />
      {/* A placed block stuck, or struck loose and flying into you; and the Hammer where it fell out (owner, 2026-12-26). */}
      <LooseFx axes={axes} />
      <HammerPickup axes={axes} />
      <SwarmFx axes={axes} />
      <GatlingFx axes={axes} />
      <UtilityFx axes={axes} />
      <ParkedShip axes={axes} />
      <PadBlocks axes={axes} />
      <SeatMarks axes={axes} />
      <SmashKick />
      <LaunchKick />
      {/* What the blocks hide takes no tap, in every mode; in TERRAIN a tap on them mines (TapOccluder.tsx). */}
      <TapOccluder distance={(r) => (swallowed() ? 0 : blockOcclusion(terrainSession, axes, r))} claims={terrainClaims} />
    </>
  )
}
