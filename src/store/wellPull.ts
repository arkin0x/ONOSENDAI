/**
 * wellPull.ts - which gravity wells are pulling you, for the room chip and its list (owner, 2026-12-20: "I want a pulsing
 * red warning on the gravity well chip when you are being pulled toward a gravity well. if you open the chip, the warning
 * will be next to the well you're being affected by (or multiple if applicable)").
 *
 * Nothing is reckoned a second time here. The walker's own step leaves how hard each well pulled it in the field
 * (lib/gravityWell/wellField.ts `pulls`), and the walk says so once a frame (store/walkFluid.ts): the store changes only
 * when a well starts or stops pulling, so a frame that changes nothing costs a few comparisons and draws no HUD.
 *
 * On a core you have arrived, and nothing is warned of. A jump from it is no fall toward it, so the warning waits for
 * longer than a jump lasts there, unless another well pulls you harder than the one you left. Ordinary ground is no
 * arrival: the warning stays on it.
 */

import { create } from 'zustand'
import { wellField, wellWalker } from './wellHold'
import { JUMP_HANG_S } from './walkGravity'

interface WellPull {
  /** The wells pulling you now, each by its key in the field (its placement and strength: wellRules.ts wellKey). */
  wells: ReadonlySet<string>
  /** Those of them to warn of: all, or none while you stand on a core or have only just left it. */
  warned: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()

export const useWellPull = create<WellPull>(() => ({ wells: NONE, warned: NONE }))

/** How long after leaving a core that pulls 1 g the warning waits, seconds: a jump, and longer, for a well pulls less the higher you are. */
const JUMP_S = JUMP_HANG_S * 1.5
/** The core you stood on last: its placement (the key without the strength), its pull there, and for how long you have been off it, seconds (-1: long enough). */
const left = { placement: '', g: 1, s: -1 }

/** A well's key without its strength: the same well, whatever it is set to. */
const placementOf = (key: string): string => { const i = key.lastIndexOf('|'); return i < 0 ? key : key.slice(0, i + 1) }

/** Whether what pulls you is to be warned of, `dt` seconds after it was last asked. */
function warnNow(dt: number): boolean {
  if (wellWalker.onCore) {
    const i = wellWalker.core
    if (i >= 0) {
      if (left.s !== 0 || !wellField.keyOf(i).startsWith(left.placement)) left.placement = placementOf(wellField.keyOf(i))
      left.g = Math.max(0.5, wellField.pulls[i])
    } else if (left.s !== 0) left.placement = ''
    left.s = 0
    return false
  }
  if (left.s < 0) return true
  left.s += dt
  // A weaker core lets a jump last longer, a stronger one less.
  let over = left.s * left.g >= JUMP_S
  if (!over) {
    let own = 0
    let other = 0
    for (let i = 0; i < wellField.n; i++) {
      if (left.placement !== '' && wellField.keyOf(i).startsWith(left.placement)) own += wellField.pulls[i]
      else other = Math.max(other, wellField.pulls[i])
    }
    over = other > own
  }
  if (over) left.s = -1
  return over
}

/** The wells hold you and have just moved you, for `dt` seconds: tell the HUD, when it is not the same as last told. */
export function tellPull(dt: number): void {
  const warn = warnNow(dt)
  const was = useWellPull.getState()
  let n = 0
  let same = true
  for (let i = 0; i < wellField.n; i++) {
    if (wellField.pulls[i] <= 0) continue
    n++
    if (!was.wells.has(wellField.keyOf(i))) same = false
  }
  same = same && n === was.wells.size
  if (same && was.warned === (warn ? was.wells : NONE)) return
  let wells = was.wells
  if (!same) {
    const now = new Set<string>()
    for (let i = 0; i < wellField.n; i++) if (wellField.pulls[i] > 0) now.add(wellField.keyOf(i))
    wells = now
  }
  useWellPull.setState({ wells, warned: warn ? wells : NONE })
}

/** No well holds you. */
export function noPull(): void {
  left.s = -1
  const was = useWellPull.getState()
  if (was.wells !== NONE || was.warned !== NONE) useWellPull.setState({ wells: NONE, warned: NONE })
}
