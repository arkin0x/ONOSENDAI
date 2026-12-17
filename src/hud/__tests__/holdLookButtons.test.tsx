/**
 * holdLookButtons.test.tsx - TERRAIN's SMASH (LAUNCH with the swarm pod: the
 * same button and hold) and SURVEY buttons with a finger (owner, 2026-12-17;
 * terrain/holdLook.ts): the press starts the hold as before and the button
 * captures the finger; sliding off no longer lets go, the lift and a
 * pointercancel do. With a mouse, both are as they were: the capture let go
 * of, and sliding off cancels.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
const smashRun = vi.hoisted(() => ({ holdSmash: vi.fn(), cancelSmashHold: vi.fn() }))
vi.mock('../../lib/blueprint/smashRun', async (orig) => ({ ...(await orig<object>()), ...smashRun }))

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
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
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { TerrainView } from '../../terrain/TerrainView'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { emptyInventory, withCompiler } from '../../lib/terrain/terrainDb'
import { cancelSurveyHold, useSurveyHold } from '../../terrain/surveyHold'
import { forgetHoldLooks, holdLookHeld } from '../../terrain/holdLook'

const byClass = (m: Mounted, c: string): Host => {
  const h = m.all().find((x) => x.type === 'button' && String(x.props.className ?? '').includes(c))
  if (!h) throw new Error(`no ${c}`)
  return h
}
type Handler = (e: unknown) => void
const on = (h: Host, name: string): Handler => h.props[name] as Handler

function press(pointerType: 'touch' | 'mouse', id = 7) {
  const target = {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
    contains: () => false,
    getBoundingClientRect: () => ({ left: 0, right: 86, top: 0, bottom: 38 }),
  }
  return { pointerId: id, pointerType, clientX: 40, clientY: 20, button: 0, currentTarget: target, preventDefault: () => {}, stopPropagation: () => {}, target }
}

async function terrain(): Promise<Mounted> {
  useCyberspace.setState({ walking: true })
  useTerrain.setState({ active: true, loading: false, sheet: false, inventory: { ...withCompiler(emptyInventory(), 'granted'), slot: 0 } })
  return mount(createElement(TerrainView))
}

afterEach(() => {
  forgetHoldLooks()
  cancelSurveyHold()
  smashRun.holdSmash.mockClear()
  smashRun.cancelSmashHold.mockClear()
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useCyberspace.setState({ walking: false })
})

describe('SMASH (and LAUNCH, its own hold) with a finger', () => {
  it('the press starts the hold and captures the finger; sliding off does not cancel; the lift does', async () => {
    const m = await terrain()
    try {
      const e = press('touch')
      on(byClass(m, 'terrain-act--smash'), 'onPointerDown')(e)
      expect(smashRun.holdSmash).toHaveBeenCalledTimes(1)
      expect(e.currentTarget.releasePointerCapture).not.toHaveBeenCalled()
      expect(e.currentTarget.setPointerCapture).toHaveBeenCalledWith(7)
      expect(holdLookHeld(7)).toBe(true)
      on(byClass(m, 'terrain-act--smash'), 'onPointerLeave')(e)
      expect(smashRun.cancelSmashHold).not.toHaveBeenCalled()
      on(byClass(m, 'terrain-act--smash'), 'onPointerUp')(e)
      expect(smashRun.cancelSmashHold).toHaveBeenCalled()
    } finally {
      await m.unmount()
    }
  })

  it('a pointercancel ends the hold', async () => {
    const m = await terrain()
    try {
      const e = press('touch')
      on(byClass(m, 'terrain-act--smash'), 'onPointerDown')(e)
      on(byClass(m, 'terrain-act--smash'), 'onPointerCancel')(e)
      expect(smashRun.cancelSmashHold).toHaveBeenCalled()
    } finally {
      await m.unmount()
    }
  })

  it('with a mouse, as before: the capture let go of, and sliding off cancels', async () => {
    const m = await terrain()
    try {
      const e = press('mouse')
      on(byClass(m, 'terrain-act--smash'), 'onPointerDown')(e)
      expect(smashRun.holdSmash).toHaveBeenCalledTimes(1)
      expect(e.currentTarget.releasePointerCapture).toHaveBeenCalledWith(7)
      expect(e.currentTarget.setPointerCapture).not.toHaveBeenCalled()
      expect(holdLookHeld(7)).toBe(false)
      on(byClass(m, 'terrain-act--smash'), 'onPointerLeave')(e)
      expect(smashRun.cancelSmashHold).toHaveBeenCalledTimes(1)
    } finally {
      await m.unmount()
    }
  })
})

describe('SURVEY with a finger', () => {
  it('sliding off does not cancel the hold; the lift does', async () => {
    // A hold under way: the button is up and reads Surveying.
    useSurveyHold.setState({ since: performance.now(), key: null, mode: 'survey', offer: false })
    const m = await terrain()
    try {
      const e = press('touch')
      on(byClass(m, 'terrain-act--survey'), 'onPointerDown')(e)
      expect(e.currentTarget.setPointerCapture).toHaveBeenCalledWith(7)
      on(byClass(m, 'terrain-act--survey'), 'onPointerLeave')(e)
      expect(useSurveyHold.getState().since).not.toBeNull()
      on(byClass(m, 'terrain-act--survey'), 'onPointerUp')(e)
      expect(useSurveyHold.getState().since).toBeNull()
    } finally {
      await m.unmount()
    }
  })

  it('with a mouse, sliding off cancels as before', async () => {
    useSurveyHold.setState({ since: performance.now(), key: null, mode: 'survey', offer: false })
    const m = await terrain()
    try {
      const e = press('mouse')
      on(byClass(m, 'terrain-act--survey'), 'onPointerDown')(e)
      expect(e.currentTarget.releasePointerCapture).toHaveBeenCalledWith(7)
      on(byClass(m, 'terrain-act--survey'), 'onPointerLeave')(e)
      expect(useSurveyHold.getState().since).toBeNull()
    } finally {
      await m.unmount()
    }
  })
})
