/**
 * stepBoxDeclined.test.tsx - the first visit's step box ("1 of 3 Mine a block: tap or click it (Q).") never shows for
 * a first arrival who closed the tutorial's welcome with its ✕ (owner, 2026-12-11: "if i cancel the first arrival tutorial
 * modal, I still get hit with an annoying overlay about mining"; tutorial/gate.ts tutorialDeclined), on this load or
 * after a reload, and shows as before for everyone else: never started, FIND IT and skipped later, finished. Opened
 * again on purpose (RESTART TUTORIAL), the no is gone and the box is the run's to hold back, as for any run.
 *
 * TERRAIN is server-rendered as the app draws it (TerrainScreen), each store hook reading the live state. No network.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { HINT_STEPS, TerrainScreen } from '../TerrainView'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useTutorial } from '../../store/useTutorial'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { PROGRESS_PREFIX, writeProgress } from '../../tutorial/gate'

/** The step box on screen now, or null. */
function stepBox(): string | null {
  const html = renderToString(createElement(TerrainScreen, { covered: false }))
  return html.includes('terrain-hint__box') ? HINT_STEPS.find((w) => html.includes(w)) ?? 'shown' : null
}

let n = 0
beforeEach(() => {
  n++
  const pubkey = n.toString(16).padStart(64, 'c')
  useCyberspace.setState({ identity: { pubkey, npub: '' } })
  localStorage.removeItem(PROGRESS_PREFIX + pubkey)
  useTutorial.setState({ active: false })
  useTerrain.setState({ active: true, loading: false, sheet: false, message: null, hint: 0, inventory: { ...emptyInventory(), counts: { 1: 12 }, hotbar: [1, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 } })
})

const me = (): string => useCyberspace.getState().identity.pubkey

describe('the first visit\'s step box', () => {
  it('as before for a player the tutorial never ran for', () => {
    expect(stepBox()).toBe(HINT_STEPS[0])
  })

  it('never for one who closed the welcome with its ✕, at any of its three steps', () => {
    writeProgress(me(), { step: 'welcome', ended: 'skipped', declined: true })
    for (let i = 0; i < HINT_STEPS.length; i++) {
      useTerrain.setState({ hint: i })
      expect(stepBox(), `step ${i + 1}`).toBeNull()
    }
  })

  it('as before for one who closed a welcome without the no (a player with a chain who opened it on purpose)', () => {
    writeProgress(me(), { step: 'welcome', ended: 'skipped' })
    expect(stepBox()).toBe(HINT_STEPS[0])
  })

  it('as before for one who pressed FIND IT and skipped later, and for one who finished', () => {
    writeProgress(me(), { step: 'box', ended: 'skipped' })
    expect(stepBox()).toBe(HINT_STEPS[0])
    writeProgress(me(), { step: 'choice', ended: 'finished' })
    expect(stepBox()).toBe(HINT_STEPS[0])
  })

  it('held back during any run, as before; opened again on purpose (RESTART clears the progress), the no is gone', () => {
    writeProgress(me(), { step: 'welcome', ended: 'skipped', declined: true })
    useTutorial.setState({ active: true })
    expect(stepBox()).toBeNull()
    writeProgress(me(), null)
    useTutorial.setState({ active: false })
    expect(stepBox()).toBe(HINT_STEPS[0])
  })

  it('another identity keeps its own', () => {
    writeProgress(me(), { step: 'welcome', ended: 'skipped', declined: true })
    expect(stepBox()).toBeNull()
    useCyberspace.setState({ identity: { pubkey: 'd'.repeat(64), npub: '' } })
    expect(stepBox()).toBe(HINT_STEPS[0])
  })
})
