/**
 * useTvTerrain.ts: TERRAIN on Cyberspace TV. Reads the blocks round the
 * avatars on tape, flags TERRAIN beats, and keeps the meshes of the chunks
 * a TERRAIN shot draws (scene/TvTerrain.tsx).
 *
 * Separate from the viewer's own TERRAIN (store/useTerrain.ts and
 * store/terrainShare.ts, whose field is not drawn during TV): its own reader
 * (lib/tv/terrainReader.ts), its own region-key cache, its own blocks worker
 * (lib/terrain/makeBlocksClient.ts), all let go when TV ends.
 *
 * Ahead of the shot, as the bag scan reads ahead (store/useTv.ts tick):
 * for the shot on screen and the next TERRAIN_AHEAD queued, any trip with a
 * small step (lib/tv/terrainShot.ts mayBeTerrain) has the chunk of each of
 * its beats read; its beats are flagged; and a TERRAIN shot then has the
 * chunks round those read too (the 26 neighbours, and the ring beyond for
 * the borders), and the meshes of the chunks it opens on made.
 *
 * On screen, during a TERRAIN shot: the chunk the avatar is in and its 26
 * neighbours (27 at most) as of the tape's time, each that has blocks then.
 * A chunk's mesh is made off the page: its blocks stacked as of tape time
 * (ground from the blocks worker, cached), its faces against its six
 * neighbours' borders, greedily meshed in the worker. Meshes are kept by
 * what went into them (MESHES_KEPT), so a chunk whose blocks have not
 * changed is never meshed twice, and one whose blocks change (a layer's
 * publish reached on tape) keeps its old mesh on screen until the new one is
 * in. One chunk job at a time on the stream (the stream box draws about
 * 21.9 frames a second at 1080p), two on the site.
 *
 * Block shading (tvLighting): on the site's /tv each chunk is lit as your
 * own field is, by your Block shading setting (Settings, Effects): its light
 * worked out in the worker from the chunk and its 26 neighbours as of tape
 * time, cached like its mesh, and the chunk drawn only once both are in, so
 * it never shows lit and then darkens. On the stream (lib/tv/broadcast.ts
 * isBroadcast, the streamer's ?broadcast=1) there is no light at all: every
 * chunk draws fully lit and no light job runs.
 *
 * On the 24/7 stream all of this is off (no reader, no worker, nothing
 * drawn, so no TERRAIN shot) until the stream box is measured with it:
 * TV_TERRAIN_ON_STREAM, or `tvTerrain=1` on the streamer's address.
 *
 * Watching only: nothing here makes a signature, publishes or keeps anything past TV.
 */

import { create } from 'zustand'
import { CYBERSPACE_RELAY, queryAnyChecked, queryAnyUnverified, relayConnected, subscribeOne } from '../lib/relay'
import { touchFirst } from '../lib/frameGate'
import { verifyOnce } from '../lib/verifiedSigs'
import { KeyChecks } from '../lib/terrain/builderStatus'
import { makeBlocksClient, type BlocksClient } from '../lib/terrain/makeBlocksClient'
import { borderSlab, type Borders } from '../lib/terrain/mesh'
import { BYTES } from '../lib/materials/craft/kit'
import type { CraftField } from '../lib/materials/craft/cells'
import type { ChunkDrawing } from '../lib/terrain/makeBlocksClient'
import { chunkField, hasCraft, placeOf } from '../lib/materials/craft/field'
import { askOf, CORNERS_VIEW } from '../lib/materials/craft/limit'
import { craftLooks, type CraftAsk, type CraftLook } from '../terrain/craftBudget'
import { Retries } from '../lib/terrain/retries'
import { clearTable } from '../lib/terrain/blocks'
import { FOOT, aroundIndex, lightTables, shadedColumns } from '../lib/terrain/light'
import { chunkInSpace, chunkKey, chunkOf, type ChunkBase } from '../lib/terrain/coords'
import { isBroadcast } from '../lib/tv/broadcast'
import { TV_RELAY_CAP, TvTerrainReader, farReaderLimits, type ChunkAsOf, type TvReaderLimits, type TvTerrainDeps } from '../lib/tv/terrainReader'
import { beatChunk, flagTerrainBeats, isTerrainShot, mayBeTerrain, neighbourhood, terrainStep, type TerrainCamera } from '../lib/tv/terrainShot'
import type { TvVoxels } from '../lib/tv/terrainCamera'
import { BURST_MS, DROP_MS, GHOST_AHEAD_S, diffBlocks, ghostCells, type BlockDiff, type CellList } from '../lib/tv/terrainEdits'
import { pruneStays, shotOpensAt, type Shot, type SurveyFacts } from '../lib/tv/director'
import { GROUND_LOOK } from '../lib/terrain/assay'
import { OPEN_GROUND, type GroundRevision } from '../lib/terrain/groundRevision'
import { hardnessFolded } from '../lib/terrain/generate'
import type { Position } from '../lib/space'
import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../lib/events'
import { LAYER_KIND } from '../lib/terrain/blockLayer'
import { tvIsOn } from './tvOn'
import { useMutes } from './useMutes'
import { useLayers } from './useLayers'

/** How many queued shots after the one on screen are read ahead. */
export const TERRAIN_AHEAD = 2
/** The chunks drawn: the avatar's and its neighbours out to this ring (27). */
export const DRAW_RING = 1
/**
 * The chunks read round a TERRAIN shot's beat chunk (readRing): the drawn
 * 27, and what their meshes and light read. On the stream, only the drawn
 * ring's face neighbours (81: borders only, no light there). On the site,
 * lit, every neighbour of the drawn ring (125) and the two rows over each
 * drawn chunk's sky (SKY), up to 4 chunks over the beat's (175).
 */
export const BORDER_RING = 2
/** The most chunks drawn at once. */
export const MAX_DRAWN = 27
/** The most chunks read for one shot. */
export const SHOT_READ_MAX = 350
/** Meshes kept: the chunks drawn and the next shot's opening ones. */
export const MESHES_KEPT = 54
/** A chunk job not asked for again in this long is dropped (ms). */
export const JOB_STALE_MS = 20_000

/** One chunk on screen. */
export interface DrawnChunk {
  key: string
  base: ChunkBase
  meshKey: string
  mesh: ChunkDrawing
  /** Its light (lib/terrain/light.ts computeLight's bytes) where TV lights its blocks (tvLighting), else null. */
  light: Uint8Array<ArrayBuffer> | null
  lightKey: string | null
  /** The tape time it was drawn as of, and its own blocks' signature then (lib/tv/terrainReader.ts ChunkAsOf): a later drawing with another is an edit. */
  t: number
  sig: string
}

/** A chunk's change playing on screen (lib/tv/terrainEdits.ts): its blocks dropping in and shattering, from `start` (performance.now() ms); its new mesh shown from `swapAt`. */
export interface TvBurst {
  id: number
  key: string
  base: ChunkBase
  diff: BlockDiff
  start: number
  swapAt: number
}

/** A chunk's ghost (lib/tv/terrainEdits.ts ghostCells): the cells layers published a little after tape time will place. */
export interface TvGhost {
  key: string
  base: ChunkBase
  cells: CellList
  /** What it was worked out from: the chunk's signature and the later layers' ids. */
  from: string
}

/**
 * TERRAIN's edits on screen, for scene/TvTerrain.tsx (read each frame, no
 * render): the bursts playing (MAX_BURSTS at most) and each drawn chunk's
 * ghost. `version` changes whenever either does.
 */
export const tvTerrainEdits: { bursts: TvBurst[]; ghosts: Map<string, TvGhost>; version: number } = { bursts: [], ghosts: new Map(), version: 0 }
/** The most bursts on screen at once; the oldest goes first. */
export const MAX_BURSTS = 6
/** A change is played as a burst only when tape time went forward from the drawing it changes, by at most this (s): a cut back in time is not an edit. */
export const EDIT_WINDOW_S = 15 * 60

/**
 * Whether TV lights its blocks: on the site, by your Block shading setting;
 * never on the stream (lib/tv/broadcast.ts isBroadcast), where no light job
 * runs and every chunk draws fully lit.
 */
export function tvLighting(): boolean {
  return !isBroadcast() && useLayers.getState().blockShading
}

interface TvTerrainView {
  /** The chunks a TERRAIN shot draws now, with their meshes (MAX_DRAWN at most). */
  drawn: DrawnChunk[]
}

export const useTvTerrain = create<TvTerrainView>(() => ({ drawn: [] }))

/** What TV's state says, for the tick: the shot, the moment on tape, the avatars, and the TERRAIN camera. */
export interface TvTerrainFrame {
  shot: Shot | null
  tapeTime: number | null
  avatars: Record<string, { position: Position; plane: number }>
  terrain: (TerrainCamera & { shot: string }) | null
}

/** Whether the shot on screen plays as TERRAIN (store/useTv.ts sets `terrain` as the shot begins). */
export function terrainOn(s: Pick<TvTerrainFrame, 'shot' | 'terrain'>): boolean {
  return s.terrain !== null && s.shot !== null && s.terrain.shot === s.shot.id
}

let run = 0
let reader: TvTerrainReader | null = null
let client: BlocksClient | null = null
let override: Partial<TvTerrainDeps> | null = null
/** This TV run's: set when it ends (liveDeps). */
let life = { ended: false }
/** Builder keys' namings found, and the keys past every page read (lib/terrain/builderStatus.ts KeyChecks), for one TV run. */
const tvKeyChecks = (): KeyChecks => new KeyChecks({ verify: verifyOnce, nearFirstUse: 'before' })
let keyChecks = tvKeyChecks()
/** The shot on screen: never pruned under it (prepareShot). Set by store/useTv.ts as a shot begins, and by every tick. */
let onScreenShot: Shot | null = null

/** A shot came on screen (store/useTv.ts beginShot): from now on no read-ahead prunes it. */
export function tvTerrainShotBegins(shot: Shot | null): void {
  onScreenShot = shot
}
/** Shots read for, this tape. */
const prepared = new Set<string>()
/** Meshes by what went into them; null for a chunk with no face to draw. */
const meshes = new Map<string, ChunkDrawing | null>()
/** Lights by what went into them (the chunk and its neighbours as of tape time). */
const lights = new Map<string, Uint8Array<ArrayBuffer>>()
interface Job { key: string; pri: number; touched: number; run: () => Promise<void> }
const jobs = new Map<string, Job>()
let running = 0
/** Bumped as each chunk job ends, so what is drawn is worked out again. */
let meshVersion = 0
/** The chunks drawn, by chunk key: a chunk being meshed again stays on screen as it was. */
let shown = new Map<string, DrawnChunk>()
let lastWant = ''
let lastMuted: unknown = null
/** Bumped when a burst's new mesh is due on screen, so the drawing is worked out again. */
let editVersion = 0
let burstId = 0
/** Each chunk whose change is playing: the signature its new mesh shows, and when (Infinity while the change is still being worked out). */
const holds = new Map<string, { sig: string; until: number }>()
const editTimers = new Set<ReturnType<typeof setTimeout>>()

/** Bumped whenever the edits are cleared (a new tape, off TERRAIN, TV ended): any burst or ghost still being worked out for the old ones is dropped. */
let editRun = 0
/** The ghost each drawn chunk wants now (its `from`): a result worked out for anything else is dropped. */
const ghostWanted = new Map<string, string>()
/**
 * Whose layers may ghost at a tape time: the tape's director decides, by the
 * rules a BUILDING beat keeps (store/useTv.ts registers lib/tv/director.ts
 * mayShow). None until it does.
 */
let ghostRule: ((author: string, t: number) => boolean) | null = null

/** Set whose layers may ghost (store/useTv.ts); null: nobody's. */
export function setTvGhostRule(rule: ((author: string, t: number) => boolean) | null): void {
  ghostRule = rule
}

function clearEdits(): void {
  editRun++
  ghostWanted.clear()
  holds.clear()
  for (const tm of editTimers) clearTimeout(tm)
  editTimers.clear()
  if (tvTerrainEdits.bursts.length || tvTerrainEdits.ghosts.size) {
    tvTerrainEdits.bursts = []
    tvTerrainEdits.ghosts = new Map()
    tvTerrainEdits.version++
  }
}

/** Work the drawing out again at `at` (performance.now() ms): a burst's new mesh due. */
function redrawAt(at: number): void {
  const tm = setTimeout(() => {
    editTimers.delete(tm)
    // A timer can come a little early (its wait is cut to whole milliseconds). Drawn then, the new mesh would still be held, and nothing would ask again: wait for the rest.
    if (performance.now() < at) redrawAt(at)
    else editVersion++
  }, Math.max(0, at - performance.now()))
  editTimers.add(tm)
}

/**
 * A drawn chunk's blocks changed as tape time went forward: what changed,
 * from the two stackings (cached by the reader), played as a burst. The old
 * mesh stays on screen while the placed blocks drop in, the new one from
 * when they land (and the removed shatter). Nothing changed in the chunk's
 * own blocks (only a neighbour's): the new mesh at once.
 */
function startBurst(r: TvTerrainReader, old: DrawnChunk, sig: string, t: number): void {
  const id = editRun
  const key = old.key
  holds.set(key, { sig, until: Infinity })
  void Promise.all([r.blocksAsOf(old.base, old.t), r.blocksAsOf(old.base, t)]).then(([before, after]) => {
    if (id !== editRun || holds.get(key)?.sig !== sig) return
    const now = performance.now()
    const diff = before && after ? diffBlocks(before, after) : null
    const swapAt = diff && diff.placedAll > 0 ? now + DROP_MS : now
    holds.set(key, { sig, until: swapAt })
    if (diff && diff.placedAll + diff.removedAll > 0) {
      const live = tvTerrainEdits.bursts.filter((b) => now - b.start < BURST_MS + 100)
      live.push({ id: ++burstId, key, base: old.base, diff, start: now, swapAt })
      tvTerrainEdits.bursts = live.slice(-MAX_BURSTS)
      tvTerrainEdits.version++
    }
    redrawAt(swapAt)
  }, () => {
    if (id !== editRun) return
    holds.delete(key)
    editVersion++
  })
}

/** A drawn chunk's ghost as of tape time `t`, worked out again only when its blocks or its later layers change. */
function ghostFor(r: TvTerrainReader, a: ChunkAsOf, t: number): void {
  const rule = ghostRule
  const soon = rule ? a.later.filter((l) => l.createdAt > t && l.createdAt <= t + GHOST_AHEAD_S && rule(l.author, t)) : []
  const from = soon.length ? `${a.signature}|${soon.map((l) => l.id).sort().join(',')}` : ''
  if ((ghostWanted.get(a.key) ?? '') === from) return
  ghostWanted.set(a.key, from)
  if (!from) {
    ghostWanted.delete(a.key)
    if (tvTerrainEdits.ghosts.delete(a.key)) tvTerrainEdits.version++
    return
  }
  const id = editRun
  void r.blocksAsOf(a.base, t).then((now) => {
    // Only the ghost this chunk still wants: a slower answer for an older one is dropped.
    if (id !== editRun || !now || ghostWanted.get(a.key) !== from) return
    const cells = ghostCells(soon, a.base.plane as 0 | 1, now, t)
    if (cells.count === 0) tvTerrainEdits.ghosts.delete(a.key)
    else tvTerrainEdits.ghosts.set(a.key, { key: a.key, base: a.base, cells, from })
    tvTerrainEdits.version++
  }, () => { /* asked again with the next drawing */ })
}

/**
 * The blocks round the TERRAIN shot's avatar as of tape time, for TV's
 * camera (lib/tv/terrainCamera.ts: how far back the chase arm goes, and
 * whether the cutaway is needed): the 3 by 3 by 3 chunks drawn, by the same
 * centre. A chunk whose blocks change on tape keeps its old ones here until
 * the new are stacked. References to the reader's own stacked blocks, so it
 * costs no copy; let go with what is drawn.
 */
export const tvTerrainVoxels: TvVoxels = { corner: null, cells: new Array<Uint8Array | null | undefined>(27).fill(undefined) }
/** The signature of what each voxel chunk holds or is being stacked for ('0' for a chunk with nothing in it). */
const voxelSigs: Array<string | null> = new Array<string | null>(27).fill(null)

function clearVoxels(): void {
  tvTerrainVoxels.corner = null
  tvTerrainVoxels.cells.fill(undefined)
  voxelSigs.fill(null)
}

/**
 * Keep the camera's blocks for the 27 chunks round `centre` as of tape time
 * (each stacked once per signature, by the reader's cache). `asOf` is the
 * drawing's own (drawFor's memo), so each chunk is worked out once a drawing.
 */
function voxelsFor(r: TvTerrainReader, centre: ChunkBase, t: number, asOf: (b: ChunkBase) => ChunkAsOf | null): void {
  const had = tvTerrainVoxels.corner
  if (!had || had.x !== centre.x - 32n || had.y !== centre.y - 32n || had.z !== centre.z - 32n || had.plane !== centre.plane) {
    clearVoxels()
    tvTerrainVoxels.corner = { x: centre.x - 32n, y: centre.y - 32n, z: centre.z - 32n, plane: centre.plane }
  }
  const corner = tvTerrainVoxels.corner as NonNullable<TvVoxels['corner']>
  const cells = tvTerrainVoxels.cells
  const id = run
  for (let cz = 0; cz < 3; cz++) for (let cy = 0; cy < 3; cy++) for (let cx = 0; cx < 3; cx++) {
    const i = cx + 3 * cy + 9 * cz
    const b: ChunkBase = { x: corner.x + 32n * BigInt(cx), y: corner.y + 32n * BigInt(cy), z: corner.z + 32n * BigInt(cz), plane: corner.plane }
    if (!chunkInSpace(b)) { cells[i] = null; voxelSigs[i] = '0'; continue }
    const a = asOf(b)
    // Not read yet: open to the camera until it is.
    if (!a) continue
    if (!a.surveyed && !a.cells) { cells[i] = null; voxelSigs[i] = '0'; continue }
    if (voxelSigs[i] === a.signature) continue
    const sig = a.signature
    voxelSigs[i] = sig
    void r.blocksAsOf(b, t).then(
      (blocks) => { if (id === run && tvTerrainVoxels.corner === corner && voxelSigs[i] === sig) cells[i] = blocks },
      () => { if (voxelSigs[i] === sig) voxelSigs[i] = null },
    )
  }
}

/** For tests: replace what the reader talks to (null puts the real one back). Takes effect at the next start. */
export function setTvTerrainDeps(next: Partial<TvTerrainDeps> | null): void {
  override = next
}

/**
 * The reader's real deps. `life.ended` is set when TV ends: every relay
 * question after that throws, before it is sent and when it comes back, so
 * a builder key's paging (keyStatusOn, which can run to many pages) stops
 * with the reader too.
 */
function liveDeps(life: { ended: boolean }): TvTerrainDeps {
  const ask = async (f: Parameters<typeof queryAnyChecked>[1]): ReturnType<typeof queryAnyChecked> => {
    if (life.ended) throw new Error('TV ended')
    const r = await queryAnyChecked([CYBERSPACE_RELAY], f)
    if (life.ended) throw new Error('TV ended')
    return r
  }
  // A builder key's pages, not checked as they land: the lookup checks the few actions that name or retire a key (AskRelay).
  const askUnverified = async (f: Parameters<typeof queryAnyUnverified>[1]): ReturnType<typeof queryAnyUnverified> => {
    if (life.ended) throw new Error('TV ended')
    const r = await queryAnyUnverified([CYBERSPACE_RELAY], f)
    if (life.ended) throw new Error('TV ended')
    return r
  }
  return {
    query: async (f) => {
      const r = await ask(f)
      if (r.trouble) throw new Error(`canonical relay: ${String(r.trouble)}`)
      return r.events
    },
    // A key whose naming lay past every page read is not read for again for a while (DEEP_UNKNOWN_MS): the same pages would come back.
    keyStatus: (author, keys, hints) => keyChecks.status(askUnverified, author, keys, hints),
    ground: async (base, revision) => {
      if (!client) throw new Error('TV ended')
      return (await client.generateChunk(base, revision)).blocks
    },
    verify: (ev) => verifyOnce(ev),
    muted: () => useMutes.getState().muted.pubkeys,
    now: () => Date.now(),
  }
}

/** The real deps for a TV run that has `life` (tests: what happens once it has ended). */
export function liveTvTerrainDepsForTest(life: { ended: boolean }): TvTerrainDeps {
  return liveDeps(life)
}

/**
 * TERRAIN on the 24/7 stream: off until the stream box has been measured
 * with it (the coordinator, 2026-11-28), so merging changes the site's /tv
 * only. The streamer can try it with `tvTerrain=1` on its address.
 */
export const TV_TERRAIN_ON_STREAM = false

/**
 * Whether TV reads and draws TERRAIN: always on the site's /tv; on the
 * stream (lib/tv/broadcast.ts isBroadcast) only with TV_TERRAIN_ON_STREAM
 * or `tvTerrain=1` in the address.
 */
export function tvTerrainOn(search: string = searchForTest ?? (typeof window !== 'undefined' && window.location ? window.location.search : '')): boolean {
  if (!isBroadcast() || TV_TERRAIN_ON_STREAM) return true
  return new URLSearchParams(search).get('tvTerrain') === '1'
}
let searchForTest: string | null = null
/** For tests: the address's query as tvTerrainOn reads it (null: the page's own). */
export function setTvTerrainSearchForTest(search: string | null): void {
  searchForTest = search
}

/**
 * TV came on: a reader and a blocks worker of its own (none where TERRAIN is
 * off on TV: tvTerrainOn). `limits`: the reader's (a far focus's are smaller:
 * lib/tv/terrainReader.ts farReaderLimits); TV's own otherwise.
 */
export function startTvTerrain(limits?: TvReaderLimits): void {
  stopTvTerrain()
  if (!tvTerrainOn()) return
  client = makeBlocksClient()
  life = { ended: false }
  reader = new TvTerrainReader({ ...liveDeps(life), ...override }, limits)
}

/** TV went off: everything let go, the worker and TV's region keys too. */
export function stopTvTerrain(): void {
  run++
  life.ended = true
  client?.release('TV ended')
  client = null
  // Its region keys go with it, and anything it still has under way stops asking relays.
  reader?.end()
  reader = null
  keyChecks = tvKeyChecks()
  meshes.clear()
  lights.clear()
  craftAsks.clear()
  missed.clear()
  newTapeTvTerrain()
}

/** A new tape: nothing of the last one's shots drawn or read for (what was read stays, as the bag scan's does). */
export function newTapeTvTerrain(): void {
  prepared.clear()
  preparedDone.clear()
  jobs.clear()
  running = 0
  run++
  shown = new Map()
  lastWant = ''
  clearVoxels()
  clearEdits()
  // Nothing drawn now: nothing held back from eviction either.
  reader?.pin([])
  if (useTvTerrain.getState().drawn.length) useTvTerrain.setState({ drawn: [] })
}

/** How many region keys TV holds now: the reader's own, none once TV ends (tests). */
export function tvRegionKeysHeld(): number {
  return reader?.keysHeld() ?? 0
}

/** The reader of this TV run (tests, and the scene's probe). */
export function tvTerrainReader(): TvTerrainReader | null {
  return reader
}

/** Whether nothing is being read or meshed (tests). */
export function tvTerrainIdle(): boolean {
  return running === 0 && jobs.size === 0
}

/** How many lights are kept (tests). */
export function tvTerrainLightsKept(): number {
  return lights.size
}

/** Whether the mesh made from `key` is kept (tests: lib/tv meshKeyOf). */
export function tvTerrainHasMesh(key: string): boolean {
  return meshes.has(key)
}

/** How many meshes are kept (tests). */
export function tvTerrainMeshesKept(): number {
  return meshes.size
}

/**
 * From TV's tick: read ahead for the shots coming, and work out what the
 * TERRAIN shot on screen draws now.
 */
export function tvTerrainTick(s: TvTerrainFrame, queue: readonly Shot[]): void {
  onScreenShot = s.shot
  const r = reader
  if (!r) return
  for (const shot of [s.shot, ...queue.slice(0, TERRAIN_AHEAD)]) if (shot) tvTerrainPrepare(shot)
  drawFor(s, r)
  pump()
}

/** Distinct chunks, in the order first met. */
function distinct(bases: Iterable<ChunkBase>): ChunkBase[] {
  const out = new Map<string, ChunkBase>()
  for (const b of bases) { const k = chunkKey(b); if (!out.has(k)) out.set(k, b) }
  return [...out.values()]
}

/** Shots whose read-ahead has finished, this tape (tvTerrainShotReady). */
const preparedDone = new Set<string>()

/**
 * Whether a shot's TERRAIN read-ahead is done (its beats flagged, and a
 * TERRAIN shot's opening chunks read), or has nothing to do: TV holds a
 * tape's first shot on TUNING until it is (store/useTv.ts), since a shot
 * begins as TERRAIN or not and its flags come from these reads.
 */
export function tvTerrainShotReady(shot: Shot): boolean {
  return !reader || !mayBeTerrain(shot) || preparedDone.has(shot.id)
}

/** Start a shot's read-ahead, once a tape (tvTerrainTick for the next few; store/useTv.ts for a tape's first shot wherever it is queued). */
export function tvTerrainPrepare(shot: Shot): void {
  const r = reader
  if (!r || prepared.has(shot.id) || !mayBeTerrain(shot)) return
  prepared.add(shot.id)
  void prepareShot(shot, r, run)
}

async function prepareShot(shot: Shot, r: TvTerrainReader, id: number): Promise<void> {
  try { await prepareShotNow(shot, r, id) } finally { if (id === run) preparedDone.add(shot.id) }
}

/** Read a shot's chunks, flag its beats, and for a TERRAIN shot read round them and mesh where it opens. */
async function prepareShotNow(shot: Shot, r: TvTerrainReader, id: number): Promise<void> {
  const beatBases = distinct(shot.beats.filter(terrainStep).map(beatChunk))
  await r.prepare(beatBases)
  if (id !== run) return
  flagTerrainBeats(shot.beats, (b, t) => r.surveyedAsOf(b, t))
  if (!isTerrainShot(shot)) return
  // The drawn ring first, then what its meshes (and on the site its light) read.
  const lit = tvLighting()
  const near = distinct(beatBases.flatMap((b) => neighbourhood(b, DRAW_RING)))
  const far = distinct(beatBases.flatMap((b) => readRing(b, lit)))
  await r.prepare(distinct([...near, ...far]).slice(0, SHOT_READ_MAX))
  if (id !== run) return
  acceptStays(shot, r)
  void describeStays(shot, r, id).catch(() => { /* the chiron says BUILDING, and the next read-ahead tries again */ })
  // The candidates its reader did not accept taken out now, as beginShot will (store/useTv.ts), so where and when it opens is meshed as it will
  // open; never under a shot already playing, whose beats are being played by index.
  if (shot !== onScreenShot && !pruneStays(shot, (b) => b.accepted === true)) return
  // Where it opens: meshed ahead, behind whatever is on screen now.
  const first = shot.beats[0]
  const at = terrainStep(first) ? first.from.position : first.action.position
  const plane = terrainStep(first) ? first.from.plane : first.action.plane
  const centre = chunkOf(at.x, at.y, at.z, plane)
  // At the tape time it opens at, as beginShot opens it (lib/tv/director.ts shotOpensAt: a second early before a BUILDING beat).
  const opensAt = shotOpensAt(shot)
  for (const b of neighbourhood(centre, DRAW_RING)) {
    const a = r.asOf(b, opensAt)
    if (!a || (!a.surveyed && !a.cells)) continue
    queueMesh(r, a, opensAt, 10 + far1(b, centre), craftAsks.get(a.signature) ? 'near' : undefined)
    if (lit) queueLight(r, a, opensAt, 10 + far1(b, centre))
  }
  pump()
}

/**
 * Which of a TERRAIN shot's BUILDING beats play (lib/tv/director.ts Beat
 * `stay`, `accepted`): those whose layer this reader counts in its chunk at
 * its time. The tape read only the layer's tags; the reader is what checks
 * it: its builder key valid for the author it names (§4.4, so a layer
 * naming someone else is never theirs), no tagged move of the author's in
 * its look-back or up to NB_SKEW_S after (lib/tv/terrainReader.ts), not by
 * anyone the viewer muted, not one tagged itself. Anything it cannot say
 * yet is not accepted: the beat is passed over (fail closed).
 */
export function acceptStays(shot: Shot, r: TvTerrainReader): void {
  for (const b of shot.beats) {
    if (!b.stay) continue
    const a = b.stayChunk ? r.asOf(b.stayChunk, b.at) : null
    if (a && a.layers.some((l) => l.id === b.id)) b.accepted = true
    else delete b.accepted
  }
}

/**
 * What each accepted BUILDING beat's layer did (lib/tv/director.ts Beat
 * `edit`), for the chiron (SURVEYING, MINING · 37 BLOCKS, BUILDING · 12
 * BLOCKS) and the survey card. Its blocks a second before and at its time
 * (the reader's stackings, cached) say how many it placed and took; a plane
 * it surveys first then (its survey date its own) is a survey, whose card
 * says the ground as anyone can make it at that corner (its family and
 * hardness from the blocks worker), or that it is a developed plot. Never
 * what is buried, nor a count of any kind of block.
 */
export async function describeStays(shot: Shot, r: TvTerrainReader, id: number): Promise<void> {
  for (const b of shot.beats) {
    if (!b.stay || !b.accepted || b.edit || !b.stayChunk) continue
    const chunk = b.stayChunk
    const [before, after] = await Promise.all([r.blocksAsOf(chunk, b.at - 1), r.blocksAsOf(chunk, b.at)])
    if (id !== run) return
    // A chunk with nothing in it then: no blocks to count, the next beat may have some.
    if (!after) continue
    const d = diffBlocks(before ?? new Uint8Array(after.length), after)
    const a = r.asOf(chunk, b.at)
    const layer = a?.layers.find((l) => l.id === b.id)
    const plane = layer?.planes.find((p) => p.plane === chunk.plane)
    const first = !!(plane && plane.survey && plane.surveyed === layer!.createdAt)
    let survey: SurveyFacts | undefined
    if (first && a) {
      const developed = a.baseRevision === OPEN_GROUND
      let ground = 'Open', rock: number | null = null, hardness: number | null = null, folded = false
      if (!developed && a.baseRevision !== null && client) {
        try {
          const g = await client.generateChunk(chunk, a.baseRevision as GroundRevision)
          const look = GROUND_LOOK[g.family]
          ground = look?.name ?? g.family
          rock = look?.rock ?? g.top
          // Revision 4 reads hardness folded, |K - 8| of the most extreme cube (out of 8), as its survey card does.
          folded = hardnessFolded(a.baseRevision as GroundRevision)
          hardness = folded ? g.maxHardness : g.maxK
        } catch { /* the card says what it knows */ }
      }
      if (id !== run) return
      survey = { ground, rock, hardness, ...(folded ? { folded } : {}), surveyed: plane!.surveyed, developed }
    }
    b.edit = { kind: first ? 'survey' : d.removedAll > d.placedAll ? 'mine' : 'build', placed: d.placedAll, removed: d.removedAll, ...(survey ? { survey } : {}) }
  }
}

/**
 * The chunks read round a drawn ring's centre: the ring, and its face
 * neighbours (unlit, 81), or every neighbour of it and the rows over each
 * drawn chunk's sky (lit, 175). A drawn chunk seen to hold crafted pieces has
 * the rest of its neighbours read then (readsOf).
 */
export function readRing(centre: ChunkBase, lit: boolean): ChunkBase[] {
  const out = new Map<string, ChunkBase>()
  const add = (o: readonly [number, number, number]): void => {
    const b = step(centre, o)
    if (chunkInSpace(b)) out.set(chunkKey(b), b)
  }
  for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
    const far = [dx, dy, dz].filter((v) => Math.abs(v) === 2).length
    if (lit || far <= 1) add([dx, dy, dz])
  }
  if (lit) for (const dy of [3, 4]) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) add([dx, dy, dz])
  return [...out.values()]
}

/** The chunks a drawn chunk's mesh and light read: its face neighbours (unlit; all 26 only for one that holds crafted pieces, whose shapes follow every one), or its 26 neighbours and its sky (lit). */
function readsOf(b: ChunkBase, lit: boolean, holds: boolean): ChunkBase[] {
  return (lit ? [...AROUND, ...SKY] : holds ? AROUND : FACES).map((o) => step(b, o)).filter(chunkInSpace)
}

/** The six face neighbours, in mesh.ts Borders order: -x, +x, -y, +y, -z, +z. */
const FACES: ReadonlyArray<readonly [number, number, number]> = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]]
const step = (b: ChunkBase, o: readonly [number, number, number]): ChunkBase => ({ x: b.x + 32n * BigInt(o[0]), y: b.y + 32n * BigInt(o[1]), z: b.z + 32n * BigInt(o[2]), plane: b.plane })
/** How many chunks apart, on the furthest axis (0 for the same chunk, 1 for a neighbour). */
function far1(a: ChunkBase, b: ChunkBase): number {
  const d = (u: bigint, v: bigint): number => Number((u > v ? u - v : v - u) / 32n)
  return Math.max(d(a.x, b.x), d(a.y, b.y), d(a.z, b.z))
}

/**
 * A chunk's mesh key as of tape time: its own signature and its six
 * neighbours' (their borders shape its faces). '?' for a neighbour not read
 * yet, so the mesh is made again once it is.
 */
export function meshKeyOf(r: TvTerrainReader, a: ChunkAsOf, t: number): string {
  const sides = FACES.map((o) => {
    const n = step(a.base, o)
    if (!chunkInSpace(n)) return '0'
    const na = r.asOf(n, t)
    if (!na) return '?'
    return na.surveyed || na.cells ? na.signature : '0'
  })
  return [a.signature, ...sides].join('#')
}

/** What each chunk's crafted pieces ask for (lib/materials/craft/limit.ts), by its signature, once it has been read for its mesh; none for one without any. */
const craftAsks = new Map<string, { near: number; plain: number }>()
/** Meshes and lights that failed, and when each may be asked for again. */
const missed = new Retries<string>()
let seeThrough: Uint8Array | null = null

/** How the chunks drawn have their crafted pieces, within the whole view's limit: the shot's own first. TV looks at a build from near, so never without the finest parts. */
function looksFor(ring: ReadonlyArray<ChunkBase>, centre: ChunkBase, asOf: (b: ChunkBase) => ChunkAsOf | null): Map<string, CraftLook> {
  const asks = new Map<string, CraftAsk>()
  if (craftAsks.size) for (const b of ring) {
    const a = asOf(b), ask = a && craftAsks.get(a.signature)
    if (ask) asks.set(a.signature, { ...ask, away: far1(b, centre), look: null })
  }
  return craftLooks(asks)
}

/** Ask for a chunk's mesh as of tape time `t`: stacked, bordered, meshed in the worker. `look` is how its crafted pieces are drawn, once it is known to hold any. */
function queueMesh(r: TvTerrainReader, a: ChunkAsOf, t: number, pri: number, look: CraftLook | undefined): string {
  // Crafted pieces' shapes follow the cells round them, so every neighbour counts.
  const key = look ? `C#${keyOver(r, a, t, AROUND)}#${look}` : meshKeyOf(r, a, t)
  const now = performance.now()
  if (meshes.has(key) || (look && key.includes('#?#')) || !missed.ready(key, now)) return key
  const had = jobs.get(key)
  if (had) { had.pri = Math.min(had.pri, pri); had.touched = now; return key }
  const base = a.base
  const id = run
  jobs.set(key, {
    key, pri, touched: now,
    run: async () => {
      const own = await r.blocksAsOf(base, t)
      if (id !== run) return
      if (!own) { keepMesh(key, null); return }
      const around: Array<Uint8Array | null> = new Array(27).fill(null)
      const holds = hasCraft(own)
      // Its corner neighbours are read for no other chunk's sake where nothing is lit.
      if (holds) { await r.prepare(readsOf(base, false, true)); if (id !== run) return }
      await Promise.all((holds ? AROUND : FACES).map(async (o) => {
        const n = step(base, o)
        around[aroundIndex(o[0], o[1], o[2])] = chunkInSpace(n) ? await r.blocksAsOf(n, t) : null
      }))
      around[aroundIndex(0, 0, 0)] = own
      const c = client
      if (!c || id !== run) return
      let craft: CraftField | undefined
      if (holds) {
        const field = chunkField(around, placeOf(base))
        // Seen to hold crafted pieces for the first time: asked for again as such, and drawn once it has its place in the whole view.
        if (!look) { craftAsks.set(a.signature, askOf(field, (seeThrough ??= clearTable()))); queueMesh(r, a, t, pri, 'near'); return }
        if (look !== 'blocks' && missed.times(key) < 2) craft = look === 'plain' ? { ...field, look } : field
      }
      const borders = FACES.map(([x, y, z], face) => { const nb = around[aroundIndex(x, y, z)]; return nb ? borderSlab(nb, face ^ 1) : null })
      const m = await c.meshChunkAsync(own, borders as Borders, craft)
      if (id === run) keepMesh(key, m.quads > 0 || m.craft ? m : null)
    },
  })
  return key
}

/**
 * The chunks above whose columns shade a chunk's sky (as TerrainWorld
 * lightInputs takes every held chunk 2 or more up within one across): the
 * rows 2 and 3 up, and the eight round each. All must be read before the
 * light is worked out: one not read is unknown, never taken for open sky.
 */
const SKY: ReadonlyArray<readonly [number, number, number]> = [2, 3].flatMap((dy) => [-1, 0, 1].flatMap((dz) => [-1, 0, 1].map((dx) => [dx, dy, dz] as const)))
const AROUND: ReadonlyArray<readonly [number, number, number]> = [-1, 0, 1].flatMap((dz) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy, dz] as const)))
let passTable: Uint8Array | null = null

/** A chunk's light key as of tape time: its own signature, its 26 neighbours' and the chunks over its sky ('?' for one not read). */
export function lightKeyOf(r: TvTerrainReader, a: ChunkAsOf, t: number): string {
  return `L#${keyOver(r, a, t, AROUND)}#${keyOver(r, a, t, SKY)}`
}

/** The signatures as of tape time of the chunks at `offsets` from a chunk, '?' for one not read. */
function keyOver(r: TvTerrainReader, a: ChunkAsOf, t: number, offsets: ReadonlyArray<readonly [number, number, number]>): string {
  return offsets.map((o) => {
    const n = step(a.base, o)
    if (!chunkInSpace(n)) return '0'
    const na = r.asOf(n, t)
    if (!na) return '?'
    return na.surveyed || na.cells ? na.signature : '0'
  }).join('#')
}

/** Ask for a chunk's light as of tape time `t`: from its blocks and its 26 neighbours', and the columns above, worked out in the worker. */
function queueLight(r: TvTerrainReader, a: ChunkAsOf, t: number, pri: number): string {
  const key = lightKeyOf(r, a, t)
  // A neighbour or a chunk over the sky not read yet: unknown, so no light until it is (drawFor reads it).
  const now = performance.now()
  if (lights.has(key) || key.includes('#?') || !missed.ready(key, now)) return key
  const had = jobs.get(key)
  if (had) { had.pri = Math.min(had.pri, pri); had.touched = now; return key }
  const base = a.base
  const id = run
  jobs.set(key, {
    key, pri, touched: now,
    run: async () => {
      const around = await Promise.all(AROUND.map(async (o) => {
        const n = step(base, o)
        return chunkInSpace(n) ? r.blocksAsOf(n, t) : null
      }))
      const ordered: Array<Uint8Array | null> = new Array(27).fill(null)
      AROUND.forEach((o, i) => { ordered[aroundIndex(o[0], o[1], o[2])] = around[i] })
      let skyTop: Uint8Array | null = null
      for (const o of SKY) {
        const n = step(base, o)
        if (!chunkInSpace(n)) continue
        const above = await r.blocksAsOf(n, t)
        if (!above) continue
        passTable ??= lightTables().pass
        const cols = shadedColumns(above, passTable)
        skyTop ??= new Uint8Array(FOOT * FOOT).fill(1)
        for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (cols[x + 32 * z]) skyTop[(o[0] + 1) * 32 + x + FOOT * ((o[2] + 1) * 32 + z)] = 0
      }
      const c = client
      if (!c || id !== run) return
      const bytes = await c.lightChunkAsync(ordered, skyTop, ordered.some((b) => b !== null && hasCraft(b)))
      if (id !== run) return
      lights.delete(key)
      lights.set(key, bytes)
      const onScreen = new Set([...shown.values()].map((d) => d.lightKey))
      for (const k of lights.keys()) {
        if (lights.size <= MESHES_KEPT) break
        if (!onScreen.has(k)) lights.delete(k)
      }
    },
  })
  return key
}

const cornersOf = (m: ChunkDrawing | null): number => (m?.craft ? (m.craft.solid.bytes.length + m.craft.glass.bytes.length) / BYTES : 0)

function keepMesh(key: string, m: ChunkDrawing | null): void {
  meshes.delete(key)
  meshes.set(key, m)
  // As many as are kept, and of crafted pieces no more than two whole views.
  let corners = 0
  for (const k of meshes.values()) corners += cornersOf(k)
  const over = (): boolean => meshes.size > MESHES_KEPT || corners > 2 * CORNERS_VIEW
  if (!over()) return
  // The oldest first, never one on screen.
  const onScreen = new Set([...shown.values()].map((d) => d.meshKey))
  for (const k of meshes.keys()) {
    if (!over()) break
    if (!onScreen.has(k) && k !== key) { corners -= cornersOf(meshes.get(k)!); meshes.delete(k) }
  }
}

/** Run chunk jobs, the most wanted first: one at a time on the stream, two on the site. */
function pump(): void {
  const limit = isBroadcast() ? 1 : 2
  const now = performance.now()
  while (running < limit && client && reader) {
    let best: Job | null = null
    for (const j of jobs.values()) {
      if (now - j.touched > JOB_STALE_MS) { jobs.delete(j.key); continue }
      if (!best || j.pri < best.pri) best = j
    }
    if (!best) return
    jobs.delete(best.key)
    running++
    const id = run
    const key = best.key
    // One that failed is asked for again while still wanted, once its wait is over.
    void best.run().then(() => { missed.done(key) }, () => { if (id === run) missed.failed(key, performance.now()) }).finally(() => {
      if (id !== run) return
      running--
      meshVersion++
      pump()
    })
  }
}

/** What the TERRAIN shot on screen draws now: the avatar's chunk and its neighbours as of tape time. */
function drawFor(s: TvTerrainFrame, r: TvTerrainReader, ownDraws?: (key: string) => boolean): void {
  const shot = s.shot
  const a = shot ? s.avatars[shot.pubkey] : undefined
  if (!terrainOn(s) || !shot || !a || s.tapeTime === null) {
    if (shown.size || useTvTerrain.getState().drawn.length || tvTerrainVoxels.corner || tvTerrainEdits.ghosts.size || tvTerrainEdits.bursts.length) {
      shown = new Map()
      lastWant = ''
      clearVoxels()
      clearEdits()
      r.pin([])
      useTvTerrain.setState({ drawn: [] })
    }
    return
  }
  const centre = chunkOf(a.position.x, a.position.y, a.position.z, a.plane)
  const muted = useMutes.getState().muted
  const lit = tvLighting()
  // A far focus's: the chunks your own field draws are its (farTerrainTick), never drawn twice.
  const ring = neighbourhood(centre, DRAW_RING)
  const skipped = new Set(ownDraws ? ring.map(chunkKey).filter(ownDraws) : [])
  const want = `${shot.id}|${s.tapeTime}|${chunkKey(centre)}|${r.version}|${meshVersion}|${lit}|${editVersion}|${missed.next(performance.now()) ?? ''}|${[...skipped].join(',')}`
  if (want === lastWant && muted === lastMuted) return
  lastWant = want
  lastMuted = muted
  // Each chunk as of tape time once a drawing (its counted layers are worked out on every asOf): the voxels and the meshes share it.
  const t = s.tapeTime
  const asOfs = new Map<string, ChunkAsOf | null>()
  const asOfOnce = (b: ChunkBase): ChunkAsOf | null => {
    const k = chunkKey(b)
    let a = asOfs.get(k)
    if (a === undefined) { a = r.asOf(b, t); asOfs.set(k, a) }
    return a
  }
  voxelsFor(r, centre, t, asOfOnce)
  const next: DrawnChunk[] = []
  const unread: ChunkBase[] = []
  const ghosted = new Set<string>()
  // The drawn set and what its meshes and light read: never let go while it is drawn.
  const looks = looksFor(ring, centre, asOfOnce)
  const holdsCraft = (a: ChunkAsOf | null): boolean => !!a && craftAsks.has(a.signature)
  const reads = distinct([...ring, ...ring.flatMap((b) => readsOf(b, lit, holdsCraft(asOfOnce(b))))])
  r.pin(reads)
  for (const b of ring) {
    if (next.length >= MAX_DRAWN) break
    if (skipped.has(chunkKey(b))) continue
    const asOf = asOfOnce(b)
    if (!asOf) unread.push(b)
    if (!asOf || (!asOf.surveyed && !asOf.cells)) continue
    for (const n of readsOf(b, lit, holdsCraft(asOf))) if (!r.has(n)) unread.push(n)
    const key = asOf.key
    const mk = queueMesh(r, asOf, s.tapeTime, far1(b, centre), looks.get(asOf.signature))
    const lk = lit ? queueLight(r, asOf, s.tapeTime, far1(b, centre)) : null
    const m = meshes.get(mk)
    const light = lk === null ? null : lights.get(lk)
    const old = shown.get(key)
    ghostFor(r, asOf, t)
    ghosted.add(key)
    // Lit, a chunk waits for its light too, so it never shows lit and then darkens.
    if (m !== undefined && light !== undefined) {
      // A change of its own blocks as tape time went on (a layer reached): played as a burst, the old mesh held until it is due.
      const hold = holds.get(key)
      if (hold && hold.sig === asOf.signature) {
        if (performance.now() < hold.until && old) { next.push(old); continue }
        holds.delete(key)
      } else if (old && old.sig !== asOf.signature && old.t < t && t - old.t <= EDIT_WINDOW_S) {
        startBurst(r, old, asOf.signature, t)
        next.push(old)
        continue
      }
      if (m) next.push({ key, base: b, meshKey: mk, mesh: m, light, lightKey: lk, t, sig: asOf.signature })
      continue
    }
    // Being meshed or lit: the chunk as it was drawn until the new one is in.
    if (old) next.push(old)
  }
  // Ghosts only for the chunks drawn now: not one gone from the ring, nor one with nothing to draw as of tape time (muted, say).
  for (const k of [...tvTerrainEdits.ghosts.keys()]) if (!ghosted.has(k)) { tvTerrainEdits.ghosts.delete(k); tvTerrainEdits.version++ }
  for (const k of [...ghostWanted.keys()]) if (!ghosted.has(k)) ghostWanted.delete(k)
  // Not read (let go to make room, or never read ahead): read now; the drawing is worked out again when it lands.
  if (unread.length) void r.prepare(distinct(unread))
  const was = useTvTerrain.getState().drawn
  shown = new Map(next.map((d) => [d.key, d]))
  if (was.length !== next.length || was.some((d, i) => d.meshKey !== next[i].meshKey || d.lightKey !== next[i].lightKey)) useTvTerrain.setState({ drawn: next })
}

// ---- FAR: the blocks round a far focus: the avatar you spectate (lib/spectator.ts), or VIEW away from your field ----

/**
 * What a far focus's tick says: whose or what focus (the spectated pubkey,
 * or 'view'), where it is, and the chunks your own field already draws there
 * (skipped: yours holds what you have not published yet).
 */
export interface FarTerrainFrame {
  id: string
  position: Position
  plane: number
  /** Unix seconds: the blocks as of now. */
  now: number
  ownDraws?: (key: string) => boolean
}

/** The reader this module made for a far focus, or null: never TV's own (startTvTerrain). */
let farReader: TvTerrainReader | null = null
/** The live subscription for layers in the chunks drawn round the far focus, and the chunk it is centred on. */
let farLive: { close: () => void; want: string } | null = null
/** When the live subscription was closed by the relay (not by us): it is opened again only FAR_LIVE_RETRY_MS later. */
let farLiveLost = -Infinity
/** The relay closed it or was not reachable, and it has not answered since; and whether its connection was seen gone. */
let farRelayLost = false
let farSocketGone = false
/** The focus's time (s) at the last tick. */
let farNow = 0
/** While the relay is lost: the chunks a layer landed in meanwhile, as a new subscription brings them, until it has brought all. */
let farMissed = new Map<string, ChunkBase>()
/**
 * For tests: how the live layers are heard (null: a subscription on the
 * canonical relay alone, where the reads go: lib/relay.ts subscribeOne).
 * `onClose`: the relay closed it. `onOpen`: the relay answered it. `connected`:
 * whether that relay is connected now.
 */
type FarSubscribe = (filters: Filter[], onEvent: (ev: NostrEvent) => void, onClose: () => void, onOpen: () => void) => () => void
let farSubscribe: FarSubscribe | null = null
const canonicalConnected = (): boolean => relayConnected(CYBERSPACE_RELAY)
let farConnected = canonicalConnected
export function setFarSubscribeForTest(sub: FarSubscribe | null, connected?: () => boolean): void { farSubscribe = sub; farConnected = connected ?? canonicalConnected }
const canonicalSubscribe: FarSubscribe = (filters, onEvent, onClose, onOpen) => {
  const sub = subscribeOne(CYBERSPACE_RELAY, filters, { onevent: onEvent, oneose: onOpen, onclose: () => onClose() })
  return () => sub.close()
}

/** How far back the live subscription asks (s): a layer published just before it opened is heard too, never a day of them. */
export const FAR_LIVE_SINCE_S = 120
/** Layers heard live are read again together, at most once each this long (ms). */
export const FAR_REREAD_MS = 250
/** After the relay closed the live subscription, how long before it is asked for again (ms). */
export const FAR_LIVE_RETRY_MS = 10_000
/**
 * The drawing's time stands still while nothing changes (no read landed, no
 * mesh, no new chunk), so the drawing is not worked out again every second;
 * it moves on to now when something does, or after this long (s), for a
 * layer dated a little ahead of this device's clock.
 */
export const FAR_TIME_STEP_S = 30

/** Chunks a live layer landed in, read again together at the end of FAR_REREAD_MS. */
let farDue = new Map<string, ChunkBase>()
let farDueTimer: ReturnType<typeof setTimeout> | null = null
/** The far focus's own-field test, as of the last tick: a chunk your field draws is never read again for the far layer. */
let farOwnDraws: ((key: string) => boolean) | undefined
/** The drawing's time and what it was worked out from (FAR_TIME_STEP_S). */
let farTime = 0
let farStamp = ''

/** The re-reads waiting are not asked for now: they are when their chunk is drawn again. */
function farDueLater(r: TvTerrainReader | null): void {
  if (farDueTimer !== null) clearTimeout(farDueTimer)
  farDueTimer = null
  r?.owe([...farDue.values()])
  farDue = new Map()
}

/** Let go of the re-reads waiting and the live subscription. */
function farQuiet(): void {
  farLive?.close()
  farLive = null
  farDueLater(farReader)
  farTime = 0
  farStamp = ''
}

/**
 * A far focus began (scene/FarTerrain.tsx): a reader and a blocks
 * worker of this module's own, as TV has, with a far focus's limits
 * (farReaderLimits: smaller on a phone, a few batches out at once). Not
 * while TV is on (TV has this module to itself), not on the stream, and not
 * where TERRAIN is off on TV (tvTerrainOn).
 */
export function startFarTerrain(): void {
  if (farReader || reader || tvIsOn() || isBroadcast()) return
  startTvTerrain(farReaderLimits(touchFirst()))
  farReader = reader
}

/** The far focus ended: everything let go, unless TV took the module over meanwhile. */
export function stopFarTerrain(): void {
  farQuiet()
  farLiveLost = -Infinity
  farRelayLost = farSocketGone = false
  farMissed = new Map()
  const mine = farReader
  farReader = null
  if (mine && reader === mine) stopTvTerrain()
}

/** Whether a far focus's reader is running (tests). */
export function farTerrainOn(): boolean {
  return farReader !== null && reader === farReader
}

/** The far focus's reader (tests). */
export function farReaderForTest(): TvTerrainReader | null {
  return farReader
}

/**
 * From the far focus's tick (a few times a second, never per frame): the
 * chunk the focus is in (the spectated avatar's, or VIEW's) and its 26
 * neighbours as of now, read, meshed and handed to the scene as a TERRAIN
 * shot's are (drawFor), less the chunks your own field draws; and one live
 * subscription for layers (kind 33339) in those 27 chunks, on the canonical
 * relay alone and from FAR_LIVE_SINCE_S back, so a layer published there is
 * read again as it lands rather than when the focus moves on, and further
 * back for a chunk come back to, or after a loss (those heard
 * within FAR_REREAD_MS together, never a chunk your field draws). A new
 * centre chunk closes the old subscription first: one at a time.
 */
export function farTerrainTick(f: FarTerrainFrame | null): void {
  const r = farReader
  if (!r || reader !== r || tvIsOn()) return
  if (!f) {
    // No focus (or none settled yet): nothing drawn and nothing heard.
    farQuiet()
    drawFor({ shot: null, tapeTime: null, avatars: {}, terrain: null }, r)
    return
  }
  farOwnDraws = f.ownDraws
  farNow = f.now
  const centre = chunkOf(f.position.x, f.position.y, f.position.z, f.plane)
  const want = chunkKey(centre)
  // Its time moves on only when something it is drawn from changed (or now and then): otherwise drawFor has nothing to do.
  const stamp = `${f.id}|${want}|${r.version}|${meshVersion}|${editVersion}`
  if (stamp !== farStamp || f.now - farTime >= FAR_TIME_STEP_S) { farStamp = stamp; farTime = f.now }
  const id = `far:${f.id}`
  const shot = { id, pubkey: f.id, beats: [] } as unknown as Shot
  drawFor({ shot, tapeTime: farTime, avatars: { [f.id]: { position: f.position, plane: f.plane } }, terrain: { shot: id } as TvTerrainFrame['terrain'] }, r, f.ownDraws)
  // A chunk a layer landed in that the relay did not answer about: again after a while.
  r.readDue(f.ownDraws)
  pump()
  if (farLive?.want === want) return
  if (!farLive && farRelayLost) {
    // Heard again as soon as the connection is back, whoever opened it; else after a while.
    const up = farConnected()
    if (!up) farSocketGone = true
    if (!(up && farSocketGone) && performance.now() - farLiveLost < FAR_LIVE_RETRY_MS) return
    farSocketGone = false
  }
  farLive?.close()
  farLive = null
  // A new centre: the re-reads waiting for the old ring wait until it is drawn again.
  farDueLater(r)
  const ring = neighbourhood(centre, DRAW_RING)
  const byLookup = new Map(ring.map((b) => [r.regionKey(b).lookupId, b]))
  const sub = farSubscribe ?? canonicalSubscribe
  let mine: { close: () => void; want: string } | null = null
  farMissed = new Map()
  // From when what landed in every chunk here that was read before is known, and no further: one come back to, or a loss.
  // Those known until lately, or not read yet, are asked for apart, so that an old one does not take the others back as far.
  const recent = { ids: [] as string[], from: f.now }
  const old = { ids: [] as string[], from: f.now }
  for (const [lookupId, b] of byLookup) {
    const known = Math.min(f.now, Math.floor((r.knownTo(b) ?? Infinity) / 1000))
    const g = known < f.now - FAR_LIVE_SINCE_S ? old : recent
    g.ids.push(lookupId)
    g.from = Math.min(g.from, known)
  }
  /** Whether it has brought all the relay kept since then, and how many that was. */
  let told = false
  let seen = 0
  const filters = [recent, old].filter((g) => g.ids.length > 0).map((g) => ({ kinds: [LAYER_KIND], '#d': g.ids, since: g.from - FAR_LIVE_SINCE_S }))
  const close = sub(filters, (ev) => {
    const lookupId = ev.tags.find((t) => t[0] === 'd')?.[1]
    const base = lookupId ? byLookup.get(lookupId) : undefined
    if (farReader !== r || farLive !== mine) return
    if (told) r.heard(ring, farNow * 1000)
    else seen++
    if (!base || r.counts(base, ev.id)) return
    // Your own field draws it: read should it no longer.
    if (farOwnDraws?.(chunkKey(base))) { r.owe([base]); return }
    // What the relay kept through a loss: read once it has all been told, with whatever else waits (relayBack).
    if (farRelayLost) { farMissed.set(chunkKey(base), base); return }
    farDue.set(chunkKey(base), base)
    if (farDueTimer === null) farDueTimer = setTimeout(() => {
      farDueTimer = null
      const own = (b: ChunkBase): boolean => farOwnDraws?.(chunkKey(b)) === true
      const due = [...farDue.values()].filter((b) => !own(b))
      // Drawn by your own field since: read should it no longer.
      r.owe([...farDue.values()].filter(own))
      farDue = new Map()
      if (due.length && farReader === r) void r.readAgain(due)
    }, FAR_REREAD_MS)
  }, () => {
    // The relay closed it: asked for again a while later, not at once (a relay that refuses is not asked twice a second).
    if (farLive !== mine) return
    farLive = null
    farLiveLost = performance.now()
    farRelayLost = true
  }, () => {
    if (farLive !== mine) return
    told = true
    r.heard(ring, farNow * 1000)
    // As many as one answer holds: there may be more than it told, so all of them.
    // Your own field's too: read should it no longer draw them.
    if (seen >= TV_RELAY_CAP) for (const b of ring) farMissed.set(chunkKey(b), b)
    if (!farRelayLost) { r.owe([...farMissed.values()]); farMissed = new Map(); return }
    farRelayLost = false
    const missed = [...farMissed.values()]
    farMissed = new Map()
    r.relayBack(missed)
  })
  mine = { close, want }
  farLive = mine
}
