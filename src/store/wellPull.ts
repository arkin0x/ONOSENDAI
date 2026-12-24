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
 * longer than a double jump lasts there, unless another well pulls you harder than the one you left. Ordinary ground is
 * no arrival: the warning stays on it. Never a blink: once lit it stays for LEAST_S.
 */

import { create } from 'zustand'
import { wellField, wellWalker } from './wellHold'
import { DOUBLE_JUMP_SPEED, JUMP_HANG_S, WALK_GRAVITY } from './walkGravity'

interface WellPull {
  /** The wells pulling you now, each by its key in the field (its placement and strength: wellRules.ts wellKey). */
  wells: ReadonlySet<string>
  /** Those of them to warn of: all, or none while you stand on a core or have only just left it. */
  warned: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()

export const useWellPull = create<WellPull>(() => ({ wells: NONE, warned: NONE }))

/** How long after leaving a core that pulls 1 g the warning waits, seconds: a jump and a double jump at its very end, and longer, for a well pulls less the higher you are. */
const JUMP_S = (JUMP_HANG_S + (2 * DOUBLE_JUMP_SPEED) / WALK_GRAVITY) * 1.5
/** Once lit, the warning stays this long at least, seconds. */
const LEAST_S = 0.6
/** The core you stood on last: its placement (the key without the strength). */
let left = ''
/** Its pull there, and for how long you have been off it, seconds (-1: long enough). In an array, so a frame boxes no number. */
const LEFT_G = 0
const LEFT_S = 1
/** For how long the warning has been lit, seconds (-1: it is not). */
const LIT_S = 2
const off = new Float64Array([1, -1, -1])
/** No well holds you and the warning has been lit for less than LEAST_S: it goes out when this ends. */
let lingers: ReturnType<typeof setTimeout> | null = null

/** A well's key without its strength: the same well, whatever it is set to. */
const placementOf = (key: string): string => { const i = key.lastIndexOf('|'); return i < 0 ? key : key.slice(0, i + 1) }

/** Whether what pulls you is to be warned of, `dt` seconds after it was last asked. */
function warnNow(dt: number): boolean {
  if (wellWalker.onCore) {
    const i = wellWalker.core
    if (i >= 0) {
      if (off[LEFT_S] !== 0 || !wellField.keyOf(i).startsWith(left)) left = placementOf(wellField.keyOf(i))
      off[LEFT_G] = Math.max(0.5, wellField.pulls[i])
    } else if (off[LEFT_S] !== 0) left = ''
    off[LEFT_S] = 0
    return false
  }
  if (off[LEFT_S] < 0) return true
  off[LEFT_S] += dt
  let own = 0
  let other = 0
  let stands = false
  for (let i = 0; i < wellField.n; i++) {
    if (left !== '' && wellField.keyOf(i).startsWith(left)) {
      own += wellField.pulls[i]
      if (wellField.standing(i)) stands = true
    } else other = Math.max(other, wellField.pulls[i])
  }
  // Longer than a jump there (a weaker core lets one last longer, a stronger one less). Picked up under your feet, it
  // only eases out, and is no well to be warned of any more.
  const over = other > own || (off[LEFT_S] * off[LEFT_G] >= JUMP_S && (stands || own === 0))
  if (over) off[LEFT_S] = -1
  return over
}

/** The wells hold you and have just moved you, for `dt` seconds: tell the HUD, when it is not the same as last told. */
export function tellPull(dt: number): void {
  if (lingers !== null) { clearTimeout(lingers); lingers = null }
  const was = useWellPull.getState()
  let n = 0
  let same = true
  for (let i = 0; i < wellField.n; i++) {
    if (wellField.pulls[i] <= 0) continue
    n++
    if (!was.wells.has(wellField.keyOf(i))) same = false
  }
  same = same && n === was.wells.size
  let wells = was.wells
  if (!same) {
    const now = new Set<string>()
    for (let i = 0; i < wellField.n; i++) if (wellField.pulls[i] > 0) now.add(wellField.keyOf(i))
    wells = now
  }
  if (off[LIT_S] >= 0) off[LIT_S] += dt
  let warned = NONE
  if (warnNow(dt) && n > 0) { warned = wells; if (off[LIT_S] < 0) off[LIT_S] = 0 }
  else if (off[LIT_S] >= 0 && off[LIT_S] < LEAST_S) warned = was.warned
  else off[LIT_S] = -1
  if (!same || was.warned !== warned) useWellPull.setState({ wells, warned })
}

/** No well holds you. */
export function noPull(): void {
  off[LEFT_S] = -1
  const was = useWellPull.getState()
  if (off[LIT_S] >= 0 && off[LIT_S] < LEAST_S) {
    if (lingers === null) lingers = setTimeout(() => { lingers = null; off[LIT_S] = -1; useWellPull.setState({ warned: NONE }) }, (LEAST_S - off[LIT_S]) * 1000)
  } else if (lingers === null) {
    off[LIT_S] = -1
    if (was.warned !== NONE) useWellPull.setState({ warned: NONE })
  }
  if (was.wells !== NONE) useWellPull.setState({ wells: NONE })
}

/**
 * You sat down in a ship: on foot is over, and nothing says a well pulls you, from this very frame. The warning goes out
 * with no linger. Where wells pull ships (store/shipWells.ts, ?shipwells=1), it is lit again by the first frame one does.
 */
export function pullOut(): void {
  if (lingers !== null) { clearTimeout(lingers); lingers = null }
  off[LEFT_S] = -1
  off[LIT_S] = -1
  const was = useWellPull.getState()
  if (was.wells !== NONE || was.warned !== NONE) useWellPull.setState({ wells: NONE, warned: NONE })
}
