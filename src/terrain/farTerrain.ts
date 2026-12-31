/**
 * farTerrain.ts - how far away terrain is drawn as its simplified copy
 * (lib/terrain/farLod.ts), and which chunks (owner, 2026-12-21: flying a
 * ship at 32 to 64 gibsons a second, "we don't lose ourselves after only 3
 * chunks of travel"). The rules, with no scene, so a test can hold them; the
 * drawing is scene/FarCopies.tsx.
 *
 * | Distance from you | What is drawn |
 * |---|---|
 * | inside the field's ring (terrain/fieldRing.ts: 2 chunks with a finger, 3 with a mouse) | the real blocks, as ever |
 * | across the band where they dissolve | each 4-block group's copy, as that group of real blocks leaves |
 * | the same, walking or flying in first person (terrain/ahead.ts) | the real blocks out to a radius set by the reach, every way you look, then the finer copies |
 * | out to the reach (farReach, in chunks) | the copies, darkening toward the end |
 * | past it | the near-black boxes there always were (terrain/farCubes.ts) |
 *
 * THE ONE SETTING. The reach, in chunks: FAR_CHOICES in Settings, kept on the
 * device, and `?far=N` on the address for any N up to FAR_REACH_MAX (kept
 * too). 0 is off: everything as it was before this file. The default is by
 * device (reachFor): what a pilot needs to keep their bearings is
 * FAR_REACH_PILOT; a phone starts at half of it until its frame rate with
 * more has been seen on a real one.
 *
 * IT FALLS BACK BY ITSELF (owner, 2026-12-22). A touch screen whose frames
 * are still slow at its lowest resolution (scene/renderBudget.ts DprGovernor
 * `spent`: 4 windows of 1.5 s under about 36 frames a second, read on
 * full-rate frames only, long tasks left out) halves the reach, and under
 * FAR_FALL_FLOOR turns it off: 8, 4, off, about 6 s apart (farFallBack). The
 * nebulas' further levels go with it. For this visit only, never kept, and it
 * never climbs back in a visit: the next visit tries the default again. A
 * reach the player chose themselves (Settings, `?far=N`) is theirs and is
 * never lowered.
 *
 * WHICH CHUNKS. Only chunks known to hold blocks, as the boxes: surveyed by
 * you, or holding others' layers this page has. A copy exists once the field
 * has held the chunk (made from its real blocks, kept after it lets go:
 * LodMemory), or, for your own surveyed chunks further out, once the
 * background has made it (store/farBuild.ts). The nearest first, with the way
 * you travel counted nearer (aheadRank), FAR_QUADS_* rectangles at most.
 */

import { ringEdge } from './fieldRing'

/** What a pilot needs: 16 chunks, 512 blocks: 8 s ahead on the Skiff's afterburner (64 gibsons a second), 16 s on its top throttle step. */
export const FAR_REACH_PILOT = 16
/** A touch screen's default: half of it, 256 blocks. */
export const FAR_REACH_TOUCH = 8
/** The reaches Settings offers, in chunks; 0 is off. */
export const FAR_CHOICES: readonly number[] = [0, 8, 16, 24]
/** The most `?far=` may ask for. */
export const FAR_REACH_MAX = 32
/**
 * The most rectangles drawn at once, 2 triangles each. Generated ground comes to about 257 rectangles a chunk
 * (lib/terrain/__tests__/farLod.test.ts measures it), against about 14,000 for the chunk in full: a touch screen's
 * cap is about 155 chunks' copies, the triangles of three chunks in full; a mouse's about 470.
 */
export const FAR_QUADS_TOUCH = 40_000
export const FAR_QUADS_MOUSE = 120_000
/**
 * The most chunks drawn as their finer copy at once (lib/terrain/fineLod.ts; which: terrain/ahead.ts), beside the cap
 * above: about 2,050 rectangles each, against 13,300 for the chunk in full. 14: the triangles of two chunks in full.
 */
export const FINE_MAX_TOUCH = 10
export const FINE_MAX_MOUSE = 20
/** How many finer copies the page remembers, about 20 KB each. */
export const FINES_KEPT = 160
/** How many chunks' copies the page remembers: 512 bytes each and its rectangles. */
export const LODS_KEPT = 4096
/** Over what share of the reach the copies darken to the dark they end at, from where the real blocks end. */
export const FAR_DARK_END = 0.12
/** How much the real blocks dim across their band while copies stand past it: less than without (terrain/terrainMaterial.ts EDGE_DIM), since no black box waits there. */
export const FAR_EDGE_DIM = 0.2
/**
 * HOW A COPY COMES AND GOES (owner, 2026-12-22: "chunks dont fade in while in a ship, they kinda come in as thru a
 * sphere"). Over the last FAR_FADE_SHARE of the reach a copy goes from solid to clear, blended over whatever is behind it,
 * and is exactly nothing at the reach, so no edge is ever cut. A copy new inside the reach (its chunk built late) comes in
 * over FAR_COME_MS, and one let go leaves over it. At 64 blocks a second (the Skiff's afterburner) the share is 1.3 s
 * on a phone (8 chunks: 85 blocks) and 2.7 s with a mouse (16: 171).
 */
export const FAR_FADE_SHARE = 1 / 3
export const FAR_COME_MS = 1000

/** Where the fade starts, in blocks from you, for a reach: never nearer than where the real blocks end (`edge`). */
export function farFadeStart(reachBlocks: number, edge: number): number {
  return Math.min(reachBlocks, Math.max(edge, reachBlocks * (1 - FAR_FADE_SHARE)))
}

const ease = (x: number): number => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t) }

/** How solid a copy `d` blocks from you is by its distance alone, 1 to 0: what the shader works out for each pixel (scene/FarCopies.tsx). */
export function farSolid(d: number, start: number, reachBlocks: number): number {
  return 1 - ease((d - start) / Math.max(1e-3, reachBlocks - start))
}

/**
 * A copy's own time, one number (seconds): t when it came at t, -t when it was let go at t, 0 when it has always been
 * there. `farCome` reads how solid that makes it now, 0 to 1; the shader does the same.
 */
export function farCome(time: number, now: number): number {
  const s = FAR_COME_MS / 1000
  return time === 0 ? 1 : time > 0 ? ease((now - time) / s) : 1 - ease((now + time) / s)
}

/** Whether a copy let go has begun to leave: one whose place another copy of the chunk takes waits until that has come. */
export const farLeaving = (time: number, now: number): boolean => time < 0 && now + time >= 0

/** The time that turns a copy round where it stands: coming, it leaves from as solid as it is, and the other way. One all there may be told to `wait` (seconds) before it begins to leave. */
export function farTurn(time: number, now: number, leaving: boolean, wait = 0): number {
  const s = FAR_COME_MS / 1000
  const along = time === 0 ? 1 : time > 0 ? Math.min(1, (now - time) / s) : 1 - Math.max(0, Math.min(1, (now + time) / s))
  return leaving ? -(now - (1 - along) * s + (along >= 1 ? wait : 0)) : now - along * s
}

/**
 * The band the copies fade over now, in render units, and where nothing is drawn beyond: the nebulas lay the clouds past
 * its start all behind the copies, so a copy coming in fades over the whole cloud (scene/nebulaDraw.ts).
 */
export const farBand: { start: number; end: number } = { start: Infinity, end: Infinity }

/** How many chunks nearer a chunk straight ahead counts than one straight behind, when picking what to make and draw first. */
export const AHEAD_BIAS = 3

const KEY = 'onosendai:far-terrain'

/** The default reach for a device, in chunks. */
export function reachFor(touch: boolean): number {
  return touch ? FAR_REACH_TOUCH : FAR_REACH_PILOT
}

const clamp = (n: number): number => Math.max(0, Math.min(FAR_REACH_MAX, Math.floor(n)))

/** What a `far` query value asks: a whole number of chunks, or null for nothing usable. */
export function farAsked(value: string | null): number | null {
  if (value === null || !/^\d{1,3}$/.test(value)) return null
  return clamp(Number(value))
}

/** Under this many chunks a fall-back turns Far terrain off: less is hardly past the field's own ring. */
export const FAR_FALL_FLOOR = 4

let reach = 0
/** Whether the reach is the player's own choice (Settings, the address, kept on the device) and not the device's default. */
let chosen = false
/** How many times this visit fell back. */
let fell = 0
let quadsMax = FAR_QUADS_MOUSE
const listeners = new Set<() => void>()

/** The reach now, in chunks; 0 is off. */
export function farReach(): number {
  return reach
}

/** The reach in blocks from you. */
export function farReachBlocks(): number {
  return reach * 32
}

/** The most rectangles drawn. */
export function farQuadsMax(): number {
  return quadsMax
}

/** Whether copies are drawn at all: the reach must clear the field's own ring. */
export function farOn(): boolean {
  return reach * 32 > ringEdge()[1]
}

/** Set the reach (Settings, tests). `keep` writes it to the device. */
export function setFarReach(chunks: number, keep = false): void {
  const next = clamp(chunks)
  if (keep) chosen = true
  if (keep) { try { localStorage.setItem(KEY, String(next)) } catch { /* not kept: this visit only */ } }
  if (next === reach) return
  reach = next
  for (const f of listeners) { try { f() } catch { /* one listener failing never stops the rest */ } }
}

/** Hear the reach change (Settings' row). Returns the way to stop. */
export function onFarReach(f: () => void): () => void {
  listeners.add(f)
  return () => { listeners.delete(f) }
}

/** At start (boot.tsx): the address's `?far=N` (kept), else what the device kept, else the device's default. */
export function startFarTerrain(touch: boolean, search: string = typeof location !== 'undefined' ? location.search : ''): void {
  touchDevice = touch
  quadsMax = touch ? FAR_QUADS_TOUCH : FAR_QUADS_MOUSE
  let asked: number | null = null
  try { asked = farAsked(new URLSearchParams(search).get('far')) } catch { asked = null }
  if (asked !== null) { setFarReach(asked, true); return }
  let kept: number | null = null
  try { kept = farAsked(localStorage.getItem(KEY)) } catch { kept = null }
  chosen = kept !== null
  fell = 0
  setFarReach(kept ?? reachFor(touch))
}

/**
 * The frames are slow with nothing else left to give (scene/frameDriver.tsx): half the reach, and off under
 * FAR_FALL_FLOOR. Only the device's default, never the player's own choice; this visit only. Returns whether anything
 * was dropped.
 */
export function farFallBack(): boolean {
  if (chosen || reach <= 0) return false
  const half = Math.floor(reach / 2)
  fell++
  setFarReach(half < FAR_FALL_FLOOR ? 0 : half)
  return true
}

/** How many times this visit fell back (the diagnostics and the probes). */
export function farFell(): number {
  return fell
}

let touchDevice = false
/** Whether this device was started as a touch screen (startFarTerrain): terrain/ahead.ts's radius and budget follow it. */
export function farTouch(): boolean {
  return touchDevice
}

/** For tests: the cap on rectangles. */
export function setFarQuadsMax(n: number): void {
  quadsMax = n
}

/**
 * How near a chunk counts, in chunks, for picking: its straight distance from you (`d`, chunks, from your chunk's
 * middle to its own), less up to AHEAD_BIAS for one dead ahead of the way you travel (`heading`, a unit vector, or
 * null at rest) and plus as much for one dead behind.
 */
export function aheadRank(d: readonly [number, number, number], heading: readonly [number, number, number] | null): number {
  const len = Math.hypot(d[0], d[1], d[2])
  if (!heading || len === 0) return len
  return len - AHEAD_BIAS * ((d[0] * heading[0] + d[1] * heading[1] + d[2] * heading[2]) / len)
}

/** Whether a chunk `d` chunks from yours (each axis) may hold a copy that is drawn: inside the reach, by its nearest corner. */
export function inFarReach(d: readonly [number, number, number], chunks: number = reach): boolean {
  const near = (v: number): number => Math.max(0, Math.abs(v) - 1)
  return Math.hypot(near(d[0]), near(d[1]), near(d[2])) <= chunks
}

/** A chunk's copy as the page keeps it: null for a chunk known to hold nothing drawn. */
export interface KeptLod {
  /** The copy (lib/terrain/farLod.ts lodOf), or null when it holds nothing. */
  lod: Uint8Array | null
  /** Its rectangles merged, for a chunk drawn whole, made when first drawn. */
  merged?: Uint8Array
  /** One rectangle a cell's face, for a chunk the field holds, made when first drawn. */
  cells?: Uint8Array
  /** Its finer copy (lib/terrain/fineLod.ts), once made: always of the very blocks `lod` is of (LodMemory.noteFine). */
  fine?: Uint8Array
  /** The background cannot make the finer one: these are not the blocks the device has (another player's are in them). */
  noFine?: boolean
  /** What it was made from: the held chunk's version, or -1 for one made in the background. */
  version: number
  /** The blocks it was made from, told apart (blocksSum). */
  sum?: number
}

/** The copies the page holds, by chunk key, the least recently noted let go first past LODS_KEPT. */
export class LodMemory {
  private readonly kept = new Map<string, KeptLod>()
  /** Bumped whenever a copy comes, goes or changes: what is drawn is picked again. */
  changes = 0

  get(key: string): KeptLod | undefined {
    return this.kept.get(key)
  }

  /** Whether a copy from this version of the held chunk is kept. */
  fresh(key: string, version: number): boolean {
    return this.kept.get(key)?.version === version
  }

  /** The chunk is held at this version, and its blocks are the very ones its copy was made from: the copy stands as it is, and what is drawn of it. */
  stands(key: string, version: number, sum: number): boolean {
    const k = this.kept.get(key)
    if (!k || k.sum !== sum) return false
    k.version = version
    this.kept.delete(key); this.kept.set(key, k)
    return true
  }

  note(key: string, lod: Uint8Array | null, version: number, sum?: number): void {
    const had = this.kept.get(key)
    this.kept.delete(key)
    // Other blocks: the finer one it had is not theirs, and goes with the copy it belonged to. An old one is never shown.
    this.kept.set(key, { lod, version, sum, fine: sum !== undefined && had?.sum === sum ? had.fine : undefined })
    this.changes++
    while (this.kept.size > LODS_KEPT) this.kept.delete(this.kept.keys().next().value as string)
  }

  /**
   * A chunk's finer copy, made for the copy `of` from the very blocks that one was made from; the oldest go first past
   * FINES_KEPT. The one rule for them all: it is taken only while `of` is still the chunk's copy. Mined, placed in or
   * changed by another player since, or another identity's field by now, the chunk has another copy, and this is dropped
   * however late it comes; so what `fine` holds is never older than what is known of the chunk.
   */
  noteFine(key: string, of: KeptLod, fine: Uint8Array): void {
    if (this.kept.get(key) !== of) return
    of.fine = fine
    this.fines.delete(key); this.fines.add(key)
    this.changes++
    while (this.fines.size > FINES_KEPT) {
      const old = this.fines.values().next().value as string
      this.fines.delete(old)
      const o = this.kept.get(old)
      if (o) o.fine = undefined
    }
  }
  private readonly fines = new Set<string>()

  clear(): void {
    this.fines.clear()
    if (this.kept.size) this.changes++
    this.kept.clear()
  }

  get size(): number {
    return this.kept.size
  }
}

/** The page's copies: one memory, the field's (scene/FarCopies.tsx clears it for another field). */
export const farLods = new LodMemory()

/**
 * The held chunks whose real blocks are on screen now, all of them in (scene/TerrainLayer.tsx tells this): only their
 * copies are drawn cell by cell, each as its group of real blocks leaves. A held chunk not here yet (meshing, waiting
 * for its light, still coming in) keeps its whole copy meanwhile, so nothing is missing while it arrives.
 */
const fullShown = new WeakSet<object>()
let fullChanges = 0

/** A held chunk's real blocks are all on screen (true), or not (false). */
export function noteFullShown(slot: object, on: boolean): void {
  if (fullShown.has(slot) === on) return
  if (on) fullShown.add(slot); else fullShown.delete(slot)
  fullChanges++
}

export function isFullShown(slot: object): boolean {
  return fullShown.has(slot)
}

/** Bumped whenever a chunk's real blocks come onto the screen or leave it. */
export function fullShownChanges(): number {
  return fullChanges
}

/** The chunks whose copies are drawn now, by key: the near-black boxes skip them (scene/ChunkFarCubes.tsx). */
export const farDrawn: { keys: ReadonlySet<string>; version: number } = { keys: new Set(), version: 0 }

/** What is drawn of the far terrain now, for the diagnostics and the probes. */
export const farStats = { /** Chunks drawn as their finer copy, and its rectangles. */ fine: 0, fineQuads: 0, chunks: 0, quads: 0, triangles: 0, missing: 0, kept: 0, buildMs: 0, bytes: 0, /** Rectangles written by the last pick, picks so far, and how many of them wrote everything afresh. */ written: 0, picks: 0, whole: 0, /** Rectangles drawn solid and drawn fading, and how many times the chunks were told apart anew. */ solid: 0, fading: 0, splits: 0 }

/** How far the nebulas reach with their usual four far levels, in render cells (hooks/useNebulaFar.ts: 9 times 2^4). */
export const NEBULA_USUAL_REACH = 144
/** The most levels added past the usual four: each doubles the reach and adds one ball of cells to work out. */
export const NEBULA_EXTRA_MAX = 3

/**
 * How many far levels the nebulas get past their usual four, so the clouds, which exist everywhere whether or not
 * anyone has surveyed there, are landmarks as far off as the terrain is drawn: enough to pass the reach, none while
 * Far terrain is off. 8 chunks: one more (288 cells). 16: two (576). 24 and up: three (1152).
 */
export function nebulaExtraLevels(chunks: number = reach): number {
  if (chunks <= 0) return 0
  return Math.max(0, Math.min(NEBULA_EXTRA_MAX, Math.ceil(Math.log2((chunks * 32) / NEBULA_USUAL_REACH))))
}
