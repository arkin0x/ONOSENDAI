/**
 * coverGuards.test.ts: the HUD a target marker on the screen's edge keeps
 * clear of (hooks/useCover guards) is measured only while a marker stands on
 * the edge (the 'guards' watch), never as part of BUILD's framing or the
 * chevrons' covers, and a guard out of sight but keeping its box (the
 * hidden compass, TERRAIN's hotbar folded with the pad) is left out.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})

import { readCovers, readGuards, registerCover, setCoverWatch } from '../useCover'

interface FakeEl { reads: number; seen: boolean; getBoundingClientRect: () => DOMRect; checkVisibility: () => boolean }

function el(box: { left: number; top: number; right: number; bottom: number }, seen = true): FakeEl {
  const e: FakeEl = {
    reads: 0,
    seen,
    getBoundingClientRect: () => { e.reads++; return { ...box, width: box.right - box.left, height: box.bottom - box.top, x: box.left, y: box.top, toJSON: () => ({}) } as DOMRect },
    checkVisibility: () => e.seen,
  }
  return e
}

const offs: Array<() => void> = []
afterEach(() => {
  for (const w of ['targets', 'guards', 'lens']) setCoverWatch(false, w)
  while (offs.length) offs.pop()!()
})

const reg = (e: FakeEl, guard: boolean, cover: boolean, markers = true): void => {
  offs.push(registerCover(e as unknown as HTMLElement, 'bottom', markers, guard, cover))
}

describe('the guards', () => {
  it('are not measured while the markers watch only for their covers', () => {
    const hotbar = el({ left: 8, top: 700, right: 367, bottom: 744 })
    reg(hotbar, true, false)
    setCoverWatch(true, 'targets')
    expect(hotbar.reads).toBe(0)
    expect(readGuards()).toEqual([])
  })

  it('are measured once a marker stands on the edge, and never become covers', () => {
    const hotbar = el({ left: 8, top: 700, right: 367, bottom: 744 })
    reg(hotbar, true, false)
    setCoverWatch(true, 'targets')
    setCoverWatch(true, 'guards')
    expect(hotbar.reads).toBeGreaterThan(0)
    expect(readGuards()).toEqual([{ left: 8, top: 700, right: 367, bottom: 744 }])
    expect(readCovers()).toEqual([])
  })

  it('do not pull in the covers only BUILD\'s framing uses', () => {
    const pad = el({ left: 230, top: 520, right: 375, bottom: 700 })
    // The pad: a cover for the framing, not for the chevrons, and a guard.
    reg(pad, true, true, false)
    setCoverWatch(true, 'targets')
    setCoverWatch(true, 'guards')
    expect(readGuards()).toHaveLength(1)
    expect(readCovers()).toEqual([])
  })

  it('leave out one that is out of sight but keeps its box', () => {
    const shown = el({ left: 280, top: 12, right: 365, bottom: 130 })
    const hidden = el({ left: 8, top: 700, right: 367, bottom: 744 }, false)
    reg(shown, true, false)
    reg(hidden, true, false)
    setCoverWatch(true, 'guards')
    expect(readGuards()).toEqual([{ left: 280, top: 12, right: 365, bottom: 130 }])
  })

  it('stop being measured when the edge is empty again', () => {
    const hotbar = el({ left: 8, top: 700, right: 367, bottom: 744 })
    reg(hotbar, true, false)
    setCoverWatch(true, 'guards')
    setCoverWatch(false, 'guards')
    const before = hotbar.reads
    setCoverWatch(true, 'targets')
    expect(hotbar.reads).toBe(before)
  })
})
