/**
 * savedChunksChord.test.ts - G + Space opens SAVED CHUNKS (owner,
 * 2026-12-01: "G + Spacebar should open the Saved Chunks modal"), and closes
 * it when it is open. Space is TERRAIN's jump and G its survey (a tap opens
 * or closes the FIELD SURVEY card, a hold surveys): the chord never jumps,
 * never starts a survey and never ends one already under way.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SURVEY_HOLD_MS, cancelSurveyHold, startSurveyHold, useSurveyHold } from '../surveyHold'
import { CHORD_MS, terrainKeys } from '../TerrainView'
import { closeSavedChunks, openSavedChunks, useSavedChunksUi } from '../savedChunksUi'
import { useTerrain } from '../../store/useTerrain'

function key(on: EventTarget, code: 'KeyG' | 'Space', type: 'keydown' | 'keyup', repeat = false): Event {
  const e = new Event(type, { cancelable: true })
  Object.assign(e, { code, repeat, metaKey: false, ctrlKey: false, altKey: false })
  on.dispatchEvent(e)
  return e
}

let now = 0
let on: EventTarget
let stop: () => void
/** WALK's jump, heard after TERRAIN's keys as useKeyboard is (TERRAIN takes a key by stopping it). */
let jumps: number
const say = vi.fn()
const realSay = useTerrain.getState().say

beforeEach(() => {
  vi.useFakeTimers()
  now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  cancelSurveyHold()
  closeSavedChunks()
  say.mockReset()
  useTerrain.setState({ say, sheet: false })
  on = new EventTarget()
  stop = terrainKeys(on)
  jumps = 0
  on.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).code === 'Space') jumps++ })
})
afterEach(() => {
  stop()
  cancelSurveyHold()
  closeSavedChunks()
  useTerrain.setState({ say: realSay })
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('G + Space', () => {
  it('G held, then Space: SAVED CHUNKS opens; no jump, no survey, and G\'s lift does nothing', () => {
    key(on, 'KeyG', 'keydown')
    // G has begun its hold.
    expect(useSurveyHold.getState().since).not.toBeNull()
    now += 300
    const space = key(on, 'Space', 'keydown')
    expect(useSavedChunksUi.getState()).toEqual({ open: true, view: null, tab: 'chunks' })
    expect(space.defaultPrevented).toBe(true)
    expect(jumps).toBe(0)
    // What G began is undone: no hold, and nothing surveyed when its time would have come.
    expect(useSurveyHold.getState().since).toBeNull()
    // Space's repeats (held on) neither jump nor close it again.
    key(on, 'Space', 'keydown', true)
    expect(jumps).toBe(0)
    expect(useSavedChunksUi.getState().open).toBe(true)
    key(on, 'Space', 'keyup')
    key(on, 'KeyG', 'keyup')
    vi.advanceTimersByTime(SURVEY_HOLD_MS * 2)
    expect(say).not.toHaveBeenCalled()
    expect(useSavedChunksUi.getState().open).toBe(true)
  })

  it('open, the chord closes it; G alone with it open never surveys behind it', () => {
    openSavedChunks()
    key(on, 'KeyG', 'keydown')
    expect(useSurveyHold.getState().since).toBeNull()
    key(on, 'Space', 'keydown')
    expect(useSavedChunksUi.getState().open).toBe(false)
    expect(jumps).toBe(0)
    key(on, 'Space', 'keyup')
    key(on, 'KeyG', 'keyup')
    // And again it opens.
    key(on, 'KeyG', 'keydown')
    key(on, 'Space', 'keydown')
    expect(useSavedChunksUi.getState().open).toBe(true)
    key(on, 'Space', 'keyup')
    key(on, 'KeyG', 'keyup')
    // G tapped and let go with it open: nothing surveyed, nothing begun.
    key(on, 'KeyG', 'keydown')
    key(on, 'KeyG', 'keyup')
    vi.advanceTimersByTime(SURVEY_HOLD_MS * 2)
    expect(say).not.toHaveBeenCalled()
    expect(useSavedChunksUi.getState().open).toBe(true)
  })

  it('a survey already under way goes on through the chord', () => {
    const done = vi.fn()
    // SURVEY held on the button.
    startSurveyHold(done)
    key(on, 'KeyG', 'keydown')
    key(on, 'Space', 'keydown')
    expect(useSavedChunksUi.getState().open).toBe(true)
    key(on, 'KeyG', 'keyup')
    expect(useSurveyHold.getState().since).not.toBeNull()
    vi.advanceTimersByTime(SURVEY_HOLD_MS)
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('Space, then G a moment later with Space still down: the same chord, and G never surveys', () => {
    key(on, 'Space', 'keydown')
    // That Space was the jump, as ever.
    expect(jumps).toBe(1)
    now += CHORD_MS - 50
    key(on, 'KeyG', 'keydown')
    expect(useSavedChunksUi.getState().open).toBe(true)
    expect(useSurveyHold.getState().since).toBeNull()
    key(on, 'KeyG', 'keyup')
    key(on, 'Space', 'keyup')
    vi.advanceTimersByTime(SURVEY_HOLD_MS * 2)
    expect(say).not.toHaveBeenCalled()
  })

  it('Space held long before G, or let go first: G is the survey hold, Space the jump', () => {
    key(on, 'Space', 'keydown')
    now += CHORD_MS + 200
    key(on, 'KeyG', 'keydown')
    expect(useSavedChunksUi.getState().open).toBe(false)
    expect(useSurveyHold.getState().since).not.toBeNull()
    key(on, 'KeyG', 'keyup')
    key(on, 'Space', 'keyup')
    expect(useSurveyHold.getState().since).toBeNull()
    // Space up, then G: no chord; then Space with G up again: a jump.
    key(on, 'Space', 'keydown')
    key(on, 'Space', 'keyup')
    key(on, 'KeyG', 'keydown')
    expect(useSavedChunksUi.getState().open).toBe(false)
    key(on, 'KeyG', 'keyup')
    key(on, 'Space', 'keydown')
    expect(jumps).toBe(3)
    expect(useSavedChunksUi.getState().open).toBe(false)
  })
})
