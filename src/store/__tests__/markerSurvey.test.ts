/**
 * markerSurvey.test.ts - the size survey's store (store/markerSurvey.ts): what the picker's calls ask, that the walk
 * takes no input under it, that the card shut some other way ends it, and that with no camera to ease home it clears
 * at once. The camera itself is scene/surveyCam.ts's, seen in scripts/marker-survey-shots.mjs.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setMarkerOnForTest } from '../../lib/marker/markerFlag'
import { beginSurvey, endSurvey, finishSurvey, setSurveyDrop, setSurveyEngaged, useMarkerSurvey } from '../markerSurvey'
import { walkInputOpen } from '../walkInput'
import { useCyberspace } from '../useCyberspace'
import { useMarkers } from '../useMarkers'

const at = { x: 12345n, y: 678n, z: 9000n }

beforeEach(() => { setMarkerOnForTest(true) })
afterEach(() => {
  setSurveyEngaged(false)
  setSurveyDrop(null)
  finishSurvey()
  setMarkerOnForTest(null)
  useCyberspace.setState({ walking: false })
  useMarkers.setState({ placing: null })
})

describe('beginSurvey', () => {
  it('asks for the tier round the point', () => {
    beginSurvey(12, at, 0)
    const s = useMarkerSurvey.getState()
    expect(s).toMatchObject({ active: true, tier: 12, plane: 0, settled: false, leaving: false })
    expect(s.at).toEqual(at)
    expect(s.at).not.toBe(at)
  })
  it('asks again for another tier, and not for the same one', () => {
    beginSurvey(12, at, 0)
    const a = useMarkerSurvey.getState().ask
    beginSurvey(12, at, 0)
    expect(useMarkerSurvey.getState().ask).toBe(a)
    beginSurvey(30, at, 0)
    expect(useMarkerSurvey.getState()).toMatchObject({ tier: 30, ask: a + 1 })
  })
  it('refuses a height that is no tier, and everything while the Marker is off', () => {
    beginSurvey(13, at, 0)
    expect(useMarkerSurvey.getState().active).toBe(false)
    setMarkerOnForTest(false)
    beginSurvey(12, at, 0)
    expect(useMarkerSurvey.getState().active).toBe(false)
  })
})

describe('endSurvey', () => {
  it('clears at once with no camera holding it', () => {
    beginSurvey(8, at, 0)
    endSurvey()
    expect(useMarkerSurvey.getState()).toMatchObject({ active: false, tier: null, at: null })
  })
  it('leaves the camera to ease home when one holds it, and the scale comes back when it clears', () => {
    let dropped = 0
    beginSurvey(8, at, 0)
    setSurveyEngaged(true)
    setSurveyDrop(() => { dropped++ })
    endSurvey()
    expect(useMarkerSurvey.getState()).toMatchObject({ active: true, leaving: true })
    finishSurvey()
    expect(useMarkerSurvey.getState().active).toBe(false)
    expect(dropped).toBe(1)
  })
  it('a tier picked on the way home turns back to it', () => {
    beginSurvey(8, at, 0)
    setSurveyEngaged(true)
    endSurvey()
    beginSurvey(8, at, 0)
    expect(useMarkerSurvey.getState()).toMatchObject({ active: true, leaving: false, tier: 8 })
  })
})

describe('the card is modal', () => {
  it('closes the walk to input while a survey is up', () => {
    useCyberspace.setState({ walking: true })
    const before = walkInputOpen()
    beginSurvey(12, at, 0)
    expect(walkInputOpen()).toBe(false)
    endSurvey()
    expect(walkInputOpen()).toBe(before)
  })
  it('ends with the card shut some other way', () => {
    useMarkers.setState({ placing: { at, plane: 0, tier: 12 } })
    beginSurvey(12, at, 0)
    useMarkers.setState({ placing: null })
    expect(useMarkerSurvey.getState().active).toBe(false)
  })
})
