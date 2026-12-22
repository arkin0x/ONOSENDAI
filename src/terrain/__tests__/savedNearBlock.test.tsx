/**
 * savedNearBlock.test.tsx - "near block X" on a saved chunk's view (owner, 2026-12-21: 'when you examine a saved chunk,
 * we need to put "near block X" right below the "where it is" line. tapping that should open the hyperspace chip to that
 * block'; 2026-12-22, of the space beside the map: "can we move the block link thing here instead?"): the station
 * nearest the chunk, as the View panel's STATION finds it (hud/useNearStation.ts), over the big words there; a tap puts SAVED away and opens the chip on that block, the view left where it was, the chip open already
 * or not.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  const g = globalThis as Record<string, unknown>
  g.localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, length: 0 }
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../hud/useRideQuote', () => ({ useRideQuote: () => ({ status: 'hidden' }) }))
const line = vi.hoisted(() => ({ index: null as unknown }))
vi.mock('../../store/useHyperspace', async (o) => ({ ...(await o() as object), getStopIndex: () => line.index }))

import { createElement } from 'react'
import { xyzToCoord } from 'cyberspace-core'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { buildIndex } from '../../lib/hyperspace/station'
import type { Stop } from '../../lib/hyperspace/stops'
import { chunkKey } from '../../lib/terrain/coords'
import { resetStarredChunks, setStarredDeps, starChunk } from '../../store/starredChunks'
import { useHyperspace } from '../../store/useHyperspace'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useDemo } from '../../store/useDemo'
import { useRegion } from '../../store/useRegion'
import { useTutorial } from '../../store/useTutorial'
import { noHud } from '../../store/hudSwitches'
import { endMenuReveal, useMenuReveal } from '../../hud/noHud'
import { openBlockChip } from '../savedActs'
import { LineScrubber, openScrubberAt } from '../../hud/LineScrubber'
import { SavedChunks } from '../SavedChunks'
import { closeSavedChunks, openSavedChunks, useSavedChunksUi } from '../savedChunksUi'

const BASE = { x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n }
const KEY = chunkKey({ ...BASE, plane: 0 })
function port(height: number, x: bigint): Stop {
  const c = xyzToCoord(x, BASE.y, BASE.z, 1)
  return { height, kind: 'port', merkleRoot: c.toString(16).padStart(64, '0'), blockHash: 'cd'.repeat(32), coordExact: c, coordApprox: c }
}
const READY = { status: 'ready' as const, loaded: 900000, total: 900000, error: null, source: 'relay' as const }
const near = (m: Mounted): Host => m.all().find((h) => h.props.className === 'saved-near')!

beforeEach(() => {
  resetStarredChunks()
  setStarredDeps({ self: () => 'a'.repeat(64), live: () => false, storage: null, prefs: null })
  starChunk(KEY, null as never)
  line.index = buildIndex([port(812_345, BASE.x + 4096n), port(700_001, BASE.x + (1n << 70n))])
  useCyberspace.getState().clearFocus()
  useHyperspace.setState({ sync: READY, tipHeight: 900000, scrubHeight: null, destination: null, viewOwned: false, viewedStop: null })
})
afterEach(() => {
  closeSavedChunks()
  resetStarredChunks()
  setStarredDeps(null)
  useHyperspace.setState({ sync: { ...READY, status: 'idle' }, tipHeight: null, scrubHeight: null })
})

describe('near block X', () => {
  it('names the nearest block beside the map; a tap closes SAVED and opens the chip on it, the view left alone', async () => {
    openSavedChunks(KEY)
    const m = await mount(createElement('div', null, createElement(SavedChunks), createElement(LineScrubber)))
    try {
      expect(textOf(near(m))).toBe('near block 812345')
      // Beside the map, over the big words (owner, 2026-12-22; where it stands: savedBlockLayout.test.tsx).
      const side = m.all().find((h) => h.props.className === 'saved-where__side')!
      const kids = side.children.filter((c): c is Host => typeof c !== 'string')
      expect(kids.map((c) => c.props.className)).toEqual(['saved-where__near', 'saved-where__facts'])
      expect(textOf(kids[0]!)).toBe('near block 812345')
      ;(near(m).props.onClick as () => void)()
      await settled()
      expect(useSavedChunksUi.getState().open).toBe(false)
      expect(useHyperspace.getState().scrubHeight).toBe(812_345)
      expect(m.says('BLOCK 812345')).toBe(true)
      expect(m.says('SET DESTINATION')).toBe(true)
      expect(useCyberspace.getState().focus).toBeNull()
    } finally { await m.unmount() }
  })

  it('the chip open on another block moves to this one without flying there', async () => {
    useHyperspace.setState({ scrubHeight: 5 })
    const m = await mount(createElement(LineScrubber))
    try {
      expect(openScrubberAt(812_345)).toBe(true)
      await settled()
      expect(m.says('BLOCK 812345')).toBe(true)
      expect(useCyberspace.getState().focus).toBeNull()
    } finally { await m.unmount() }
  })

  it('names none while the line syncs: its place is there, empty', async () => {
    useHyperspace.setState({ sync: { ...READY, status: 'syncing', loaded: 45, total: 100 } })
    openSavedChunks(KEY)
    const m = await mount(createElement(SavedChunks))
    try {
      expect(near(m)).toBeUndefined()
      expect(textOf(m.all().find((h) => h.props.className === 'saved-where__near')!)).toBe('')
      expect(openScrubberAt(5)).toBe(false)
      expect(useHyperspace.getState().scrubHeight).toBeNull()
    } finally { await m.unmount() }
  })

  // SAVED opens in each of these (T, the star), and App draws no HYPERSPACE chip there (hud/scrubberRoom.ts).
  for (const [what, store] of [['BUILD or a thing lined up', useBuilder], ['region mode', useRegion], ['the /demo tour', useDemo], ['the tutorial', useTutorial]] as const) {
    it(`in ${what}, where the chip is not drawn, it names the block and cannot be tapped`, async () => {
      openSavedChunks(KEY)
      const m = await mount(createElement(SavedChunks))
      try {
        expect(near(m).props.disabled).toBe(false)
        ;(store as { setState: (s: object) => void }).setState({ active: true })
        await settled()
        expect(textOf(near(m))).toBe('near block 812345')
        expect(near(m).props.disabled).toBe(true)
        openBlockChip(812_345)
        expect(useSavedChunksUi.getState().open).toBe(true)
        expect(useHyperspace.getState().scrubHeight).toBeNull()
      } finally {
        ;(store as { setState: (s: object) => void }).setState({ active: false })
        await m.unmount()
      }
    })
  }

  it('under No HUD a tap brings the HUD back, so the chip is seen', () => {
    openSavedChunks(KEY)
    openBlockChip(812_345)
    expect(useMenuReveal.getState().all).toBe(false)
    noHud.set(true)
    try {
      openSavedChunks(KEY)
      openBlockChip(812_345)
      expect(useMenuReveal.getState().all).toBe(true)
      expect(useHyperspace.getState().scrubHeight).toBe(812_345)
      expect(useSavedChunksUi.getState().open).toBe(false)
    } finally { noHud.set(false); endMenuReveal() }
  })
})
