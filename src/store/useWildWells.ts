/**
 * useWildWells.ts - the wild gravity wells round you (lib/wildWells; WILD-WELLS-PLAN.md), behind `?wildwells=1`.
 *
 * | What | How |
 * |---|---|
 * | which | every wild well in the 27 regions of each size round where you are (lib/wildWells wellsNear): from the coordinates and the clock alone, never a relay |
 * | when | again only when you cross into another region of some size (a small region is crossed about once a minute on the afterburner), off the frame |
 * | the pull | each member into the walk's field as a well that moves (lib/gravityWell/wellField.ts setWild), ramped in and out as placed wells are |
 * | a new block | each new Bitcoin block (store/useHyperspace.ts tipHeight going up) brightens every wild well's ring for a few seconds: the look only, the pull never changes (owner, 2026-12-25) |
 *
 * Off (wildWellsOn false), nothing here starts: no lookup, nothing in the field, nothing drawn.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import { regionKey, wellsNear, wildKey, type WildWell } from '../lib/wildWells/wildWells'
import { wildWellsOn } from '../lib/wildWells/switch'
import type { AppliedWell } from '../lib/gravityWell/wellField'
import type { Position } from '../lib/space'
import { useCyberspace } from './useCyberspace'
import { useHyperspace } from './useHyperspace'
import { wellField } from './wellHold'
import { wildClock } from './wildClock'

export interface WildWellsState {
  /** The wild wells round you, nearest region first in no order that matters. */
  wells: WildWell[]
  /** Where they were looked up round, and in which plane. */
  at: Position | null
  plane: Plane
  /** When the last new block landed, performance.now() ms (-Infinity: none since the page opened). */
  blockAt: number
}

export const useWildWells = create<WildWellsState>(() => ({ wells: [], at: null, plane: 0, blockAt: -Infinity }))

let started = false
let lastKey = ''
let timer: ReturnType<typeof setTimeout> | null = null
const unsubs: Array<() => void> = []

/**
 * The wells as the walk's field applies them: one entry a member. At once, never eased in: a wild well has always been
 * where it is, and one newly in the field is a region or more away (only a jump or a page load lands you in a reach).
 */
export function appliedOf(wells: readonly WildWell[]): AppliedWell[] {
  const out: AppliedWell[] = []
  for (const w of wells) {
    for (let m = 0; m < (w.pair ? 2 : 1); m++) {
      out.push({ key: wildKey(w, m), at: { x: w.bx, y: w.by, z: w.bz }, plane: w.plane, cores: w.core, strength: w.strength, instant: true, move: { orbit: w, member: m as 0 | 1 } })
    }
  }
  return out
}

/** Look round `at` in `plane` now: the store and the field. */
export function lookAround(at: Position, plane: Plane): void {
  const wells = wellsNear(at.x, at.y, at.z, plane)
  useWildWells.setState({ wells, at: { ...at }, plane })
  wellField.setWild(appliedOf(wells), performance.now())
  wellField.tick(wildClock.now())
}

/** Where you are, for the lookup: the walk's cursor, in the plane you are in. */
function here(): { at: Position; plane: Plane } {
  const cs = useCyberspace.getState()
  return { at: cs.cursor ?? cs.position, plane: cs.plane }
}

function check(): void {
  const { at, plane } = here()
  const key = regionKey(at.x, at.y, at.z, plane)
  if (key === lastKey) return
  lastKey = key
  // Off the frame and out of the store's own update: a lookup is up to 81 hashes and some terrain.
  if (timer !== null) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    const now = here()
    lookAround(now.at, now.plane)
  }, 0)
}

/** Start following you, once, and only with the switch on. */
export function startWildWells(): void {
  if (started || !wildWellsOn()) return
  started = true
  check()
  unsubs.push(useCyberspace.subscribe((s, b) => { if (s.cursor !== b.cursor || s.position !== b.position || s.plane !== b.plane) check() }))
  unsubs.push(useHyperspace.subscribe((s, b) => {
    // A block landing: the tip going up from one already known (the first one learned is no new block).
    if (s.tipHeight !== null && b.tipHeight !== null && s.tipHeight > b.tipHeight) useWildWells.setState({ blockAt: performance.now() })
  }))
}

/** For tests: everything forgotten. */
export function resetWildWellsForTest(): void {
  for (const u of unsubs.splice(0)) u()
  started = false
  lastKey = ''
  if (timer !== null) clearTimeout(timer)
  timer = null
  wellField.setWild([], performance.now())
  useWildWells.setState({ wells: [], at: null, plane: 0, blockAt: -Infinity })
}
