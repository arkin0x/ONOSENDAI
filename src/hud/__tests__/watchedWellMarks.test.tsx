/**
 * watchedWellMarks.test.tsx - the marks over the wild wells you watch (hud/WatchedWellMarks.tsx): a binoculars and the
 * well's code over each watched well the scene draws, none over any other; just over the core, faded near the reticle,
 * never under MARK_FAR_SHOW for distance, gone behind you or out of sight; drawn on the page, never in the scene, so no mirror reflects it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(), publish: vi.fn(), query: vi.fn(async () => []), relaySet: () => [] }))

import { readFileSync, readdirSync } from 'node:fs'
import { createElement } from 'react'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { MARK_CLEAR_FROM_PX, MARK_CLEAR_TO_PX, MARK_FAR_SHOW, MARK_LIFT_PX, WatchedWellMarks, markPlace } from '../WatchedWellMarks'
import { useCyberspace } from '../../store/useCyberspace'
import { useWildWells } from '../../store/useWildWells'
import { useWildWatch } from '../../store/wildWatch'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { wildCode } from '../../lib/wildWells/wellCode'
import { TIERS, wellOf, recentred, T0_MS, type WildWell } from '../../lib/wildWells/wildWells'

function twoWells(): [WildWell, WildWell] {
  const out: WildWell[] = []
  const t = BigInt(TIERS[0].n)
  for (let i = 0; out.length < 2 && i < 200000; i++) {
    const w = wellOf(0, (510_000n + BigInt(i)) << t, 93n << t, (720_000n + BigInt(i % 13)) << t, 0)
    if (w && wildCode(w.id) !== wildCode(out[0]?.id ?? '')) out.push(w)
  }
  return [out[0], out[1]]
}
const [a, b] = twoWells()
const me = (): string => useCyberspace.getState().identity.pubkey
const planeWas = useCyberspace.getState().anchorPlane
const watch = (owner: string, ...ids: string[]): void => useWildWatch.setState({ owner, record: { v: 1, watched: Object.fromEntries(ids.map((id) => [id, { at: 1, block: 1, name: 'v1' as const }])) } })
const marks = (m: { all: () => Host[] }): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes('wellmark'))

beforeEach(() => {
  setWildWellsSwitchForTest(true)
  useCyberspace.setState({ anchorPlane: 0 })
  useWildWells.setState({ wells: [a, b] })
})
afterEach(() => {
  setWildWellsSwitchForTest(null)
  useWildWells.setState({ wells: [] })
  useWildWatch.setState({ owner: '', record: { v: 1, watched: {} } })
  useCyberspace.setState({ anchorPlane: planeWas })
})

describe('a mark over each wild well you watch, and no other', () => {
  it('the watched well has its binoculars and code; the one beside it, not watched, has none', async () => {
    watch(me(), a.id)
    const m = await mount(createElement(WatchedWellMarks))
    const got = marks(m)
    expect(got.map((h) => h.props['data-well'])).toEqual([a.id])
    expect(textOf(got[0])).toBe(wildCode(a.id))
    expect(m.all().some((h) => String(h.props.className ?? '').includes('lucide-binoculars'))).toBe(true)
    await m.unmount()
  })

  it('both watched, both marked; none watched, nothing at all', async () => {
    watch(me(), a.id, b.id)
    const m = await mount(createElement(WatchedWellMarks))
    expect(marks(m).map((h) => h.props['data-well'])).toEqual([a.id, b.id])
    await m.unmount()
    watch(me())
    const n = await mount(createElement(WatchedWellMarks))
    expect(n.all().length).toBe(0)
    await n.unmount()
  })

  it('a nearer copy of a watched well is marked once, as its well', async () => {
    useWildWells.setState({ wells: [recentred(a, 10n ** 12n, 10n ** 12n, 10n ** 12n, T0_MS), b] })
    watch(me(), a.id)
    const m = await mount(createElement(WatchedWellMarks))
    expect(marks(m).map((h) => h.props['data-well'])).toEqual([a.id])
    await m.unmount()
  })

  it('another identity\'s watches, another plane, or wild wells off: no marks', async () => {
    watch('someone-else', a.id)
    const m1 = await mount(createElement(WatchedWellMarks))
    expect(marks(m1).length).toBe(0)
    await m1.unmount()
    watch(me(), a.id)
    useCyberspace.setState({ anchorPlane: 1 })
    const m2 = await mount(createElement(WatchedWellMarks))
    expect(marks(m2).length).toBe(0)
    await m2.unmount()
    useCyberspace.setState({ anchorPlane: 0 })
    setWildWellsSwitchForTest(false)
    const m3 = await mount(createElement(WatchedWellMarks))
    expect(marks(m3).length).toBe(0)
    await m3.unmount()
  })
})

describe('a shown mark keeps showing as the wells round you change', () => {
  it('a new list of the same wells (crossing into a new region) never starts its fade again', async () => {
    const was = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame }
    const started: number[] = [], stopped: number[] = []
    let n = 0
    globalThis.requestAnimationFrame = ((): number => { started.push(++n); return n }) as typeof requestAnimationFrame
    globalThis.cancelAnimationFrame = ((id: number): void => { stopped.push(id) }) as typeof cancelAnimationFrame
    try {
      watch(me(), a.id)
      const m = await mount(createElement(WatchedWellMarks))
      expect(started.length).toBe(1)
      useWildWells.setState({ wells: [a, b] })
      await new Promise((r) => setTimeout(r, 20))
      expect(stopped).toEqual([])
      expect(started.length).toBe(1)
      // A well you watch coming into the list does start it afresh, for the new mark.
      watch(me(), a.id, b.id)
      await new Promise((r) => setTimeout(r, 20))
      expect(stopped).toEqual([1])
      await m.unmount()
    } finally {
      globalThis.requestAnimationFrame = was.raf
      globalThis.cancelAnimationFrame = was.caf
    }
  })
})

describe('where a mark goes and how much it shows', () => {
  const W = 400, H = 800
  it('just over its core\'s top edge, the same size however far', () => {
    const p = markPlace({ x: 0.25, y: 0.75, r: 0.05, seen: 1 }, W, H)
    expect(p.x).toBe(100)
    expect(p.y).toBe(0.25 * H - 0.05 * H - MARK_LIFT_PX)
    expect(p.show).toBe(1)
  })

  it('out of sight or behind you: not shown', () => {
    expect(markPlace({ x: 0.25, y: 0.75, r: 0.05, seen: 0 }, W, H).show).toBe(0)
    expect(markPlace(undefined, W, H).show).toBe(0)
  })

  it('far but in sight: never fainter than MARK_FAR_SHOW, so a saved well stays easy to spot', () => {
    expect(MARK_FAR_SHOW).toBe(0.7)
    for (const seen of [0.003, 0.05, 0.2, 0.4]) {
      expect(markPlace({ x: 0.25, y: 0.75, r: 0.05, seen }, W, H).show).toBeCloseTo(MARK_FAR_SHOW)
    }
    expect(markPlace({ x: 0.25, y: 0.75, r: 0.05, seen: 0.6 }, W, H).show).toBeCloseTo(0.9)
  })

  it('far and near the reticle: the reticle still clears it', () => {
    const p = markPlace({ x: 0.5, y: 0.5 - MARK_LIFT_PX / H, r: 0, seen: 0.05 }, W, H)
    expect(p.show).toBeCloseTo(0, 9)
  })

  it('gone over the reticle, fading in away from it, whole past it', () => {
    // A mark whose place is the screen's middle.
    const at = (dy: number): number => markPlace({ x: 0.5, y: 0.5 - (MARK_LIFT_PX + dy) / H, r: 0, seen: 1 }, W, H).show
    expect(at(0)).toBeCloseTo(0, 9)
    expect(at(MARK_CLEAR_FROM_PX)).toBeCloseTo(0, 9)
    expect(at((MARK_CLEAR_FROM_PX + MARK_CLEAR_TO_PX) / 2)).toBeCloseTo(0.5)
    expect(at(MARK_CLEAR_TO_PX + 1)).toBe(1)
  })
})

describe('drawn on the page, never in the scene', () => {
  it('no scene file draws it, so no well mirror reflects it; the scene only says where wells are', () => {
    const dir = new URL('../../scene/', import.meta.url)
    for (const f of readdirSync(dir).filter((n) => /\.tsx?$/.test(n))) {
      expect(readFileSync(new URL(f, dir), 'utf8')).not.toMatch(/import [^\n]*WatchedWellMarks|<WatchedWellMarks/)
    }
    const src = readFileSync(new URL('../WatchedWellMarks.tsx', import.meta.url), 'utf8')
    expect(src).not.toMatch(/@react-three|from 'three'/)
  })

  it('a thin white mark, the same size at any distance, under the panels', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.wellmarks \{ position: absolute; inset: 0; pointer-events: none; z-index: 0;/)
    expect(css).toMatch(/\.wellmark \{[^}]*color: #fff; font-size: 10px;/)
  })
})
