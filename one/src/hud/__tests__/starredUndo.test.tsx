/**
 * starredUndo.test.tsx - removing a starred place offers UNDO everywhere it can be removed (review of #1095), as SAVED's
 * PLACES rows already do: the POSITION panel's STARRED PLACES ×, and a scene star's card's UNSTAR.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// ConfirmModal portals into document.body: rendered in place here, as the other modal tests do.
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (el: unknown) => el }))

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }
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
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { StarredPlaces } from '../StarredPlaces'
import { StarredPlaceCard } from '../StarredPlaceCard'
import { useStarred } from '../../store/useStarred'
import type { StarSpot } from '../../lib/starred'

const spot = (x: bigint): StarSpot => ({ position: { x, y: 2n, z: 3n }, plane: 0, label: `${x}, 2, 3`, input: `${x}, 2, 3` })
const byLabel = (m: Mounted, re: RegExp): Host | undefined => m.all().find((h) => h.type === 'button' && re.test(String(h.props['aria-label'] ?? '')))
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 10))
const words = (m: Mounted): string => m.all().map((h) => textOf(h)).join(' ')

beforeEach(() => {
  useStarred.setState({ places: [], removed: null, selected: null })
  useStarred.getState().add(spot(6n))
  useStarred.getState().add(spot(7n))
})
afterEach(() => { useStarred.setState({ places: [], removed: null, selected: null }) })

describe('UNDO after removing a starred place', () => {
  it('the POSITION panel\'s ×: the row says Removed with UNDO in its place, and UNDO puts it back', async () => {
    const m = await mount(createElement(StarredPlaces, { onGo: () => {} }))
    try {
      ;(byLabel(m, /^Remove 6, 2, 3 from Starred Places$/)!.props.onClick as () => void)()
      await settle()
      expect(useStarred.getState().places.map((p) => p.input)).toEqual(['7, 2, 3'])
      expect(words(m)).toContain('Removed 6, 2, 3')
      ;(byLabel(m, /^Undo: put 6, 2, 3 back$/)!.props.onClick as () => void)()
      await settle()
      expect(useStarred.getState().places.map((p) => p.input).sort()).toEqual(['6, 2, 3', '7, 2, 3'])
      expect(byLabel(m, /^Undo:/)).toBeUndefined()
    } finally {
      await m.unmount()
    }
  })

  it('a scene star\'s card: UNSTAR leaves the card saying Removed, with UNDO and CLOSE; UNDO puts it back', async () => {
    useStarred.getState().select({ input: '6, 2, 3', plane: 0 })
    const m = await mount(createElement(StarredPlaceCard))
    try {
      await m.press('UNSTAR')
      expect(useStarred.getState().places.map((p) => p.input)).toEqual(['7, 2, 3'])
      expect(words(m)).toContain('Removed from your Starred Places.')
      await m.press('UNDO')
      expect(useStarred.getState().places.map((p) => p.input).sort()).toEqual(['6, 2, 3', '7, 2, 3'])
      expect(words(m)).not.toContain('Removed from your Starred Places.')
    } finally {
      await m.unmount()
    }
  })

  it('the card\'s CLOSE keeps the removal; UNDO stays offered in the lists until its time is up', async () => {
    useStarred.getState().select({ input: '6, 2, 3', plane: 0 })
    const m = await mount(createElement(StarredPlaceCard))
    try {
      await m.press('UNSTAR')
      await m.press('CLOSE')
      expect(words(m)).not.toContain('Removed from your Starred Places.')
      expect(useStarred.getState().places.map((p) => p.input)).toEqual(['7, 2, 3'])
      expect(useStarred.getState().removed?.place.input).toBe('6, 2, 3')
    } finally {
      await m.unmount()
    }
  })
})
