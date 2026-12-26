/**
 * useLooseFx.ts - what taking a placed block shows (owner, 2026-12-26), held for the scene (scene/LooseFx.tsx):
 *
 * - stuck: touched without the Hammer or the Compiler in hand, the placed block wiggles where it is, like something
 *   stuck fast, for WIGGLE_MS;
 * - loose: struck loose by a quick hit, a copy of it pops out of its cell and flies into you over LOOSE_MS (it is in
 *   the bag already, as a take puts it there).
 *
 * In memory only; nothing here is kept, sent or counted. A few at most at once.
 */

import { create } from 'zustand'

export const WIGGLE_MS = 460
export const LOOSE_MS = 420
/**
 * The clock the scene's shows read: performance.now(), or in a dev build the moment the browser harness holds it at
 * (window.__hammerAt, as the held tool reads it: terrain/HeldCompiler.tsx), to shoot one moment.
 */
export function fxNow(): number {
  const w = import.meta.env.DEV && typeof window !== 'undefined' ? (window as unknown as { __hammerAt?: number | null }) : null
  return w && typeof w.__hammerAt === 'number' ? w.__hammerAt : performance.now()
}

/** The most shows at once: a thumb drumming on blocks never builds a pile. */
const MOST = 6

export interface LooseShow {
  key: number
  kind: 'stuck' | 'loose'
  /** The cell, cs offsets in the field it was in. */
  cell: readonly [number, number, number]
  /** The block as it was drawn. */
  id: number
  /** When it began (performance.now()). */
  t: number
  /** The field it belongs to: drawn only while that field is on screen. */
  field: object
}

export const useLooseFx = create<{ shows: LooseShow[] }>(() => ({ shows: [] }))

let next = 1

function add(kind: LooseShow['kind'], field: object, cell: readonly [number, number, number], id: number, t: number): void {
  // A new wiggle of the same block starts it again, rather than two copies shaking over each other.
  const kept = useLooseFx.getState().shows.filter((s) => t - s.t < (s.kind === 'stuck' ? WIGGLE_MS : LOOSE_MS) && !(s.kind === kind && s.field === field && s.cell[0] === cell[0] && s.cell[1] === cell[1] && s.cell[2] === cell[2]))
  const show: LooseShow = { key: next++, kind, cell: [cell[0], cell[1], cell[2]], id, t, field }
  useLooseFx.setState({ shows: [...kept, show].slice(-MOST) })
}

/** A placed block touched without a striking tool: it wiggles. */
export function noteStuck(field: object, cell: readonly [number, number, number], id: number, t: number = performance.now()): void {
  add('stuck', field, cell, id, t)
}

/** A placed block struck loose: its copy holds the cell until `t` (the blow), then pops out and flies into you. */
export function noteLoose(field: object, cell: readonly [number, number, number], id: number, t: number = performance.now()): void {
  add('loose', field, cell, id, t)
}

/** The shows past their time let go (the scene calls it when one ends). */
export function pruneLooseFx(now: number = performance.now()): void {
  const st = useLooseFx.getState().shows
  const kept = st.filter((s) => now - s.t < (s.kind === 'stuck' ? WIGGLE_MS : LOOSE_MS))
  if (kept.length !== st.length) useLooseFx.setState({ shows: kept })
}

/** For tests. */
export function resetLooseFx(): void {
  useLooseFx.setState({ shows: [] })
}
