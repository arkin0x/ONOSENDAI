/**
 * crewChipHide.test.tsx - the Crew chip and the sector chip's hide list
 * (terrain/TerrainCrew.tsx, store/avatarHide.ts; review of #1211):
 *
 * - An open "Build with X?" goes away when X is hidden in the sector chip,
 *   one by one or with the master, unless X is a target.
 * - A hidden avatar you target is in view, so it is still offered as Crew.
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
  const g = globalThis as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})

vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))

import { useCyberspace } from '../../store/useCyberspace'
import { usePresence, type Person } from '../../store/usePresence'
import { useShare } from '../../store/terrainShare'
import { SHOW_ALL, forgetAvatarHide, setHideChoice, withAll, withOne } from '../../store/avatarHide'
import { TerrainCrew, nearbyToAsk, resetCrewOffers } from '../TerrainCrew'
import { mount, type Mounted } from '../../test/elementRoot'

const at = { x: 1_000_000n, y: 1_000_000n, z: 1_000_000n }
const NEAR = 'd'.repeat(64)
const NEXT = 'e'.repeat(64)
const now = Math.floor(Date.now() / 1000)
const person = (pk: string, d: bigint): Person => ({ pubkey: pk, position: { x: at.x + d, y: at.y, z: at.z }, plane: 0, lastActive: now, type: 'hop', checkedAt: now, actionId: 'f'.repeat(64), frozen: false } as Person)
const targetRow = (pubkey: string) => ({ pubkey, npub: 'npub1x', name: null, position: at, plane: 0 as const, lastActive: null, status: 'live' as const })

let me = ''
let view: Mounted | null = null

beforeEach(() => {
  resetCrewOffers()
  forgetAvatarHide()
  useCyberspace.setState({ position: { ...at }, cursor: { ...at }, walking: false, plane: 0, spectate: null, targets: {} } as never)
  me = useCyberspace.getState().identity.pubkey
  setHideChoice(SHOW_ALL, me)
  useShare.setState({ crew: [] })
  usePresence.setState({ people: { [NEAR]: person(NEAR, 1n), [NEXT]: person(NEXT, 4n) } } as never)
})

afterEach(async () => {
  await view?.unmount()
  view = null
  setHideChoice(SHOW_ALL, me)
  usePresence.setState({ people: {} })
  useCyberspace.setState({ targets: {} } as never)
})

const chip = (m: Mounted) => m.all().find((h) => h.props.className === 'terrain-crew-chip')

describe('whom the Crew chip offers, with avatars hidden', () => {
  it('a hidden avatar you target is in view, so it is still offered', () => {
    setHideChoice(withOne(SHOW_ALL, NEAR, true), me)
    expect(nearbyToAsk()).toBe(NEXT)
    useCyberspace.setState({ targets: { [NEAR]: targetRow(NEAR) } } as never)
    expect(nearbyToAsk()).toBe(NEAR)
    setHideChoice(withAll(true), me)
    expect(nearbyToAsk()).toBe(NEAR)
  })
})

describe('an open "Build with X?"', () => {
  it('goes away when X is hidden, and stays when X is a target', async () => {
    view = await mount(<TerrainCrew />)
    await vi.waitFor(() => expect(chip(view!)?.props['aria-label']).toMatch(/^Build with /), { timeout: 3000 })
    // A target hidden: still in view, still asked.
    useCyberspace.setState({ targets: { [NEAR]: targetRow(NEAR) } } as never)
    setHideChoice(withOne(SHOW_ALL, NEAR, true), me)
    await new Promise((r) => setTimeout(r, 50))
    expect(chip(view)).toBeDefined()
    // No longer a target, still hidden: the question goes.
    useCyberspace.setState({ targets: {} } as never)
    await vi.waitFor(() => expect(chip(view!)).toBeUndefined())
  })

  it('goes away when the master hides everyone', async () => {
    view = await mount(<TerrainCrew />)
    await vi.waitFor(() => expect(chip(view!)).toBeDefined(), { timeout: 3000 })
    setHideChoice(withAll(true), me)
    await vi.waitFor(() => expect(chip(view!)).toBeUndefined())
    // And nobody else is asked while everyone is hidden.
    await new Promise((r) => setTimeout(r, 1200))
    expect(chip(view)).toBeUndefined()
  })
})
