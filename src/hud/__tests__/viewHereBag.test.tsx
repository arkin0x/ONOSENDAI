/**
 * viewHereBag.test.tsx - VIEW HERE from a spectation is MAIN's VIEW, with its hotbar, its BAG and PLACE HERE (owner,
 * 2026-12-24, on a phone: "when i slectated an avatar then pressed "view here" my ui did not have the hotbar or bag or
 * a "place here" button").
 *
 * Spectating closes MAIN (the pad is in the old HOP while you watch), so the VIEW that VIEW HERE opened was not counted
 * as one opened from MAIN, and the hotbar, the BAG and PLACE HERE (terrain/TerrainDock.tsx useViewBag) stayed off. The
 * press here is the SPECTATING bar's own button (hud/SpectateBar.tsx); MAIN's opening is stood in for as
 * store/__tests__/mainOrView.test.ts does.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
  const g = globalThis as { addEventListener?: unknown; removeEventListener?: unknown }
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})

// The bar measures its own height on the page (--spectate-top), and here there is no page.
vi.mock('react', async (orig) => ({ ...(await orig() as object), useLayoutEffect: () => {} }))
vi.mock('../../lib/whileVisible', () => ({ everyWhileVisible: () => () => {} }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
const published = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publish: vi.fn(async () => { published.n++; return { ok: true } }),
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))
vi.mock('../../store/padMode', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../store/padMode')>()
  const { useTerrain } = await import('../../store/useTerrain')
  const { useCyberspace } = await import('../../store/useCyberspace')
  return {
    ...real,
    // MAIN as padMode opens it: out of any view, TERRAIN on and walking under it; refused while someone is watched.
    enterTerrainMode: () => {
      if (real.currentPadMode() === 'terrain') return true
      if (useCyberspace.getState().spectate !== null) return false
      if (useCyberspace.getState().focus !== null) useCyberspace.getState().clearFocus()
      useCyberspace.setState({ walking: true })
      useTerrain.setState({ active: true })
      return true
    },
  }
})

import { createElement } from 'react'
import { useCyberspace } from '../../store/useCyberspace'
import { useTerrain } from '../../store/useTerrain'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../../store/modeOrder'
import { currentPadMode, enterTerrainMode } from '../../store/padMode'
import { notePadMode, pressView, useViewToggle } from '../../store/viewToggle'
import { useViewBag } from '../../terrain/TerrainDock'
import { mountHook, settle } from '../../test/hookRoot'
import { mount, type Mounted } from '../../test/elementRoot'
import { SpectateBar } from '../SpectateBar'

const S = () => useCyberspace.getState()
const WATCHED = 'c'.repeat(64)

/** MAIN at your head, nothing on. */
function inMain(): void {
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false, focus: null, spectate: null, exploreIndex: null, transit: null, plan: null, cursor: { ...S().position }, plane: S().headPlane })
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  expect(enterTerrainMode()).toBe(true)
  expect(currentPadMode()).toBe('terrain')
}

/** SPECTATE from MAIN, as the app does it: MAIN closes and the pad is the watcher's (TouchControls notes the change). */
function spectateFromMain(): void {
  const was = currentPadMode()
  S().beginSpectate(WATCHED)
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false })
  notePadMode(was, currentPadMode())
  expect(currentPadMode()).toBe('hop')
}

let bar: Mounted | null = null

beforeEach(() => {
  published.n = 0
  useNewcomer.setState({ record: { seen: [] } })
  useTeachingList.setState({ on: false })
  useCyberspace.setState({ identity: { pubkey: 'a'.repeat(64), npub: '' } })
  inMain()
})

afterEach(async () => {
  await bar?.unmount()
  bar = null
  useCyberspace.setState({ spectate: null, focus: null })
})

describe('VIEW HERE from a spectation', () => {
  it('opens VIEW with the hotbar, the BAG and PLACE HERE, as VIEW from MAIN has them', async () => {
    spectateFromMain()
    bar = await mount(createElement(SpectateBar))
    await bar.press('VIEW HERE')
    expect(S().spectate).toBeNull()
    expect(currentPadMode()).toBe('view')
    expect(useViewToggle.getState().fromMain).toBe(true)
    const bag = mountHook(() => useViewBag(), {})
    await settle()
    expect(bag.current()).toBe(true)
    await bag.unmount()
    expect(published.n).toBe(0)
  })

  it('VIEW again from there goes to MAIN in one press, as from any VIEW opened from MAIN', async () => {
    spectateFromMain()
    bar = await mount(createElement(SpectateBar))
    await bar.press('VIEW HERE')
    pressView()
    expect(currentPadMode()).toBe('terrain')
    expect(useViewToggle.getState().fromMain).toBe(false)
  })
})
