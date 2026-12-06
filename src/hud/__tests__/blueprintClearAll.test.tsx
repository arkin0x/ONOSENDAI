/**
 * blueprintClearAll.test.tsx - CLEAR ALL on the BLUEPRINT tool's compose grid
 * (owner, 2026-12-06: "the blueprint arrangement screen where you place your
 * blocks needs a clear all button"). It takes every block off the grid at
 * once, leaving it as erasing each by hand would, with no confirm; UNDO then
 * stands in its slot for six seconds (as the BLUEPRINTS list's DELETE) and
 * puts back the exact grid; after that it goes. Off while the grid is empty.
 * Composing places kinds without spending them, so no count of blocks held
 * moves either way: the palette is the same before, during and after.
 * Mounted with no DOM; nothing here reaches a relay.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../modalStack', () => ({ useModalStack: () => {}, Stacked: ({ children }: { children: ReactNode }) => children, leaveModals: () => {} }))
vi.mock('../ItemThumb', async () => {
  const { createElement: h } = await import('react')
  return { ItemThumb: () => h('i') }
})
vi.mock('../blueprint/BlueprintModel', async () => {
  const { createElement: h } = await import('react')
  return { BlueprintModel: () => h('i', { 'data-model': '' }) }
})
vi.mock('../blueprint/ExamineSheet', () => ({ ExamineSheet: () => null, constructionWords: () => '', materialsWords: () => '', prizeShort: () => '' }))

import { mount, textOf, type Host } from '../../test/elementRoot'
import { CLEAR_UNDO_MS, ClearAll } from '../blueprint/BlueprintTool'
import { useBlueprintTool } from '../../store/useBlueprintTool'
import { KINDS } from '../../lib/terrain/blocks'
import { MAX_SIDE } from '../../lib/blueprint/format'

const tool = useBlueprintTool.getState
const empty = (): Uint16Array => new Uint16Array(MAX_SIDE * MAX_SIDE * MAX_SIDE)
const placedCount = (): number => tool().cage.reduce((n, id) => n + (id ? 1 : 0), 0)
const kindsOnShow = (): number[] => KINDS.map((k) => k.id)

/** Places blocks of three kinds on three layers by tapping cells, as the grid does. Returns where they went. */
function placeSome(): Array<[number, number, number]> {
  const [a, b, c] = KINDS
  const taps: Array<[number, number, number, number]> = [[0, 0, 0, a.id], [3, 7, 0, b.id], [15, 15, 0, c.id], [4, 4, 2, a.id], [5, 4, 2, b.id], [9, 1, 11, c.id]]
  for (const [x, z, layer, brush] of taps) {
    tool().set({ layer, brush })
    tool().paint(x, z)
  }
  tool().set({ layer: 2, brush: a.id })
  return taps.map(([x, z, layer]) => [x, z, layer])
}

/** The slot's one button: CLEAR ALL or UNDO. */
function slot(m: Awaited<ReturnType<typeof mount>>): Host {
  const [b, more] = m.all().filter((h) => h.type === 'button')
  expect(more).toBeUndefined()
  return b
}

/** Let React's scheduled work run (its scheduler goes by setImmediate here, never the faked timers). */
async function flush(): Promise<void> {
  for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r))
}

beforeEach(() => {
  useBlueprintTool.setState({ cage: empty(), layer: 0, brush: 1, composing: true, arrangement: null, error: null })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('CLEAR ALL on the compose grid', () => {
  it('is there but off while nothing is placed', async () => {
    const m = await mount(createElement(ClearAll))
    const b = slot(m)
    expect(textOf(b)).toBe('CLEAR ALL')
    expect(b.props.disabled).toBe(true)
    await m.unmount()
  })

  it('takes every block off as erasing each by hand would, then UNDO puts back the exact grid', async () => {
    // By hand first: every placed block erased one tap at a time.
    const where = placeSome()
    const before = tool().cage.slice()
    const palette = kindsOnShow()
    for (const [x, z, layer] of where) { tool().set({ layer, brush: 0 }); tool().paint(x, z) }
    const byHand = tool().cage.slice()
    expect(byHand.every((id) => id === 0)).toBe(true)
    useBlueprintTool.setState({ cage: before.slice(), layer: 2, brush: KINDS[0].id })

    const m = await mount(createElement(ClearAll))
    expect(placedCount()).toBe(6)
    expect(slot(m).props.disabled).toBeFalsy()
    await m.press('CLEAR ALL')

    // Empty, the same as by hand; nothing to use; the palette (nothing is spent composing) as it was.
    expect(placedCount()).toBe(0)
    expect([...tool().cage]).toEqual([...byHand])
    expect(tool().takeCage({ lo: { x: 0n, y: 0n, z: 0n }, plane: 0 })).toBe('Place at least one block on the grid.')
    expect(kindsOnShow()).toEqual(palette)
    expect(tool().layer).toBe(2)
    expect(tool().brush).toBe(KINDS[0].id)

    // UNDO in the same slot, the same size (one class), and it brings back exactly what was there.
    const undo = slot(m)
    expect(textOf(undo)).toBe('UNDO')
    expect(String(undo.props.className)).toContain('bpt-clear')
    await m.press('UNDO')
    expect([...tool().cage]).toEqual([...before])
    expect(placedCount()).toBe(6)
    expect(tool().layer).toBe(2)
    const back = slot(m)
    expect(textOf(back)).toBe('CLEAR ALL')
    expect(back.props.disabled).toBeFalsy()
    await m.unmount()
  })

  it("lets UNDO go after six seconds, and the grid stays clear", async () => {
    placeSome()
    const m = await mount(createElement(ClearAll))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    ;(slot(m).props.onClick as () => void)()
    await flush()
    expect(textOf(slot(m))).toBe('UNDO')

    await vi.advanceTimersByTimeAsync(CLEAR_UNDO_MS - 1)
    await flush()
    expect(textOf(slot(m))).toBe('UNDO')

    await vi.advanceTimersByTimeAsync(1)
    await flush()
    const b = slot(m)
    expect(textOf(b)).toBe('CLEAR ALL')
    expect(b.props.disabled).toBe(true)
    expect(placedCount()).toBe(0)
    vi.useRealTimers()
    await m.unmount()
  })

  it('stays six seconds, as the BLUEPRINTS list DELETE UNDO', async () => {
    const { UNDO_MS } = await import('../blueprint/BlueprintsModal')
    expect(CLEAR_UNDO_MS).toBe(UNDO_MS)
  })
})
