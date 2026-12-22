/**
 * surveyHold.ts - SURVEY is a hold, so it is never pressed by accident
 * (owner, 2026-11-24: "Hold for 5 seconds to survey - a bar fills up under
 * the button and it says 'surveying'"). The button and the G key start the
 * hold; letting go, the mouse sliding off, or G coming up before the end
 * cancels it, and nothing is surveyed. A finger holds on till it lifts,
 * wherever it slides, and drags to look meanwhile (holdLook.ts). When the hold completes, `done` runs
 * once, with the hold's chunk.
 *
 * The chunk is chosen as the hold starts (TerrainView.tsx holdSurvey asks
 * store/useTerrain.ts surveyTarget) and kept here as `key`, so the chunk lit
 * while it is held (scene/SurveyGlow.tsx; owner, 2026-11-27: "light up the
 * chunk region being surveyed somehow while the survey button is being held
 * so we know what one is being acted upon") is the very one surveyed: both
 * read this `key`, and nothing chooses again in between. Once the survey has
 * taken the chunk (TerrainView.tsx holdSurvey, flashSurvey), `flash` names it
 * and when, for the glow's brief flash; a chunk the survey turns down never flashes.
 *
 * DEVELOP rides on the same hold (owner, 2026-11-28: "when you press and
 * hold the survey button, the SMASH button fades away quickly and you see a
 * 'DEVELOP' button slide up from the survey button; sliding your finger up
 * switches the DEVELOP button to be active and restarts the timer. The
 * develop timer is 10 seconds instead of 5. Once complete, the chunk flashes
 * bright and now has a blue outline, and you can start building."). Where
 * DEVELOP is offered on the hold's chunk (`offer`, decided as the hold
 * starts: store/useTerrain.ts developOffered), switchSurveyHold moves the
 * hold between SURVEY (5 s) and DEVELOP (10 s), each switch starting its
 * timer again from the top; letting go still cancels, whichever is held.
 * When a DEVELOP hold completes, its own `done` runs instead, and the flash
 * is the bright one.
 */

import { create } from 'zustand'

/** How long SURVEY is held, in milliseconds. */
export const SURVEY_HOLD_MS = 5000
/** How long DEVELOP is held, in milliseconds (owner, 2026-11-28: "The develop timer is 10 seconds instead of 5"). */
export const DEVELOP_HOLD_MS = 10000

/** Which of the two the hold is now. */
export type HoldMode = 'survey' | 'develop'

/** How long a hold of each kind lasts. */
export const HOLD_MS: Readonly<Record<HoldMode, number>> = { survey: SURVEY_HOLD_MS, develop: DEVELOP_HOLD_MS }

interface SurveyHoldState {
  /** When the hold (as it is now: a switch starts it again) began (performance.now), or null when nothing is held. */
  since: number | null
  /** The chunk the hold will survey (its key), chosen as it began; null with none to survey or nothing held. */
  key: string | null
  /** SURVEY, or DEVELOP once the finger slid up to it (switchSurveyHold). */
  mode: HoldMode
  /** Whether DEVELOP is offered on this hold's chunk (decided as the hold began): only then does DEVELOP show, and can the hold switch to it. */
  offer: boolean
  /** How long the hold under way lasts (HOLD_MS of its mode). */
  ms: number
  /** The chunk the last claim took and when, for the glow's flash; `bright` for a develop (the owner's "flashes bright"); null before any. */
  flash: { key: string; at: number; bright?: boolean } | null
}

export const useSurveyHold = create<SurveyHoldState>(() => ({ since: null, key: null, mode: 'survey', offer: false, ms: SURVEY_HOLD_MS, flash: null }))

let timer: ReturnType<typeof setTimeout> | null = null
let doneSurvey: ((key: string | null) => void) | null = null
let doneDevelop: ((key: string | null) => void) | null = null

function arm(mode: HoldMode, now: number): void {
  if (timer !== null) clearTimeout(timer)
  const ms = HOLD_MS[mode]
  useSurveyHold.setState({ since: now, mode, ms })
  timer = setTimeout(() => {
    timer = null
    const { key } = useSurveyHold.getState()
    const done = mode === 'develop' ? doneDevelop : doneSurvey
    doneSurvey = null; doneDevelop = null
    useSurveyHold.setState({ since: null, key: null, mode: 'survey', offer: false, ms: SURVEY_HOLD_MS })
    done?.(key)
  }, ms)
}

/**
 * Start holding the chunk `key` (null when there is none to survey: the hold
 * still runs, and `done` says so); a hold already under way goes on. `done`
 * runs with that same key when a SURVEY hold completes; with `develop` given
 * (DEVELOP is offered there), the hold can switch to DEVELOP, and `develop`
 * runs instead when that completes.
 */
export function startSurveyHold(done: (key: string | null) => void, now: number = performance.now(), key: string | null = null, develop: ((key: string | null) => void) | null = null): void {
  if (useSurveyHold.getState().since !== null) return
  doneSurvey = done
  doneDevelop = develop
  useSurveyHold.setState({ key, offer: develop !== null && key !== null })
  arm('survey', now)
}

/**
 * The finger slid to DEVELOP (`develop`) or back down to SURVEY (`survey`),
 * or the key that switches was pressed or let go: the hold becomes that one
 * and its timer starts again from the top (10 s for DEVELOP, 5 s for
 * SURVEY). Nothing while nothing is held, when it is that one already, or
 * (for DEVELOP) when it is not offered. True when it switched.
 */
export function switchSurveyHold(mode: HoldMode, now: number = performance.now()): boolean {
  const st = useSurveyHold.getState()
  if (st.since === null || st.mode === mode || (mode === 'develop' && !st.offer)) return false
  arm(mode, now)
  return true
}

/** The survey (or develop: `bright`) took the chunk `key`: the glow flashes there once (scene/SurveyGlow.tsx). */
export function flashSurvey(key: string, at: number = performance.now(), bright = false): void {
  useSurveyHold.setState({ flash: bright ? { key, at, bright } : { key, at } })
}

/** Let go before the end: the bar empties and nothing is surveyed or developed. */
export function cancelSurveyHold(): void {
  if (timer !== null) { clearTimeout(timer); timer = null }
  doneSurvey = null; doneDevelop = null
  if (useSurveyHold.getState().since !== null) useSurveyHold.setState({ since: null, key: null, mode: 'survey', offer: false, ms: SURVEY_HOLD_MS })
}
