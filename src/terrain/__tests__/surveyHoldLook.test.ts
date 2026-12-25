/**
 * surveyHoldLook.test.ts - SURVEY's finger and its look (terrain/holdLook.ts,
 * TerrainView.tsx surveyFinger and followFinger; review of #1303):
 *
 * - a finger that has begun to look never switches SURVEY to DEVELOP or back:
 *   an upward look drag through DEVELOP keeps the hold SURVEY's, and it
 *   completes as SURVEY ("I'm still counted as holding that button");
 * - a finger that slides up to DEVELOP without looking first, inside their
 *   column, switches as it always did;
 * - a sloppy 10 px roll on CARD is still a tap and opens the card; a drag does not;
 * - the window losing focus forgets the fingers on TERRAIN's buttons.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../HeldCompiler', () => ({ HeldCompiler: () => null }))
const card = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('../surveyCardState', async (orig) => ({ ...(await orig<object>()), openSurveyCard: card.open }))
vi.mock('../../store/useTerrain', async (orig) => ({ ...(await orig<object>()), cardChunkHere: () => 'card-chunk' }))

/** The window as a plain listener registry, so the test sends the finger's events. */
const listeners = vi.hoisted(() => new Map<string, Set<(e: Event) => void>>())
vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener = (type: string, fn: (e: Event) => void) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type)!.add(fn) }
  g.removeEventListener = (type: string, fn: (e: Event) => void) => { listeners.get(type)?.delete(fn) }
  if (typeof localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => { mem.clear() },
      key: () => null,
      get length() { return mem.size },
    }
  }
})

import { followFinger, pressCard, stopFinger, surveyFinger, terrainKeys } from '../TerrainView'
import { SURVEY_HOLD_MS, cancelSurveyHold, startSurveyHold, useSurveyHold } from '../surveyHold'
import { forgetHoldLooks, holdLookHeld, holdLookLooking } from '../holdLook'
import { clearWalkLook } from '../../lib/walkLook'

function send(type: string, props: Record<string, unknown>): void {
  const e = { type, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...props } as unknown as Event
  const now = listeners.get(type)
  for (const fn of [...(now ?? [])]) if (now?.has(fn)) fn(e)
}
const at = (id: number, x: number, y: number) => ({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y })
const box = (left: number, top: number) => ({ left, top, right: left + 86, bottom: top + 38, width: 86, height: 38 })
/** SURVEY's button, with DEVELOP risen over it. */
const survey = { getBoundingClientRect: () => box(0, 100), setPointerCapture: () => {}, contains: () => false } as unknown as HTMLElement
const develop = { getBoundingClientRect: () => box(0, 50) }

beforeEach(() => {
  vi.useFakeTimers()
  ;(globalThis as { document?: unknown }).document = { querySelector: (sel: string) => (sel === '.terrain-act--develop' ? develop : null) }
  card.open.mockClear()
})
afterEach(() => {
  stopFinger()
  forgetHoldLooks()
  cancelSurveyHold()
  clearWalkLook()
  delete (globalThis as { document?: unknown }).document
  vi.useRealTimers()
})

/** A SURVEY hold that DEVELOP is offered on, and its finger at SURVEY's middle, as the button hands it on. */
function holdSurveyWithDevelop(): { surveyed: ReturnType<typeof vi.fn>; developed: ReturnType<typeof vi.fn> } {
  const surveyed = vi.fn()
  const developed = vi.fn()
  const press = at(5, 43, 119)
  surveyFinger(press, survey)
  startSurveyHold(surveyed, performance.now(), 'chunk-k', developed)
  followFinger(5, survey, true)
  expect(useSurveyHold.getState().offer).toBe(true)
  return { surveyed, developed }
}

describe('SURVEY with DEVELOP offered', () => {
  it('a finger that has begun to look never switches: an upward look drag through DEVELOP stays SURVEY, and completes as SURVEY', () => {
    const { surveyed, developed } = holdSurveyWithDevelop()
    // Out of the column to the side: the finger looks.
    send('pointermove', at(5, 140, 119))
    expect(holdLookLooking(5)).toBe(true)
    // Up through DEVELOP's box and on.
    send('pointermove', at(5, 75, 70))
    send('pointermove', at(5, 43, 66))
    send('pointermove', at(5, 43, 30))
    expect(useSurveyHold.getState().mode).toBe('survey')
    // Still held, wherever it went, until the hold completes: as SURVEY.
    vi.advanceTimersByTime(SURVEY_HOLD_MS)
    expect(surveyed).toHaveBeenCalledWith('chunk-k')
    expect(developed).not.toHaveBeenCalled()
  })

  it('a finger that slides up onto DEVELOP without looking first switches, as it always did', () => {
    holdSurveyWithDevelop()
    send('pointermove', at(5, 43, 100))
    send('pointermove', at(5, 43, 66))
    expect(holdLookLooking(5)).toBe(false)
    expect(useSurveyHold.getState().mode).toBe('develop')
    // And back down.
    send('pointermove', at(5, 43, 125))
    expect(useSurveyHold.getState().mode).toBe('survey')
  })
})

describe('CARD', () => {
  it('a sloppy 10 px roll is still a tap: the lift opens the card', () => {
    surveyFinger(at(6, 43, 119), survey)
    pressCard()
    send('pointermove', at(6, 50, 126))
    send('pointerup', at(6, 50, 126))
    expect(card.open).toHaveBeenCalledWith('card-chunk')
  })

  it('a drag to look is not a tap: the lift opens no card', () => {
    surveyFinger(at(6, 43, 119), survey)
    pressCard()
    send('pointermove', at(6, 60, 119))
    send('pointermove', at(6, 120, 119))
    send('pointerup', at(6, 120, 119))
    expect(card.open).not.toHaveBeenCalled()
  })
})

describe('the window losing focus', () => {
  it('forgets the fingers on TERRAIN\'s buttons', () => {
    const stop = terrainKeys({ addEventListener: () => {}, removeEventListener: () => {} } as unknown as EventTarget)
    try {
      surveyFinger(at(7, 43, 119), survey)
      expect(holdLookHeld(7)).toBe(true)
      send('blur', {})
      expect(holdLookHeld(7)).toBe(false)
    } finally {
      stop()
    }
  })
})
