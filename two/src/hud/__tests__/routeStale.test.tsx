/**
 * routeStale.test.tsx - VIEW's route plan waits for the cursor to be still (hud/routePreview.ts VIEW_SETTLE_MS) and
 * never shows that wait as the cursor's route (review 2 of #1212):
 *   1. After RECALL the plan goes at once, with no old route left up for the wait.
 *   2. Coming into VIEW starts the wait over: no route for a spot from before the switch.
 *   3. While the cursor moves (a held arrow key) the plan is the last still spot's, dim, and its RIDE cannot be
 *      pressed; once still, RIDE sets exactly the spot its line names.
 * Mounted for real (test/elementRoot.ts), so the wait's timers and re-renders run as in the app.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size },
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
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe(): void {} disconnect(): void {} }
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
// Riding is always the quicker way here, to a stop named after the spot's x: which spot a line was planned for shows.
vi.mock('../../lib/goalRoute', async (orig) => ({
  ...(await orig() as object),
  planGoal: (i: { target: { x: bigint } }) => ({ kind: 'ride', directDistance: 40, station: { height: 100, kind: 'landfall', coord: 0n, distance: 0 }, exit: { height: Number(i.target.x % 1_000_000n), kind: 'landfall', coord: 0n, distance: 12 }, blocks: 7 }),
}))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { RouteOverlay } from '../RouteOverlay'
import { useCyberspace } from '../../store/useCyberspace'
import { useHyperspace } from '../../store/useHyperspace'
import { useRoutePlan } from '../../store/routePlan'
import { useViewToggle } from '../../store/viewToggle'
import { useGoal } from '../../store/useGoal'
import { recall } from '../../store/padMode'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { VIEW_SETTLE_MS } from '../routePreview'

const S = () => useCyberspace.getState()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let m: Mounted | null = null
const plan = (): Host | undefined => m!.all().find((h) => String(h.props.className ?? '').split(' ').includes('routeov'))
const ride = (): Host | undefined => m!.all().find((h) => String(h.props.className ?? '').includes('routeov__ride'))
const away = (dx: bigint): void => { useCyberspace.setState({ cursor: { ...S().position, x: S().position.x + dx } }) }

beforeEach(async () => {
  await placeSpawn()
  S().cancel()
  S().clearFocus()
  useRoutePlan.setState({ on: true })
  useViewToggle.setState({ fromMain: true })
  useGoal.setState({ goal: null })
  useHyperspace.setState({ sync: { ...useHyperspace.getState().sync, status: 'ready' }, tipHeight: 950000 } as never)
})
afterEach(async () => { await m?.unmount(); m = null; useRoutePlan.setState({ on: false }) })

describe('VIEW\'s route plan and the cursor\'s wait', () => {
  it('1. RECALL takes the plan away at once', async () => {
    S().viewHere()
    away(5n)
    m = await mount(createElement(RouteOverlay))
    await wait(VIEW_SETTLE_MS + 60); await settled()
    expect(plan(), 'the plan, the cursor still').toBeDefined()
    recall()
    await settled(2)
    expect(plan(), 'no old route left up after RECALL').toBeUndefined()
  })

  it('2. coming into VIEW starts over: no route for a spot from before the switch', async () => {
    // At your head with the cursor off you (MAIN's own plan's case), then home, then into VIEW and straight off.
    away(7n)
    m = await mount(createElement(RouteOverlay))
    await settled()
    useCyberspace.setState({ cursor: { ...S().position } })
    S().viewHere()
    await settled(2)
    away(9n)
    await settled(2)
    expect(plan(), 'nothing for the spot from before VIEW (x + 7) while the new one waits').toBeUndefined()
    await wait(VIEW_SETTLE_MS + 60); await settled()
    expect(textOf(ride()!)).toContain(`BLOCK ${Number((S().position.x + 9n) % 1_000_000n)}`)
  })

  it('3. a held arrow: the plan dim and its RIDE not pressable while the cursor moves; still, RIDE sets the spot it names', async () => {
    S().viewHere()
    away(5n)
    m = await mount(createElement(RouteOverlay))
    await wait(VIEW_SETTLE_MS + 60); await settled()
    expect(String(plan()!.props.className)).not.toContain('routeov--moving')
    const planTo = vi.fn()
    const real = useGoal.getState().planTo
    useGoal.setState({ planTo })
    try {
      for (let i = 0; i < 4; i++) { S().moveCursor({ axis: 'x', dir: 1 }); await wait(30); await settled(1) }
      expect(String(plan()!.props.className), 'dim while moving').toContain('routeov--moving')
      expect(plan()!.props['aria-busy']).toBe(true)
      expect(ride()!.props.disabled, 'RIDE not pressable while moving').toBe(true)
      ;(ride()!.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
      expect(planTo).not.toHaveBeenCalled()
      await wait(VIEW_SETTLE_MS + 60); await settled()
      expect(String(plan()!.props.className)).not.toContain('routeov--moving')
      expect(ride()!.props.disabled).toBe(false)
      const named = textOf(ride()!)
      ;(ride()!.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
      expect(planTo).toHaveBeenCalledTimes(1)
      const [target] = planTo.mock.calls[0] as [{ x: bigint }]
      expect(target).toEqual(S().cursor)
      expect(named).toContain(`BLOCK ${Number(target.x % 1_000_000n)}`)
    } finally {
      useGoal.setState({ planTo: real })
    }
  })
})
