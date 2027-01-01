/**
 * markerSurvey.ts - the Region Marker's size survey (regions/HANDOFF-TIER-PICKER-2026-12-31.md §3; owner, 2026-12-31:
 * "when you pick a tier, I think we're going to need to zoom out to 3rd person and then to the 2^x view and then
 * outline it so the user sees the size. The pick interface can't go away during this, so they can select other sizes
 * to see it zoom to those").
 *
 * The picker on the place card (hud/MarkerChip.tsx) calls beginSurvey as the card opens and on every tier tapped, and
 * endSurvey on PLACE, cancel or close. This store only says what is asked; the camera (scene/surveyCam.ts, run from
 * the rig in scene/Scene.tsx) does the moving and the outline (scene/MarkerSurveyBox.tsx) the drawing.
 *
 * | Call | What happens |
 * |---|---|
 * | beginSurvey, the first time | the camera as it is is remembered (first person or behind you, the 2^x scale, where it stands and looks); it eases out behind you and up, then out through the 2^x zoom until the region fits what the card leaves of the screen |
 * | beginSurvey again, another tier | from wherever the camera is at that moment, moving or not, on to that tier's view |
 * | endSurvey | back to exactly how it was (same view, same scale, same facing), eased; then cleared |
 *
 * While a survey is active, walking and the walk's look take no input (store/walkInput.ts: the card is modal), the
 * tools and the thing in hand rest as they do from behind you (store/followView.ts toolsRest), and the K field is not
 * read at the survey's coarse scales (scene/Scene.tsx World): nothing is loaded for a zoom nobody walks at.
 *
 * Safety: the card shut by anything but its own buttons (TERRAIN closing, the hand changing) ends the survey as
 * endSurvey does; WALK ending under it puts the scale back at once and clears it. Only while the Marker is on
 * (lib/marker/markerFlag.ts).
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { markerOn } from '../lib/marker/markerFlag'
import { isSurveyTier } from '../lib/marker/surveyZoom'
import { previewHost } from '../lib/blueprint/devGrant'
import { addWalkInputCloser } from './walkInput'
import { useMarkers } from './useMarkers'
import { surveyCam } from '../scene/surveyCamState'

export interface MarkerSurveyState {
  /** A survey is up: from beginSurvey until the camera is home after endSurvey. */
  active: boolean
  /** The tier asked for (its height: 5, 8, 12, 16, 20, 24 or 30). */
  tier: number | null
  /** The point the region is around: the player's standing gibson. */
  at: Position | null
  plane: Plane | null
  /** The camera has arrived at the tier's view and rests there. */
  settled: boolean
  /** endSurvey was called: the camera is on its way home. */
  leaving: boolean
  /** Bumped by every beginSurvey that asks for something new, so the camera re-targets. */
  ask: number
}

const IDLE: Omit<MarkerSurveyState, 'ask'> = { active: false, tier: null, at: null, plane: null, settled: false, leaving: false }

export const useMarkerSurvey = create<MarkerSurveyState>(() => ({ ...IDLE, ask: 0 }))

/**
 * Whether the camera has taken hold of a survey (scene/surveyCam.ts sets it): an endSurvey before it has (no scene
 * running, a test) clears at once, since there is nothing to ease home.
 */
let engaged = false
export function setSurveyEngaged(on: boolean): void { engaged = on }

/** What the survey asks to be done when it clears without the camera (the scale put back): set by scene/surveyCam.ts. */
let onDrop: (() => void) | null = null
export function setSurveyDrop(fn: (() => void) | null): void { onDrop = fn }

const samePos = (a: Position | null, b: Position): boolean => !!a && a.x === b.x && a.y === b.y && a.z === b.z

/**
 * Show the region of `tier` (its height) around `at` on plane `plane`: out to it from how the view is now, or on to it
 * from wherever the camera is. The same tier again, still showing, changes nothing.
 */
export function beginSurvey(tier: number, at: Position, plane: Plane): void {
  if (!markerOn() || !isSurveyTier(tier)) return
  const s = useMarkerSurvey.getState()
  if (s.active && !s.leaving && s.tier === tier && samePos(s.at, at) && s.plane === plane) return
  useMarkerSurvey.setState({ active: true, leaving: false, settled: false, tier, at: { ...at }, plane, ask: s.ask + 1 })
}

/** Back to exactly how the view was before the survey, eased; cleared once there. */
export function endSurvey(): void {
  const s = useMarkerSurvey.getState()
  if (!s.active || s.leaving) return
  if (!engaged) { finishSurvey(); return }
  useMarkerSurvey.setState({ leaving: true, settled: false })
}

/** Cleared: the camera is home (scene/surveyCam.ts), or there was none. */
export function finishSurvey(): void {
  const drop = onDrop
  engaged = false
  if (drop) drop()
  useMarkerSurvey.setState({ ...IDLE })
}

/** Called by the camera when it has arrived at the tier's view. */
export function markSurveySettled(on: boolean): void {
  if (useMarkerSurvey.getState().settled !== on) useMarkerSurvey.setState({ settled: on })
}

// The card is modal: no walking under it, by key, pad or stick, until the camera is home.
addWalkInputCloser(() => useMarkerSurvey.getState().active)

// The card shut some other way (TERRAIN closing, another hotbar slot): the survey ends with it.
useMarkers.subscribe((m, prev) => {
  if (m.placing === null && prev.placing !== null) endSurvey()
})

// ---- the card as the HUD leaves the scene: measured, never in the frame loop ----

/** The place card's box in CSS pixels from the viewport's corner, or null when it is not on screen. */
let cardBox: { left: number; top: number; right: number; bottom: number } | null = null
/** The card's box as last measured (scene/MarkerSurveyBox.tsx measures it while a survey is up). */
export function surveyCardBox(): typeof cardBox { return cardBox }
/** Measure the place card now (`.markerplace`): its live box, so the region is framed in what it leaves uncovered. */
export function measureSurveyCard(): void {
  if (typeof document === 'undefined') { cardBox = null; return }
  const el = document.querySelector('.markerplace') as HTMLElement | null
  const r = el?.getBoundingClientRect()
  cardBox = r && r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null
}

// A hook for the picture scripts (scripts/marker-survey-shots.mjs), on a dev server or a preview build only.
if (typeof window !== 'undefined' && (import.meta.env.DEV || previewHost())) {
  (window as unknown as { __markerSurvey?: unknown }).__markerSurvey = {
    beginSurvey, endSurvey, state: () => useMarkerSurvey.getState(),
    // Slow motion and a per-frame trace of where you are on screen, for the strips (scene/surveyCamState.ts).
    slow: (n: number) => { surveyCam.slow = Math.max(1, n) },
    trace: (on: boolean) => { surveyCam.trace = on ? [] : null },
    traced: () => surveyCam.trace?.slice() ?? [],
  }
}
