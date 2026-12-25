/**
 * terrainRecapture.test.ts - TERRAIN's cards that a key opens and the same
 * key closes take the mouse back as they close (owner, 2026-12-03: "pressing
 * G to close the Field Survey card should recapture the mouse automatically"):
 * G closing FIELD SURVEY, G + Space closing SAVED CHUNKS, I closing the bag.
 * Opening them, Esc closing them, and a field being typed in never do.
 * The capture itself is hooks/useMouseLock.ts closeAndRecapture (mouseLock.test.tsx).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const lock = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../../hooks/useMouseLock', async (orig) => ({
  ...(await orig() as object),
  closeAndRecapture: (close: () => void) => { lock.calls++; close(); return true },
}))

import { terrainKeys } from '../TerrainView'
import { closeSurveyCard, openSurveyCard, useSurveyCard } from '../surveyCardState'
import { closeSavedChunks, openSavedChunks, useSavedChunksUi } from '../savedChunksUi'
import { cancelSurveyHold } from '../surveyHold'
import { useTerrain } from '../../store/useTerrain'

function key(on: EventTarget, code: string, type: 'keydown' | 'keyup' = 'keydown', target: unknown = null): Event {
  const e = new Event(type, { cancelable: true })
  Object.assign(e, { code, repeat: false, metaKey: false, ctrlKey: false, altKey: false })
  if (target) Object.defineProperty(e, 'target', { value: target })
  on.dispatchEvent(e)
  return e
}

let on: EventTarget
let stop: () => void
const realSay = useTerrain.getState().say

beforeEach(() => {
  vi.useFakeTimers()
  lock.calls = 0
  cancelSurveyHold()
  closeSurveyCard()
  closeSavedChunks()
  useTerrain.setState({ say: vi.fn(), sheet: false })
  on = new EventTarget()
  stop = terrainKeys(on)
})
afterEach(() => {
  stop()
  cancelSurveyHold()
  closeSurveyCard()
  closeSavedChunks()
  useTerrain.setState({ say: realSay, sheet: false })
  vi.useRealTimers()
})

describe('a key closing the card it opened takes the mouse back', () => {
  it('G closing FIELD SURVEY', () => {
    openSurveyCard('chunk-a')
    const g = key(on, 'KeyG')
    expect(g.defaultPrevented).toBe(true)
    expect(useSurveyCard.getState().open).toBeNull()
    expect(lock.calls).toBe(1)
    key(on, 'KeyG', 'keyup')
    expect(lock.calls).toBe(1)
  })

  it('G + Space closing SAVED CHUNKS; opening it does not', () => {
    key(on, 'KeyG')
    key(on, 'Space')
    expect(useSavedChunksUi.getState().open).toBe(true)
    expect(lock.calls).toBe(0)
    key(on, 'Space', 'keyup')
    key(on, 'KeyG', 'keyup')
    key(on, 'KeyG')
    key(on, 'Space')
    expect(useSavedChunksUi.getState().open).toBe(false)
    expect(lock.calls).toBe(1)
  })

  it('I closing the bag; I opening it does not', () => {
    key(on, 'KeyI')
    expect(useTerrain.getState().sheet).toBe(true)
    expect(lock.calls).toBe(0)
    key(on, 'KeyI')
    expect(useTerrain.getState().sheet).toBe(false)
    expect(lock.calls).toBe(1)
  })

  it('never Esc closing the bag, and no key typed into a field', () => {
    useTerrain.setState({ sheet: true })
    key(on, 'Escape')
    expect(useTerrain.getState().sheet).toBe(false)
    openSurveyCard('chunk-b')
    key(on, 'KeyG', 'keydown', { closest: (sel: string) => (sel.includes('input') ? {} : null) })
    expect(useSurveyCard.getState().open).toBe('chunk-b')
    openSavedChunks()
    expect(lock.calls).toBe(0)
  })
})
