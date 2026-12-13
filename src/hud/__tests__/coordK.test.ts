/**
 * coordK.test.ts - Position and View show the place's K (arkinox, 2026-12-13:
 * "at the very least the POSITION and VIEW panel should show the k value of
 * the coord").
 *
 * K is spec 5.2's terrain height of a place: four aligned cells hashed, a
 * nibble kept from each, and the one bits counted, 0 to 16. It is the k the
 * move label under the cursor quoted (scene/CoveringBox.tsx), estimateHopCost's
 * terrainK for a hop to that place, so the panels read the same figure.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { estimateHopCost } from 'cyberspace-core'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: async () => [],
  fetchContacts: async () => [],
}))

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

// As in viewAtPanel.test.ts: every store hook reads the live state, so a
// server render shows what the store holds now.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { PositionPanel, ViewAtPanel, placeK, viewedPlace } from '../Hud'
import { useCyberspace } from '../../store/useCyberspace'

const cs = () => useCyberspace.getState()

/** The K a panel shows, read from its markup. */
function shownK(Panel: () => JSX.Element): number {
  const html = renderToString(createElement(Panel))
  const m = html.match(/<dt[^>]*>K<\/dt><dd><button[^>]*>(\d+)<\/button><\/dd>/)
  if (!m) throw new Error('no K in the panel')
  return Number(m[1])
}

afterEach(() => { cs().clearFocus() })

describe('K, the place\'s terrain height', () => {
  it('is the spec\'s worked example: (4104, 0, 0) in dataspace is 11', () => {
    expect(placeK({ x: 4104n, y: 0n, z: 0n }, 0)).toBe(11)
  })

  it('counts the plane: the same X, Y and Z in ideaspace is another place', () => {
    expect(placeK({ x: 4104n, y: 0n, z: 0n }, 1)).toBe(6)
  })

  it('is the k the cursor label quoted for a hop there (estimateHopCost terrainK)', () => {
    const to = { x: 4104n, y: 0n, z: 0n }
    expect(placeK(to, 0)).toBe(estimateHopCost(4096n, 0n, 0n, to.x, to.y, to.z, 0, 40).terrainK)
  })
})

describe('the panels show it', () => {
  it('at your head, Position and View both show the K of where you stand', () => {
    const { position, plane } = cs()
    const k = placeK(position, plane)
    expect(k).toBeGreaterThanOrEqual(0)
    expect(k).toBeLessThanOrEqual(16)
    expect(shownK(PositionPanel)).toBe(k)
    expect(shownK(ViewAtPanel)).toBe(k)
  })

  it('in a free view, View shows the K of the place it looks at, on the plane it shows; Position keeps yours', () => {
    const mine = placeK(cs().position, cs().plane)
    cs().focusOn({ x: 4104n, y: 0n, z: 0n }, 1, '4104, 0, 0', undefined, true)
    expect(viewedPlace(cs()).position).toEqual({ x: 4104n, y: 0n, z: 0n })
    expect(shownK(ViewAtPanel)).toBe(6)
    expect(shownK(PositionPanel)).toBe(mine)
    cs().focusOn({ x: 4104n, y: 0n, z: 0n }, 0, '4104, 0, 0', undefined, true)
    expect(shownK(ViewAtPanel)).toBe(11)
  })

  it('follows the view cursor as it moves', () => {
    cs().focusOn({ x: 4104n, y: 0n, z: 0n }, 0, '4104, 0, 0', undefined, true)
    useCyberspace.setState({ cursor: { x: 1n << 84n, y: 3n, z: 77n } })
    expect(shownK(ViewAtPanel)).toBe(placeK({ x: 1n << 84n, y: 3n, z: 77n }, 0))
  })
})
