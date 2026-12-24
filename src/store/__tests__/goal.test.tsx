/**
 * goal.test.tsx - GOAL beside the star (arkinox, 2026-10-14): shown only while
 * the spot on screen is not your avatar, grouped with the star, and the plan
 * it makes is kept until cleared without moving or signing anything. One press
 * sets the destination, with no chip or toast to confirm it (owner,
 * 2026-12-01): the walk on the cursor, the ride's exit stop as the HYPERSPACE
 * destination, the plan made while syncing set once the line is ready, and
 * the last mile lined up on landing at the exit stop.
 */
import { afterEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { renderToStaticMarkup } from 'react-dom/server'
const { useCyberspace } = await import('../useCyberspace')
const { useGoal, LATER_MS } = await import('../useGoal')
const { useHyperspace } = await import('../useHyperspace')
const { useToast } = await import('../useToast')
const { goalButtonState, StarGoalGroup } = await import('../../hud/GoalButton')
const { coordToXyz } = await import('cyberspace-core')
const { existsSync } = await import('node:fs')
const { clearRideDestination } = await import('../destination')
const { useViewToggle } = await import('../viewToggle')

const idle = { ...useHyperspace.getState().sync }
const home = { ...useCyberspace.getState().position }
afterEach(() => {
  // Past the tour a goal lined up opens VIEW on it (viewToggle lineUpHop): no view is left for the next test.
  if (useCyberspace.getState().focus !== null) useCyberspace.getState().clearFocus()
  useGoal.setState({ goal: null })
  useHyperspace.setState({ sync: { ...idle }, tipHeight: null })
  useHyperspace.getState().setDestination(null)
  useToast.setState({ toast: null })
  useHyperspace.setState({ viewOwned: false })
  useCyberspace.setState({ position: { ...home }, cursor: { ...home }, plane: 0, anchorPlane: 0, headPlane: 0, walking: false, exploreIndex: null, identity: { ...me } })
})
const me = { ...useCyberspace.getState().identity }

/** The store as it stands, read as VIEW (GOAL shows only there; the store's own VIEW needs a whole focus). */
const inView = () => ({ ...useCyberspace.getState(), viewing: () => true })

/** The line synced with no stops on it: every trip is a walk. */
const synced = (): void => { useHyperspace.setState({ sync: { ...idle, status: 'ready' }, tipHeight: 0 }) }

describe('GOAL beside the star', () => {
  it('is hidden while the spot on screen is your avatar, and shown once it is not', () => {
    const s = useCyberspace.getState()
    useCyberspace.setState({ cursor: { ...s.position } })
    expect(goalButtonState(inView(), null)).toBeNull()
    useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + 3n } })
    expect(goalButtonState(inView(), null)).toEqual({ label: expect.any(String), set: false })
    useCyberspace.setState({ cursor: { ...s.position } })
  })

  it('shows only in VIEW (owner, 2026-12-03): the cursor off your avatar outside VIEW is no GOAL', () => {
    const s = useCyberspace.getState()
    useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + 3n } })
    expect(goalButtonState({ ...useCyberspace.getState(), viewing: () => false }, null)).toBeNull()
    expect(goalButtonState(inView(), null)).not.toBeNull()
    // In VIEW with the cursor back on your avatar: hidden again.
    useCyberspace.setState({ cursor: { ...s.position } })
    expect(goalButtonState(inView(), null)).toBeNull()
  })

  it('stands right of the star, the two as one centered group', () => {
    const html = renderToStaticMarkup(<StarGoalGroup Star={() => <i className="star" />} GoalB={() => <i className="goal" />} />)
    expect(html).toBe('<div class="chatdock__chip goalgroup"><i class="star"></i><i class="goal"></i></div>')
  })

  it('plans without moving or signing, keeps the plan, and CLEAR forgets it', () => {
    const s = useCyberspace.getState()
    const events = s.events.length
    useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + 3n } })
    useGoal.getState().plan()
    const goal = useGoal.getState().goal
    expect(goal).not.toBeNull()
    // The line has not synced in a test: the plan says so rather than name a stop.
    expect(goal!.plan.kind).toBe('loading')
    expect(useCyberspace.getState().position).toEqual(s.position)
    expect(useCyberspace.getState().events.length).toBe(events)
    expect(useHyperspace.getState().destination).toBeNull()
    // Lit while the spot on screen is the goal.
    expect(goalButtonState(inView(), goal)?.set).toBe(true)
    useGoal.getState().clear()
    expect(useGoal.getState().goal).toBeNull()
    useCyberspace.setState({ cursor: { ...s.position } })
  })
})

describe('one press sets the destination', () => {
  const target = (): { x: bigint; y: bigint; z: bigint } => ({ ...home, x: home.x + 40n })

  it('a walk: the cursor goes to the goal at once, with no toast and nothing signed', () => {
    synced()
    const events = useCyberspace.getState().events.length
    useGoal.getState().planTo(target(), 0, 'There')
    expect(useGoal.getState().goal?.plan.kind).toBe('direct')
    expect(useCyberspace.getState().cursor).toEqual(target())
    expect(useCyberspace.getState().position).toEqual(home)
    expect(useCyberspace.getState().events.length).toBe(events)
    expect(useToast.getState().toast).toBeNull()
    // Past the tour there is no HOP to line it up in: VIEW on the goal, HOP HERE ready (owner, 2026-12-03).
    expect(useCyberspace.getState().viewing()).toBe(true)
  })

  it('on the teaching list the cursor lines up at your head, HOP\'s way, as before', async () => {
    const { useNewcomer } = await import('../../newcomer/useNewcomer')
    const { useTeachingList } = await import('../modeOrder')
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    try {
      synced()
      useGoal.getState().planTo(target(), 0, 'There')
      expect(useCyberspace.getState().cursor).toEqual(target())
      expect(useCyberspace.getState().focus).toBeNull()
    } finally {
      useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
    }
  })

  it('a plan made while the line syncs is set once the sync is done', () => {
    useGoal.getState().planTo(target(), 0, 'There')
    expect(useGoal.getState().goal?.plan.kind).toBe('loading')
    expect(useCyberspace.getState().cursor).toEqual(home)
    synced()
    expect(useGoal.getState().goal?.plan.kind).toBe('direct')
    expect(useCyberspace.getState().cursor).toEqual(target())
  })

  it('there is no GOAL chip any more (no SET or X to confirm)', () => {
    expect(existsSync(new URL('../../hud/GoalChip.tsx', import.meta.url))).toBe(false)
  })
})

describe('what happens later, by itself', () => {
  const target = (): { x: bigint; y: bigint; z: bigint } => ({ ...home, x: home.x + 40n })
  const exitCoord = (1n << 200n) + 7n
  const stop = (height: number, coord: bigint) => ({ height, kind: 'landfall' as const, coord, distance: 3 })
  const ridePlan = { kind: 'ride' as const, directDistance: 80, station: stop(2, 1n << 201n), exit: stop(7, exitCoord), blocks: 5 }
  const exitAt = (): { x: bigint; y: bigint; z: bigint } => { const { x, y, z } = coordToXyz(exitCoord); return { x, y, z } }
  /** A ride goal as one press leaves it: its exit stop the ride destination. */
  const rideGoal = (): void => {
    useGoal.setState({ goal: { target: target(), plane: 0, label: 'There', plan: ridePlan } })
    useGoal.getState().aim()
    expect(useHyperspace.getState().destination).toBe(7)
    expect(useGoal.getState().goal?.rideSet).toBe(7)
  }
  /** RIDE as the panel completes it: the head and the cursor on the stop, then the destination cleared. */
  const landRide = (): void => {
    useCyberspace.setState({ position: exitAt(), cursor: exitAt(), headPlane: 0, plane: 0, transit: null })
    useHyperspace.getState().setDestination(null)
  }

  it('moved on before the sync finished: the cursor stays where you put it and the goal goes', () => {
    useGoal.getState().planTo(target(), 0, 'There')
    const mine = { ...home, y: home.y + 5n }
    useCyberspace.setState({ cursor: mine })
    synced()
    expect(useCyberspace.getState().cursor).toEqual(mine)
    expect(useGoal.getState().goal).toBeNull()
  })

  it('in a view when the sync finishes: the view is left alone and the goal goes', () => {
    useGoal.getState().planTo(target(), 0, 'There')
    useHyperspace.setState({ viewOwned: true })
    synced()
    expect(useHyperspace.getState().viewOwned).toBe(true)
    expect(useCyberspace.getState().cursor).toEqual(home)
    expect(useGoal.getState().goal).toBeNull()
  })

  it('watching TV when the sync finishes: no VIEW opened under TV (which would end it), and the goal goes', async () => {
    const { useTv } = await import('../useTv')
    useGoal.getState().planTo(target(), 0, 'There')
    expect(useGoal.getState().goal?.plan.kind).toBe('loading')
    useTv.setState({ on: true })
    try {
      synced()
      expect(useTv.getState().on).toBe(true)
      expect(useCyberspace.getState().focus).toBeNull()
      expect(useCyberspace.getState().cursor).toEqual(home)
      expect(useGoal.getState().goal).toBeNull()
    } finally {
      useTv.setState({ on: false })
    }
  })

  it('a sync that finishes after LATER_MS sets nothing', () => {
    useGoal.getState().planTo(target(), 0, 'There')
    const goal = useGoal.getState().goal!
    useGoal.setState({ goal: { ...goal, pending: { ...goal.pending!, at: Date.now() - LATER_MS - 1 } } })
    synced()
    expect(useCyberspace.getState().cursor).toEqual(home)
    expect(useGoal.getState().goal).toBeNull()
  })

  it('a ride landing on the exit stop lines up the last mile, once', () => {
    rideGoal()
    landRide()
    expect(useGoal.getState().goal?.landed).toBe(true)
    expect(useCyberspace.getState().cursor).toEqual(target())
    // A later change does not line it up again.
    useCyberspace.setState({ cursor: exitAt() })
    useCyberspace.setState({ position: exitAt() })
    expect(useCyberspace.getState().cursor).toEqual(exitAt())
  })

  it('landing in a view or while exploring waits for it to end', () => {
    rideGoal()
    useHyperspace.setState({ viewOwned: true })
    landRide()
    expect(useCyberspace.getState().cursor).toEqual(exitAt())
    useHyperspace.setState({ viewOwned: false })
    expect(useCyberspace.getState().cursor).toEqual(target())
    // The ride's look let go with the pad in the old HOP: the last mile's VIEW is MAIN's, with the hotbar and the BAG
    // (owner, 2026-12-18: "I have no hotbar ... The bag is also gone").
    expect(useCyberspace.getState().viewing()).toBe(true)
    expect(useViewToggle.getState().fromMain).toBe(true)

    useCyberspace.setState({ position: { ...home }, cursor: { ...home } })
    rideGoal()
    useCyberspace.setState({ exploreIndex: 0 })
    landRide()
    expect(useCyberspace.getState().cursor).toEqual(exitAt())
    useCyberspace.setState({ exploreIndex: null })
    expect(useCyberspace.getState().cursor).toEqual(target())
  })

  it('CLEAR DESTINATION drops the goal: landing on that stop later lines nothing up', () => {
    rideGoal()
    clearRideDestination()
    expect(useGoal.getState().goal).toBeNull()
    useCyberspace.setState({ position: exitAt(), cursor: exitAt() })
    expect(useCyberspace.getState().cursor).toEqual(exitAt())
  })

  it('another destination replacing it drops the goal; a refused set drops it too', () => {
    rideGoal()
    useHyperspace.getState().setDestination(9)
    expect(useGoal.getState().goal).toBeNull()
    useGoal.setState({ goal: { target: target(), plane: 0, label: 'There', plan: ridePlan } })
    useGoal.getState().aim()
    expect(useHyperspace.getState().destination).toBe(9)
    expect(useGoal.getState().goal).toBeNull()
  })

  it('a WALK step landing on the exit stop is no ride: WALK goes on, nothing lined up', () => {
    rideGoal()
    useCyberspace.setState({ walking: true })
    useCyberspace.setState({ position: exitAt(), cursor: exitAt() })
    expect(useCyberspace.getState().walking).toBe(true)
    expect(useCyberspace.getState().cursor).toEqual(exitAt())
    expect(useGoal.getState().goal?.arrived).toBeUndefined()
  })

  it('X calling the cursor home from the goal drops it', () => {
    synced()
    useGoal.getState().planTo(target(), 0, 'There')
    expect(useCyberspace.getState().cursor).toEqual(target())
    useCyberspace.getState().cancel()
    expect(useCyberspace.getState().cursor).toEqual(home)
    expect(useGoal.getState().goal).toBeNull()
  })

  it('switching identity drops the goal', () => {
    synced()
    useGoal.getState().planTo(target(), 0, 'There')
    expect(useGoal.getState().goal).not.toBeNull()
    useCyberspace.setState({ identity: { pubkey: 'b'.repeat(64), npub: 'npub1other' } })
    expect(useGoal.getState().goal).toBeNull()
  })
})
