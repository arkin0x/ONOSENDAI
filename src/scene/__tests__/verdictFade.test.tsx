/**
 * verdictFade.test.tsx - a proven break's move never snaps (trust then verify, design step 4; ruling 1 of 12-25):
 * someone fades out where they were drawn over VERDICT_FADE_MS and in at their spawn over the same again
 * (scene/verdictFade.ts, scene/PresenceAvatars.tsx).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../OtherAvatar', async () => {
  const { createElement } = await import('react')
  return {
    OtherAvatar: ({ pubkey, center, fade, registerAs, tappable }: { pubkey: string; center: [number, number, number]; fade?: number; registerAs?: string; tappable?: boolean }) =>
      createElement('other', { pubkey, center, fade: fade ?? 1, register: (registerAs ?? pubkey) === pubkey, registerAs: registerAs ?? pubkey, tappable: tappable ?? true }),
  }
})
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))

import { createElement } from 'react'
import { Quaternion } from 'three'
import { mount, type Mounted } from '../../test/elementRoot'
import { PresenceAvatars } from '../PresenceAvatars'
import { FADE_STEPS, verdictFadeAt } from '../verdictFade'
import { viewAxes, type Position } from '../../lib/space'
import { useCyberspace } from '../../store/useCyberspace'
import { VERDICT_FADE_MS, usePresence, type Person } from '../../store/usePresence'
import { useViewPresence } from '../../store/viewPresence'

const SECTOR = 1n << 30n
const here: Position = { x: 5n * SECTOR + 7n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }
const axes = viewAxes(new Quaternion())
const pk = 'a'.repeat(64)
const person = (at: Position, extra: Partial<Person> = {}): Person => ({ pubkey: pk, position: at, plane: 0, lastActive: 1_800_000_000, type: 'hop', checkedAt: 1_800_000_000, actionId: 'x', ...extra })
const others = (m: Mounted) => m.all().filter((h) => h.type === 'other').map((h) => h.props as { pubkey: string; center: number[]; fade: number; register: boolean; tappable: boolean })

let m: Mounted | null = null
/** After mounting on real timers: a fake clock from now on, so each step of the fade is exact. */
const fakeClock = (): void => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.now() }) }
const tick = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms) }

beforeEach(() => {
  usePresence.setState({ people: {}, fading: {} })
  useViewPresence.setState({ sector: null, people: {} })
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: 'f'.repeat(64) }, position: here, targets: {}, spectate: null, scaleExp: 0,
    focus: null, cursor: here, anchor: here, anchorPlane: 0 })
})
afterEach(async () => { vi.useRealTimers(); await m?.unmount(); m = null })

describe('the fade of a verdict move', () => {
  it('out over VERDICT_FADE_MS, then in over the same again, in FADE_STEPS steps', () => {
    expect(verdictFadeAt('out', 0, 0)).toBe(1)
    expect(verdictFadeAt('out', 0, VERDICT_FADE_MS / 2)).toBe(0.5)
    expect(verdictFadeAt('out', 0, VERDICT_FADE_MS)).toBe(0)
    expect(verdictFadeAt('in', 0, VERDICT_FADE_MS)).toBe(0)
    expect(verdictFadeAt('in', 0, VERDICT_FADE_MS * 1.5)).toBe(0.5)
    expect(verdictFadeAt('in', 0, VERDICT_FADE_MS * 2)).toBe(1)
    expect(verdictFadeAt('in', 0, VERDICT_FADE_MS * 99)).toBe(1)
    const k = verdictFadeAt('out', 0, VERDICT_FADE_MS / 7)
    expect(Math.abs(k * FADE_STEPS - Math.round(k * FADE_STEPS))).toBeLessThan(1e-9)
  })

  it('where they were, they fade out, cannot be tapped and do not stand in for them; at their spawn they fade in after', async () => {
    m = await mount(createElement(PresenceAvatars, { axes }))
    fakeClock()
    const now = Date.now()
    const spawn = { ...here, x: here.x + 4n }
    usePresence.setState({ people: { [pk]: person(spawn, { frozen: true, verdictAt: now }) }, fading: { [pk]: { position: here, plane: 0, at: now } } })
    await tick(0)
    let [atSpawn, leaving] = (() => { const o = others(m!); return [o.find((x) => x.register)!, o.find((x) => !x.register)!] })()
    expect(leaving).toMatchObject({ fade: 1, tappable: false, registerAs: `fading:${pk}` })
    expect(leaving.center[0]).toBeCloseTo(0, 0)
    expect(atSpawn.fade).toBe(0)
    expect(atSpawn.center[0]).toBeCloseTo(4, 0)
    await tick(VERDICT_FADE_MS / 2)
    ;[atSpawn, leaving] = (() => { const o = others(m!); return [o.find((x) => x.register)!, o.find((x) => !x.register)!] })()
    expect(leaving.fade).toBeCloseTo(0.5, 1)
    expect(atSpawn.fade).toBe(0)
    await tick(VERDICT_FADE_MS)
    const o = others(m!)
    expect(o.filter((x) => !x.register)).toEqual([])
    expect(o.find((x) => x.register)!.fade).toBeCloseTo(0.5, 1)
    await tick(VERDICT_FADE_MS)
    expect(others(m!).find((x) => x.register)!.fade).toBe(1)
  })

  it('someone never moved by a verdict is drawn whole', async () => {
    usePresence.setState({ people: { [pk]: person(here) } })
    m = await mount(createElement(PresenceAvatars, { axes }))
    expect(others(m).map((x) => x.fade)).toEqual([1])
  })
})
