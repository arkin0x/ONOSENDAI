/**
 * swarmHold.test.ts - on a preview origin where the swarm grant is on, or
 * ever was, or where an earlier build left a strike's destroyed cell on the
 * device, nothing of this device's own is published: TERRAIN's layers, the
 * inventory record and the MINING record all read LIVE as off, while the LIVE
 * switch itself still switches (review of #1301, H1). Elsewhere nothing is held.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const host = vi.hoisted(() => ({ preview: true }))
vi.mock('../../blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../blueprint/devGrant')>()), previewHost: () => host.preview }))
vi.mock('../../relay', () => ({
  CYBERSPACE_RELAY: 'wss://relay.test', publishMany: vi.fn(async () => ({ ok: true })), publish: vi.fn(async () => ({ ok: true })),
  publishOnceTo: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryChecked: vi.fn(async () => ({ events: [] })),
  relaySet: () => ['wss://relay.test'], subscribe: () => () => {},
}))

import { markSwarmHeld, scanSwarmLeftovers, setSwarmGrantForTest, swarmHeld } from '../swarmGrant'
import { openTerrainDb, writeDestroyed } from '../../terrain/terrainDb'
import { liveShareDeps } from '../../../store/terrainShareLive'
import { useCyberspace } from '../../../store/useCyberspace'

const HELD_KEY = 'onosendai:swarm-held'

beforeEach(() => {
  host.preview = true
  localStorage.removeItem(HELD_KEY)
  setSwarmGrantForTest(false, false, { scanned: false })
  useCyberspace.setState({ live: true })
})

describe('the hold on a preview that held the swarm grant', () => {
  it('until the look for leftovers is done, a preview host holds; with nothing kept, it lets go', async () => {
    expect(swarmHeld()).toBe(true)
    expect(liveShareDeps().live()).toBe(false)
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(false)
    expect(liveShareDeps().live()).toBe(true)
    // LIVE off is still off.
    useCyberspace.setState({ live: false })
    expect(liveShareDeps().live()).toBe(false)
  })

  it('the grant on holds; taken away (?swarm=0), the hold stays for good on this origin', () => {
    setSwarmGrantForTest(true, false, { scanned: true })
    expect(swarmHeld()).toBe(true)
    markSwarmHeld()
    setSwarmGrantForTest(false, false, { scanned: true, held: localStorage.getItem(HELD_KEY) === '1' })
    expect(swarmHeld()).toBe(true)
    expect(liveShareDeps().live()).toBe(false)
    // The LIVE switch still switches: only publishing is held.
    expect(useCyberspace.getState().live).toBe(true)
  })

  it('an earlier build\'s strike left on the device (a destroyed cell kept) holds the device', async () => {
    const db = await openTerrainDb()
    await writeDestroyed(db, 'f'.repeat(64), '1,2,3', [7])
    db.close()
    await scanSwarmLeftovers()
    expect(swarmHeld()).toBe(true)
    expect(localStorage.getItem(HELD_KEY)).toBe('1')
    expect(liveShareDeps().live()).toBe(false)
  })

  it('production is never held, whatever is kept', async () => {
    host.preview = false
    markSwarmHeld()
    setSwarmGrantForTest(true, false, { held: true, scanned: false })
    expect(swarmHeld()).toBe(false)
    expect(liveShareDeps().live()).toBe(true)
  })
})
