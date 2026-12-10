/**
 * routeRide.test.tsx - GOAL's ride, ROUTE's now (review of #1212): where riding hyperspace is the quicker way to the
 * cursor, VIEW's route plan shows a RIDE line naming the stop nearest it, and a press on it is GOAL's press
 * (store/useGoal.ts plan: that stop becomes the HYPERSPACE destination). Not before the line has synced, not where
 * walking is as quick, and not in the /demo tour.
 */

import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))
// The plan as the stop index would give it: a ride, or a walk (lib/goalRoute.ts has its own tests).
const plan = vi.hoisted(() => ({ kind: 'ride' as 'ride' | 'direct' }))
vi.mock('../../lib/goalRoute', async (orig) => ({
  ...(await orig() as object),
  planGoal: () => plan.kind === 'ride'
    ? { kind: 'ride', directDistance: 40, station: { height: 100, kind: 'landfall', coord: 0n, distance: 0 }, exit: { height: 912345, kind: 'landfall', coord: 0n, distance: 12 }, blocks: 7 }
    : { kind: 'direct', directDistance: 40, exit: null },
}))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { RouteOverlay, pressRide } from '../RouteOverlay'
import { useCyberspace } from '../../store/useCyberspace'
import { useHyperspace } from '../../store/useHyperspace'
import { useRoutePlan } from '../../store/routePlan'
import { useViewToggle } from '../../store/viewToggle'
import { useDemo } from '../../store/useDemo'
import { useGoal } from '../../store/useGoal'
import { placeSpawn } from '../../store/fixtures/placeSpawn'

const draw = (): string => renderToString(createElement(RouteOverlay))

beforeAll(async () => {
  await placeSpawn()
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  const s = useCyberspace.getState()
  useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + 4n } })
}, 60_000)

beforeEach(() => {
  plan.kind = 'ride'
  useRoutePlan.setState({ on: true })
  useHyperspace.setState({ sync: { ...useHyperspace.getState().sync, status: 'ready' }, tipHeight: 950000 } as never)
  useDemo.setState({ active: false } as never)
  useGoal.setState({ goal: null })
})

describe('the RIDE line on VIEW\'s route plan', () => {
  it('names the stop nearest the cursor where riding is quicker', () => {
    const html = draw()
    expect(html).toMatch(/<button type="button" class="routeov__ride chamfered"[^>]*aria-pressed="false"/)
    expect(html).toContain('<span class="routeov__ride-kind">RIDE</span><span class="routeov__ride-stop">BLOCK 912345</span>')
    expect(html).toContain('LANDFALL · h12 LEFT')
  })

  it('reads DESTINATION SET once the goal set that stop', () => {
    useGoal.setState({ goal: { rideSet: 912345 } as never })
    expect(draw()).toMatch(/class="routeov__ride chamfered is-set"[^>]*aria-pressed="true"[^]*DESTINATION SET/)
  })

  it('none where walking is as quick, before the line has synced, with ROUTE off, or in the /demo tour', () => {
    plan.kind = 'direct'
    expect(draw()).not.toContain('routeov__ride')
    plan.kind = 'ride'
    useHyperspace.setState({ sync: { ...useHyperspace.getState().sync, status: 'syncing' } } as never)
    expect(draw()).not.toContain('routeov__ride')
    useHyperspace.setState({ sync: { ...useHyperspace.getState().sync, status: 'ready' } } as never)
    useDemo.setState({ active: true } as never)
    expect(draw()).not.toContain('routeov__ride')
    useDemo.setState({ active: false } as never)
    useRoutePlan.setState({ on: false })
    expect(draw()).toBe('')
  })

  it('a press is GOAL\'s press for the spot the line names (planTo), never while the cursor moves on', () => {
    const src = readFileSync(fileURLToPath(new URL('../RouteOverlay.tsx', import.meta.url)), 'utf8')
    expect(src).toMatch(/className=\{`routeov__ride chamfered[^]*disabled=\{ride\.moving \|\| preview\.moving\}[^]*onClick=\{\(e\) => \{ e\.currentTarget\.blur\(\); pressRide\(ride\) \}\}/)
    const planTo = vi.fn()
    const real = useGoal.getState().planTo
    useGoal.setState({ planTo })
    try {
      const line = { plan: { kind: 'ride' } as never, target: { x: 1n, y: 2n, z: 3n }, plane: 1 as const, label: 'THERE', moving: false }
      pressRide({ ...line, moving: true })
      expect(planTo).not.toHaveBeenCalled()
      pressRide(line)
      expect(planTo).toHaveBeenCalledWith({ x: 1n, y: 2n, z: 3n }, 1, 'THERE')
    } finally {
      useGoal.setState({ planTo: real })
    }
    // It takes the pointer though the plan lets taps through to the scene.
    const css = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
    expect(/\.routeov__ride \{[^}]*pointer-events: auto;/.test(css)).toBe(true)
  })
})
