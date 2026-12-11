/**
 * useBlueprintTool.ts - the BLUEPRINT tool in BUILD (design page 4.8): four
 * steps, each on one sheet. ARRANGEMENT (capture a stand-alone build from
 * TERRAIN with RECORD, which leaves the blocks in place, or compose one in a
 * 16 by 16 by 16 cage, placing kinds without spending them), PRIZE (a shard
 * from the workshop or ITEMS), SETTINGS (the three settings) and SEAL.
 * Creating and placing are separate (owner, 2026-11-27): a sealed blueprint
 * waits in ITEMS › BLUEPRINTS until it is placed.
 *
 * The recipe reveal (owner, 2026-11-27): an eye per block type (the main
 * control), a tap on a single block to flip it, and an optional "reveal about
 * N% at random" on top of the type settings. Everything starts revealed.
 */

import { create } from 'zustand'
import type { ShardModel } from 'sno-core/shards'
import { arrangementFrom } from '../lib/blueprint/arrangement'
import { MAX_SIDE, type Arrangement, type LockKind, type PrizeReveal, type PrizeView } from '../lib/blueprint/format'
import { blockName } from '../lib/terrain/blocks'
import type { Position } from '../lib/space'

export type ToolStep = 0 | 1 | 2 | 3

export interface ToolPrize {
  name: string
  shard: ShardModel
  /** Where it came from, for the picker's mark. */
  from: 'workshop' | 'items'
}

export interface BlueprintToolState {
  open: boolean
  /**
   * BUILD > BLUEPRINT opens on the blueprints you have, each with DEPLOY, and CREATE NEW over them (owner,
   * 2026-11-27: "this gives both paths then"); 'make' is the four steps.
   */
  view: 'list' | 'make'
  /** The blueprint just sealed: first in the list, marked NEW. */
  freshRowKey: string | null
  step: ToolStep
  arrangement: Arrangement | null
  /** Where the arrangement stood (its box's low corner) or will be built: the place a location lock locks to. */
  place: { lo: Position; plane: number } | null
  /** Waiting in TERRAIN for RECORD. */
  capturing: boolean
  /** The compose cage: block id per cell of 16 by 16 by 16 (x + 16 z + 256 y), the layer shown and the brush (0 erases). */
  cage: Uint16Array
  layer: number
  brush: number
  composing: boolean
  prize: ToolPrize | null
  /** The prize step's folder chip (hud/FolderChips.tsx; null: ALL), kept while the tool is open so a step back finds it. */
  prizeFolder: string | null
  /** Block types hidden with their eye. */
  typeHidden: ReadonlySet<number>
  /** Single blocks flipped by a tap (scan index). */
  flipped: ReadonlySet<number>
  /** Reveal about this many percent at random, of the blocks whose type is shown (100: no shortcut). */
  randomPct: number
  seed: number
  reveal: PrizeReveal
  views: ReadonlySet<PrizeView>
  /** Show the prize's own name to finders (off by default: the name is part of what the maker chooses to reveal). */
  showName: boolean
  text: string
  lock: LockKind
  height: number
  title: string
  sealing: boolean
  error: string | null
  openTool: () => void
  /** CREATE NEW: the four steps from the start. */
  createNew: () => void
  /** Sealed: back to the list, the new blueprint first. */
  sealed: (rowKey: string) => void
  close: () => void
  setStep: (s: ToolStep) => void
  /** RECORD in TERRAIN found a stand-alone build. */
  captured: (a: Arrangement, place: { lo: Position; plane: number }) => void
  set: (p: Partial<BlueprintToolState>) => void
  paint: (x: number, z: number) => void
  /** CLEAR ALL: every block off the grid at once, as erasing each by hand would leave it. Returns the grid as it was, for UNDO. */
  clearCage: () => Uint16Array
  /** Use the cage as the arrangement. */
  takeCage: (place: { lo: Position; plane: number }) => string | null
  toggleType: (id: number) => void
  flip: (index: number) => void
  reset: () => void
}

const CAGE = MAX_SIDE
const fresh = (): Pick<BlueprintToolState, 'typeHidden' | 'flipped' | 'randomPct' | 'seed'> => ({ typeHidden: new Set(), flipped: new Set(), randomPct: 100, seed: Math.floor(Math.random() * 1e9) })

/**
 * The prize and lock settings a new blueprint starts from: a new capture, a
 * new cage and MAKE ANOTHER all start here, so the last blueprint's choices
 * (its prize's name shown, above all) never carry into the next unasked
 * (review of #943, 2026-11-27).
 */
export const startSettings = (): Pick<BlueprintToolState, 'reveal' | 'views' | 'showName' | 'text' | 'lock' | 'height'> => ({ reveal: 'hidden', views: new Set<PrizeView>(['iso']), showName: false, text: '', lock: 'standard', height: 8 })

export const useBlueprintTool = create<BlueprintToolState>((set, get) => ({
  open: false,
  view: 'list',
  freshRowKey: null,
  step: 0,
  arrangement: null,
  place: null,
  capturing: false,
  cage: new Uint16Array(CAGE * CAGE * CAGE),
  layer: 0,
  brush: 1,
  composing: false,
  prize: null,
  prizeFolder: null,
  ...fresh(),
  ...startSettings(),
  title: '',
  sealing: false,
  error: null,
  openTool: () => set({ open: true, capturing: false, error: null, view: 'list' }),
  createNew: () => set({ view: 'make', step: 0, arrangement: null, place: null, prize: null, title: '', composing: false, error: null, ...fresh(), ...startSettings() }),
  sealed: (rowKey) => set({ view: 'list', freshRowKey: rowKey, step: 0, arrangement: null, place: null, prize: null, title: '', composing: false, error: null, ...fresh(), ...startSettings() }),
  close: () => set({ open: false, capturing: false, composing: false, error: null, prizeFolder: null }),
  setStep: (step) => set({ step, error: null }),
  captured: (a, place) => set({ arrangement: a, place, capturing: false, composing: false, open: true, view: 'make', step: 1, ...fresh(), ...startSettings(), error: null }),
  set: (p) => set(p),
  paint: (x, z) => {
    const { cage, layer, brush } = get()
    const next = cage.slice()
    const i = x + CAGE * z + CAGE * CAGE * layer
    next[i] = next[i] === brush ? 0 : brush
    set({ cage: next })
  },
  clearCage: () => {
    const was = get().cage
    set({ cage: new Uint16Array(was.length) })
    return was
  },
  takeCage: (place) => {
    const blocks: Array<{ at: [number, number, number]; id: number }> = []
    get().cage.forEach((id, i) => { if (id) blocks.push({ at: [i % CAGE, Math.floor(i / (CAGE * CAGE)), Math.floor(i / CAGE) % CAGE], id }) })
    const a = arrangementFrom(blocks)
    if (!a) return 'Place at least one block on the grid.'
    set({ arrangement: a, place, composing: false, step: 1, ...fresh(), ...startSettings(), error: null })
    return null
  },
  toggleType: (id) => {
    const t = new Set(get().typeHidden)
    if (t.has(id)) t.delete(id)
    else t.add(id)
    // A type's eye sets every block of it: single flips of that type start over.
    const a = get().arrangement
    const flipped = new Set([...get().flipped].filter((i) => a?.cells[i] !== id))
    set({ typeHidden: t, flipped })
  },
  flip: (index) => {
    const f = new Set(get().flipped)
    if (f.has(index)) f.delete(index)
    else f.add(index)
    set({ flipped: f })
  },
  reset: () => set({ ...fresh(), ...startSettings() }),
}))

/** A steady number in 0 to 1 for a cell and a seed: the random shortcut never reshuffles as the maker toggles. */
function hash01(i: number, seed: number): number {
  let h = (i * 2654435761) ^ seed
  h = Math.imul(h ^ (h >>> 16), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Whether a finder sees this block: its type's eye, then the random shortcut, then a single flip. */
export function shownCell(s: Pick<BlueprintToolState, 'arrangement' | 'typeHidden' | 'flipped' | 'randomPct' | 'seed'>, i: number): boolean {
  const id = s.arrangement?.cells[i] ?? 0
  if (!id) return false
  const base = !s.typeHidden.has(id) && (s.randomPct >= 100 || hash01(i, s.seed) < s.randomPct / 100)
  return s.flipped.has(i) ? !base : base
}

/** The parts list: each block type with its count and how many show. */
export function partsList(s: Pick<BlueprintToolState, 'arrangement' | 'typeHidden' | 'flipped' | 'randomPct' | 'seed'>): Array<{ id: number; count: number; shown: number }> {
  const by = new Map<number, { id: number; count: number; shown: number }>()
  s.arrangement?.cells.forEach((id, i) => {
    if (!id) return
    const row = by.get(id) ?? { id, count: 0, shown: 0 }
    row.count++
    if (shownCell(s, i)) row.shown++
    by.set(id, row)
  })
  return [...by.values()].sort((a, b) => b.count - a.count || a.id - b.id)
}

/** The one-sentence summary (design page 4.5): "Finders see the shape, the Glowcore, and 12 of 40 Gridstone." */
export function revealSummary(parts: ReadonlyArray<{ id: number; count: number; shown: number }>): string {
  const total = parts.reduce((n, p) => n + p.count, 0)
  const shown = parts.reduce((n, p) => n + p.shown, 0)
  if (total > 0 && shown === total) return 'Finders see every block.'
  if (shown === 0) return 'Finders see only the shape.'
  const bits = parts.filter((p) => p.shown > 0).map((p) => {
    const name = blockName(p.id)
    if (p.shown === p.count) return p.count === 1 ? `the ${name}` : `all ${p.count} ${name}`
    return `${p.shown} of ${p.count} ${name}`
  })
  if (bits.length === 1) return `Finders see the shape and ${bits[0]}.`
  return `Finders see the shape, ${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}.`
}
