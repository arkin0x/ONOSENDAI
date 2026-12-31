/**
 * wellPull.ts - which gravity wells are pulling you, for the room chip and its list (owner, 2026-12-20: "I want a pulsing
 * red warning on the gravity well chip when you are being pulled toward a gravity well. if you open the chip, the warning
 * will be next to the well you're being affected by (or multiple if applicable)").
 *
 * Nothing is reckoned a second time here. The walker's own step leaves how hard each well pulled it in the field
 * (lib/gravityWell/wellField.ts `pulls`), and the walk says so once a frame (store/walkFluid.ts): the store changes only
 * when a well starts or stops pulling, so a frame that changes nothing costs a few comparisons and draws no HUD.
 *
 * For as long as any well pulls you, placed or wild, the warning is lit: falling, jumping, and standing on its core or on
 * ground once you have landed (owner, 2026-12-27: "The gravity warning stays on for as long as you are being pulled ...
 * including after you land on the surface"). Never a blink: once lit it stays for LEAST_S.
 *
 * With gravity off, a well whose pull reaches where you are lights it too, as an outline (owner, 2026-12-27: "the
 * gravity well alert icon needs to show whether you have gravity turned on or off. it indicates when if you turn on
 * gravity you will be affected"): `on` says which, pulling you (gravity on) or would pull you (gravity off). The walk
 * measures that reach without moving you or drawing any streak (store/walkFluid.ts wellFrame), so nothing else changes.
 */

import { create } from 'zustand'
import { wellField } from './wellHold'

interface WellPull {
  /** The wells pulling you now, each by its key in the field (its placement and strength: wellRules.ts wellKey). */
  wells: ReadonlySet<string>
  /** Those of them to warn of: every one pulling you, kept a moment longer once none does (LEAST_S). */
  warned: ReadonlySet<string>
  /** Gravity is on, so those wells pull you; false: it is off, and they would if it were on. */
  on: boolean
}

const NONE: ReadonlySet<string> = new Set()

export const useWellPull = create<WellPull>(() => ({ wells: NONE, warned: NONE, on: true }))

/** Once lit, the warning stays this long at least, seconds. */
const LEAST_S = 0.6
/** For how long the warning has been lit, seconds (-1: it is not). In an array, so a frame boxes no number. */
const LIT_S = 0
const off = new Float64Array([-1])
/** No well holds you and the warning has been lit for less than LEAST_S: it goes out when this ends. */
let lingers: ReturnType<typeof setTimeout> | null = null

/**
 * The wells hold you and have just moved you, for `dt` seconds: tell the HUD, when it is not the same as last told.
 * With `on` false, gravity is off and `pulls` (per slot of the field, as its own `pulls`) is how hard each would pull you.
 */
export function tellPull(dt: number, pulls: Float64Array = wellField.pulls, on = true): void {
  if (lingers !== null) { clearTimeout(lingers); lingers = null }
  const was = useWellPull.getState()
  let n = 0
  let same = true
  for (let i = 0; i < wellField.n; i++) {
    if (pulls[i] <= 0) continue
    n++
    if (!was.wells.has(wellField.keyOf(i))) same = false
  }
  same = same && n === was.wells.size
  let wells = was.wells
  if (!same) {
    const now = new Set<string>()
    for (let i = 0; i < wellField.n; i++) if (pulls[i] > 0) now.add(wellField.keyOf(i))
    wells = now
  }
  if (off[LIT_S] >= 0) off[LIT_S] += dt
  let warned = NONE
  if (n > 0) { warned = wells; if (off[LIT_S] < 0) off[LIT_S] = 0 }
  else if (off[LIT_S] >= 0 && off[LIT_S] < LEAST_S) warned = was.warned
  else off[LIT_S] = -1
  if (n === 0) on = was.on
  if (!same || was.warned !== warned || was.on !== on) useWellPull.setState({ wells, warned, on })
}

/** No well holds you. */
export function noPull(): void {
  const was = useWellPull.getState()
  if (off[LIT_S] >= 0 && off[LIT_S] < LEAST_S) {
    if (lingers === null) lingers = setTimeout(() => { lingers = null; off[LIT_S] = -1; useWellPull.setState({ warned: NONE, on: true }) }, (LEAST_S - off[LIT_S]) * 1000)
  } else if (lingers === null) {
    off[LIT_S] = -1
    if (was.warned !== NONE || !was.on) useWellPull.setState({ warned: NONE, on: true })
  }
  if (was.wells !== NONE) useWellPull.setState({ wells: NONE })
}

/**
 * You sat down in a ship: wells do not pull ships yet (store/walkFluid.ts, at the wells' frame), so nothing says one
 * does, from this very frame. The warning goes out with no linger. When wells pull ships (#1430), this goes with it.
 */
export function pullOut(): void {
  if (lingers !== null) { clearTimeout(lingers); lingers = null }
  off[LIT_S] = -1
  const was = useWellPull.getState()
  if (was.wells !== NONE || was.warned !== NONE || !was.on) useWellPull.setState({ wells: NONE, warned: NONE, on: true })
}
