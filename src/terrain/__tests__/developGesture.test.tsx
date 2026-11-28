/**
 * developGesture.test.tsx - DEVELOP's gesture on SURVEY (owner, 2026-11-28:
 * "when you press and hold the survey button, the SMASH button fades away
 * quickly and you see a 'DEVELOP' button slide up from the survey button;
 * sliding your finger up switches the DEVELOP button to be active and
 * restarts the timer. The develop timer is 10 seconds instead of 5. Once
 * complete, the chunk flashes bright and now has a blue outline, and you
 * can start building").
 *
 * - The hold's state machine (surveyHold.ts): hold, slide up (DEVELOP,
 *   restarted at 10 s), slide down (SURVEY, restarted at 5 s), release
 *   (nothing), each completion running only its own action, and DEVELOP
 *   never reachable where it is not offered.
 * - Where the finger is (fingerZone) and the finger followed over the window
 *   (followFinger): up onto DEVELOP, back down, off both, lifted.
 * - On screen (TerrainView): SMASH fades and DEVELOP rises only while a hold
 *   it is offered on runs; DEVELOP pressed makes the ring DEVELOP's, blue, 10
 *   s; Shift while G is held does the same, its release goes back.
 * - The flash and the outline: a develop's flash is the bright one, in a
 *   plot's blue; the plots outlined are the open-ground chunks, nearest
 *   first, at most 27, in one shared blue line.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../HeldCompiler', () => ({ HeldCompiler: () => null }))
// The offer rule is the store's (tested with the real store in store/__tests__/terrainOpenGround.test.ts): here a chunk 'k' is
// always open and offered, so the screen's own gating (the tour) is what is tested.
vi.mock('../../store/useTerrain', async (orig) => ({ ...(await orig<typeof import('../../store/useTerrain')>()), developOffered: (k: string | null) => k === 'k', surveyTarget: () => 'k' }))

// A window that hears events (followFinger, terrainKeys' blur), with the timers TERRAIN's screen uses.
const win = Object.assign(new EventTarget(), { setInterval, clearInterval, setTimeout, clearTimeout })
;(globalThis as { window?: unknown }).window = win
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { DEVELOP_HOLD_MS, SURVEY_HOLD_MS, cancelSurveyHold, flashSurvey, startSurveyHold, switchSurveyHold, useSurveyHold } from '../surveyHold'
import { DEVELOP_BLUE, HOLD_ACTIONS } from '../holdProgress'
import { FINGER_DEPTH, FINGER_SLOP, TerrainView, developHere, fingerZone, followFinger, holdSurvey, stopFinger, terrainKeys } from '../TerrainView'
import { useTutorial } from '../../store/useTutorial'
import { GLOW_BRIGHT_COLOUR, GLOW_BRIGHT_FACE, GLOW_BRIGHT_MS, GLOW_COLOUR, GLOW_FLASH_FACE, glowColour, glowLook, type GlowLook } from '../surveyGlow'
import { PLOT_OUTLINES_MAX, plotsToOutline } from '../plotOutline'
import { FACE_GLOW_BASE, FACE_GLOW_EDGE, makePlotFaces, makePlotOutlines, plotHere } from '../../scene/PlotOutline'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { emptyInventory } from '../../lib/terrain/terrainDb'

afterEach(() => {
  vi.useRealTimers()
  stopFinger()
  cancelSurveyHold()
  useSurveyHold.setState({ flash: null })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useCyberspace.setState({ walking: false })
  useTutorial.setState({ active: false })
})

describe('the hold: survey, slide up to DEVELOP, slide down, release', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('slides up: DEVELOP is held, its timer restarted at 10 s, and only DEVELOP runs when it completes', () => {
    const survey = vi.fn(), develop = vi.fn()
    startSurveyHold(survey, 0, 'k', develop)
    expect(useSurveyHold.getState()).toMatchObject({ since: 0, key: 'k', mode: 'survey', offer: true, ms: SURVEY_HOLD_MS })
    vi.advanceTimersByTime(3000)
    expect(switchSurveyHold('develop', 3000)).toBe(true)
    expect(useSurveyHold.getState()).toMatchObject({ since: 3000, mode: 'develop', ms: DEVELOP_HOLD_MS })
    // Past SURVEY's 5 seconds from the start, and past 5 from the switch: nothing yet.
    vi.advanceTimersByTime(5000)
    expect(survey).not.toHaveBeenCalled()
    expect(develop).not.toHaveBeenCalled()
    vi.advanceTimersByTime(DEVELOP_HOLD_MS - 5000 - 1)
    expect(develop).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(develop).toHaveBeenCalledWith('k')
    expect(survey).not.toHaveBeenCalled()
    expect(useSurveyHold.getState()).toMatchObject({ since: null, key: null, mode: 'survey', offer: false })
  })

  it('slides back down: SURVEY again, restarted at 5 s; switching to what is held already changes nothing', () => {
    const survey = vi.fn(), develop = vi.fn()
    startSurveyHold(survey, 0, 'k', develop)
    expect(switchSurveyHold('survey', 100)).toBe(false)
    switchSurveyHold('develop', 1000)
    vi.advanceTimersByTime(9000)
    expect(switchSurveyHold('develop', 9000)).toBe(false)
    expect(switchSurveyHold('survey', 9000)).toBe(true)
    expect(useSurveyHold.getState()).toMatchObject({ since: 9000, mode: 'survey', ms: SURVEY_HOLD_MS })
    vi.advanceTimersByTime(SURVEY_HOLD_MS - 1)
    expect(survey).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(survey).toHaveBeenCalledWith('k')
    expect(develop).not.toHaveBeenCalled()
  })

  it('released before the end: nothing is surveyed or developed, in either mode', () => {
    const survey = vi.fn(), develop = vi.fn()
    startSurveyHold(survey, 0, 'k', develop)
    switchSurveyHold('develop', 0)
    vi.advanceTimersByTime(9999)
    cancelSurveyHold()
    vi.advanceTimersByTime(20_000)
    expect(survey).not.toHaveBeenCalled()
    expect(develop).not.toHaveBeenCalled()
    expect(useSurveyHold.getState().since).toBeNull()
    expect(switchSurveyHold('develop')).toBe(false)
  })

  it('DEVELOP is never reachable where it is not offered (no develop action, or no chunk)', () => {
    const survey = vi.fn()
    startSurveyHold(survey, 0, 'k')
    expect(useSurveyHold.getState().offer).toBe(false)
    expect(switchSurveyHold('develop', 10)).toBe(false)
    cancelSurveyHold()
    startSurveyHold(survey, 0, null, vi.fn())
    expect(useSurveyHold.getState().offer).toBe(false)
    expect(switchSurveyHold('develop', 10)).toBe(false)
  })
})

describe('where the finger is', () => {
  // SURVEY under DEVELOP, as the tools sit: DEVELOP in SMASH's place (54 tall), a 4 pixel gap, SURVEY (38 tall).
  const develop = { left: 100, right: 186, top: 600, bottom: 654 }
  const survey = { left: 100, right: 186, top: 658, bottom: 696 }

  it('DEVELOP only once the finger is well inside it (30% of its height past its edge); back to SURVEY only once as far inside SURVEY; between, the hold stays', () => {
    const into = develop.bottom - FINGER_DEPTH * 54
    expect(FINGER_DEPTH).toBe(0.3)
    // From SURVEY: just over the edge, and the gap, keep SURVEY; well inside DEVELOP switches.
    expect(fingerZone(140, 650, survey, develop, 'survey')).toBe('survey')
    expect(fingerZone(140, 656, survey, develop, 'survey')).toBe('survey')
    expect(fingerZone(140, into + 0.5, survey, develop, 'survey')).toBe('survey')
    expect(fingerZone(140, into, survey, develop, 'survey')).toBe('develop')
    expect(fingerZone(140, 610, survey, develop, 'survey')).toBe('develop')
    // From DEVELOP: back over the gap and SURVEY's top keeps DEVELOP; well inside SURVEY goes back.
    const back = survey.top + FINGER_DEPTH * 38
    expect(fingerZone(140, 660, survey, develop, 'develop')).toBe('develop')
    expect(fingerZone(140, back - 0.5, survey, develop, 'develop')).toBe('develop')
    expect(fingerZone(140, back, survey, develop, 'develop')).toBe('survey')
    // Off both is off.
    expect(fingerZone(140, 600 - FINGER_SLOP - 1, survey, develop, 'develop')).toBe('off')
    expect(fingerZone(186 + FINGER_SLOP + 1, 620, survey, develop)).toBe('off')
    expect(fingerZone(186 + FINGER_SLOP, 620, survey, develop)).toBe('develop')
    expect(fingerZone(140, 696 + FINGER_SLOP + 1, survey, develop)).toBe('off')
  })

  it('without DEVELOP, only SURVEY (and a little round it)', () => {
    expect(fingerZone(140, 680, survey, null)).toBe('survey')
    expect(fingerZone(140, 620, survey, null)).toBe('off')
  })

  it('followed over the window: up onto DEVELOP (10 s), back down (5 s), off both cancels; lifted, it ends', () => {
    const rect = (r: typeof survey) => ({ getBoundingClientRect: () => r })
    ;(globalThis as { document?: unknown }).document = { querySelector: (sel: string) => (sel === '.terrain-act--develop' ? rect(develop) : null) }
    try {
      const move = (x: number, y: number, id = 7): void => { win.dispatchEvent(Object.assign(new Event('pointermove'), { pointerId: id, clientX: x, clientY: y })) }
      const done = vi.fn(), dev = vi.fn()
      startSurveyHold(done, performance.now(), 'k', dev)
      followFinger(7, rect(survey) as unknown as HTMLElement)
      move(140, 620)
      expect(useSurveyHold.getState().mode).toBe('develop')
      expect(useSurveyHold.getState().ms).toBe(DEVELOP_HOLD_MS)
      // Another finger moving changes nothing.
      move(140, 680, 8)
      expect(useSurveyHold.getState().mode).toBe('develop')
      // Back over the gap: still DEVELOP (hysteresis); well into SURVEY: SURVEY.
      move(140, 657)
      expect(useSurveyHold.getState().mode).toBe('develop')
      move(140, 680)
      expect(useSurveyHold.getState().mode).toBe('survey')
      expect(useSurveyHold.getState().ms).toBe(SURVEY_HOLD_MS)
      move(400, 300)
      expect(useSurveyHold.getState().since).toBeNull()
      // Lifted: the hold ends, cancelled before its end.
      startSurveyHold(done, performance.now(), 'k', dev)
      followFinger(7, rect(survey) as unknown as HTMLElement)
      move(140, 620)
      win.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 7 }))
      expect(useSurveyHold.getState().since).toBeNull()
      expect(done).not.toHaveBeenCalled()
      expect(dev).not.toHaveBeenCalled()
    } finally {
      delete (globalThis as { document?: unknown }).document
    }
  })
})

describe('on screen', () => {
  const find = (m: Mounted, cls: string): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes(cls))
  const ring = (m: Mounted): Host | undefined => find(m, 'hold-ring')

  it('SMASH fades and DEVELOP rises only while a hold it is offered on runs; pressed, the ring is DEVELOP\'s: blue, 10 s', async () => {
    useCyberspace.setState({ walking: true })
    useTerrain.setState({ active: true, loading: false, sheet: false, inventory: emptyInventory() })
    const m = await mount(createElement(TerrainView))
    try {
      const smashSlot = (): Host => find(m, 'terrain-tools__slot--smash')!
      expect(find(m, 'terrain-act--develop')).toBeUndefined()
      expect(smashSlot().props.className).toBe('terrain-tools__slot terrain-tools__slot--smash')
      // A survey hold with no DEVELOP offered: SMASH stays.
      startSurveyHold(() => {}, performance.now(), 'k')
      await settled()
      expect(find(m, 'terrain-act--develop')).toBeUndefined()
      expect(smashSlot().props.className).not.toContain('is-developing')
      cancelSurveyHold()
      // Offered: SMASH fades (its slot kept), DEVELOP rises into it.
      startSurveyHold(() => {}, performance.now(), 'k', () => {})
      await settled()
      expect(smashSlot().props.className).toContain('is-developing')
      const smash = find(m, 'terrain-act--smash')!
      expect(smash.props['aria-hidden']).toBe(true)
      const dev = (): Host => find(m, 'terrain-act--develop')!
      expect(textOf(dev())).toContain('DEVELOP')
      expect(String(dev().props.className)).not.toContain('is-active')
      expect(ring(m)!.props['data-hold']).toBe('survey')
      expect(textOf(ring(m)!)).toBe(`SURVEY${SURVEY_HOLD_MS / 1000}s`)
      // Its Shift hint is the desktop's only.
      expect(m.all().some((h) => h.type === 'kbd' && String(h.props.className).includes('terrain-key--desktop'))).toBe(true)
      // Pressed: DEVELOP is held, the ring DEVELOP's, in a plot's blue, 10 seconds.
      ;(dev().props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 3, currentTarget: { releasePointerCapture() {} } })
      await settled()
      expect(String(dev().props.className)).toContain('is-active')
      expect(textOf(dev())).toContain('Developing')
      const r = ring(m)!
      expect(r.props['data-hold']).toBe('develop')
      expect((r.props.style as Record<string, string>)['--hold-colour']).toBe(DEVELOP_BLUE)
      expect(textOf(r)).toBe(`DEVELOP${DEVELOP_HOLD_MS / 1000}s`)
      // SURVEY is not the one held now.
      expect(String(find(m, 'terrain-act--survey')?.props.className ?? '')).not.toContain('is-holding')
      cancelSurveyHold()
      await settled()
      expect(find(m, 'terrain-act--develop')).toBeUndefined()
      expect(smashSlot().props.className).not.toContain('is-developing')
      expect(HOLD_ACTIONS.develop).toEqual({ id: 'develop', label: 'DEVELOP', colour: DEVELOP_BLUE })
    } finally {
      await m.unmount()
    }
  })

  it('keys: G held, Shift switches to DEVELOP while it is down and back on its release; Shift alone does nothing', () => {
    const keys = new EventTarget()
    const stop = terrainKeys(keys)
    const key = (type: 'keydown' | 'keyup', code: string): void => { keys.dispatchEvent(Object.assign(new Event(type), { code, repeat: false, metaKey: false, ctrlKey: false, altKey: false })) }
    try {
      key('keydown', 'ShiftLeft')
      expect(useSurveyHold.getState().since).toBeNull()
      startSurveyHold(() => {}, performance.now(), 'k', () => {})
      key('keydown', 'ShiftLeft')
      expect(useSurveyHold.getState().mode).toBe('develop')
      key('keyup', 'ShiftLeft')
      expect(useSurveyHold.getState().mode).toBe('survey')
      key('keydown', 'ShiftRight')
      expect(useSurveyHold.getState().mode).toBe('develop')
      key('keyup', 'KeyG')
      expect(useSurveyHold.getState().since).toBeNull()
    } finally {
      stop()
    }
  })
})

describe('never during a tour run', () => {
  const find = (m: Mounted, cls: string): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes(cls))

  it('a SURVEY hold during the tour offers no DEVELOP: no button, SMASH stays, Shift does nothing', async () => {
    expect(developHere('k')).toBe(true)
    holdSurvey()
    expect(useSurveyHold.getState().offer).toBe(true)
    cancelSurveyHold()
    useTutorial.setState({ active: true })
    expect(developHere('k')).toBe(false)
    holdSurvey()
    expect(useSurveyHold.getState()).toMatchObject({ key: 'k', offer: false })
    cancelSurveyHold()
    // Even a hold that was offered DEVELOP before the tour began shows none while it runs.
    useCyberspace.setState({ walking: true })
    useTerrain.setState({ active: true, loading: false, sheet: false, inventory: emptyInventory() })
    const m = await mount(createElement(TerrainView))
    const keys = new EventTarget()
    const stop = terrainKeys(keys)
    try {
      startSurveyHold(() => {}, performance.now(), 'k', () => {})
      await settled()
      expect(find(m, 'terrain-act--develop')).toBeUndefined()
      expect(String(find(m, 'terrain-tools__slot--smash')!.props.className)).not.toContain('is-developing')
      keys.dispatchEvent(Object.assign(new Event('keydown'), { code: 'ShiftLeft', repeat: false, metaKey: false, ctrlKey: false, altKey: false }))
      expect(useSurveyHold.getState().mode).toBe('survey')
    } finally {
      stop()
      await m.unmount()
    }
  })
})

describe('the flash and the outline', () => {
  it('a develop\'s flash is the bright one: longer, brighter faces, a pale bright blue; DEVELOP held glows blue', () => {
    flashSurvey('k', 1000, true)
    const hold = { ...useSurveyHold.getState() }
    expect(hold.flash).toEqual({ key: 'k', at: 1000, bright: true })
    const out: GlowLook = { key: null, edge: 0, face: 0, halo: 0 }
    expect(glowLook(out, hold, 1000, 0, false)).toMatchObject({ key: 'k', edge: 1, face: GLOW_BRIGHT_FACE, halo: 1 })
    expect(GLOW_BRIGHT_FACE).toBeGreaterThan(GLOW_FLASH_FACE)
    expect(glowLook(out, hold, 1000 + GLOW_BRIGHT_MS * 0.9, 0, false).key).toBe('k')
    expect(glowLook(out, hold, 1000 + GLOW_BRIGHT_MS + 1, 0, false).key).toBeNull()
    expect(glowColour(hold)).toBe(GLOW_BRIGHT_COLOUR)
    // A survey's flash stays mint and short.
    flashSurvey('k', 1000)
    expect(glowColour(useSurveyHold.getState())).toBe(GLOW_COLOUR)
    expect(glowLook(out, useSurveyHold.getState(), 1000, 0, false).face).toBe(GLOW_FLASH_FACE)
    // Held: mint for SURVEY, blue for DEVELOP.
    expect(glowColour({ since: 0, key: 'k', flash: null, mode: 'survey' })).toBe(GLOW_COLOUR)
    expect(glowColour({ since: 0, key: 'k', flash: null, mode: 'develop' })).toBe(DEVELOP_BLUE)
    // Reduced motion: no flash.
    flashSurvey('k', 1000, true)
    expect(glowLook(out, useSurveyHold.getState(), 1000, 0, true).key).toBeNull()
  })

  it('the plots outlined: every drawn chunk on open ground, nearest first, at most 27; a surveyed or undrawn one never', () => {
    const slots = [
      { key: 'far', off: [3, 0, 0] as const, blocks: {} },
      { key: 'near', off: [1, 0, 0] as const, blocks: {} },
      { key: 'rock', off: [0, 0, 0] as const, blocks: {} },
      { key: 'undrawn', off: [0, 1, 0] as const, blocks: null },
    ]
    const base = (k: string) => (k === 'rock' ? 3 : k === 'none' ? null : 0)
    expect(plotsToOutline(slots, base, [0, 0, 0]).map((s) => s.key)).toEqual(['near', 'far'])
    const many = Array.from({ length: 40 }, (_, i) => ({ key: `p${i}`, off: [i, 0, 0] as const, blocks: {} }))
    const got = plotsToOutline(many, () => 0, [0, 0, 0])
    expect(got).toHaveLength(PLOT_OUTLINES_MAX)
    expect(got[0].key).toBe('p0')
  })

  it('from inside a plot: its faces glow softly at their borders and are clear in their middle, in a plot\'s blue', () => {
    const f = makePlotFaces()
    expect(f.material.uniforms.uEdge.value).toBe(FACE_GLOW_EDGE)
    expect(`#${f.material.uniforms.uColor.value.getHexString()}`).toBe(DEVELOP_BLUE)
    expect(f.material.depthWrite).toBe(false)
    expect(f.material.transparent).toBe(true)
    // The glow at a face's edge, a few blocks in, and its middle (the shader's own falloff).
    const u = f.material.uniforms
    const a = (e: number): number => u.uBase.value + FACE_GLOW_EDGE * Math.exp(-e * u.uFalloff.value)
    expect(a(0)).toBeCloseTo(FACE_GLOW_BASE + FACE_GLOW_EDGE)
    expect(a(4 / 32)).toBeLessThan(FACE_GLOW_BASE + FACE_GLOW_EDGE * 0.4)
    // A wall's middle keeps only the faint tint, so a wall reads as the plot's from the middle too; one near you glows more.
    expect(a(0.5)).toBeCloseTo(FACE_GLOW_BASE, 2)
    expect(FACE_GLOW_BASE).toBeGreaterThan(0)
    expect(u.uNear.value).toBeGreaterThan(FACE_GLOW_BASE)
    expect(plotHere([1, 0, 0], [1, 0, 0])).toBe(true)
    expect(plotHere([1, 0, 0], [0, 0, 0])).toBe(false)
    f.geometry.dispose(); f.material.dispose()
  })

  it('the outline: one shared geometry and one blue material for a pool of 27 lines, hidden until a plot needs one, never taking a tap', () => {
    const pool = makePlotOutlines()
    expect(pool.lines).toHaveLength(PLOT_OUTLINES_MAX)
    expect(pool.lines.every((l) => l.geometry === pool.geometry && l.material === pool.material && !l.visible)).toBe(true)
    expect(`#${pool.material.color.getHexString()}`).toBe(DEVELOP_BLUE)
    const hits: unknown[] = []
    pool.lines[0].raycast({} as never, hits as never)
    expect(hits).toHaveLength(0)
    pool.geometry.dispose(); pool.material.dispose()
  })
})
