/**
 * spriteFollow.test.ts - VIEW stays with a sprite (store/spriteFollow.ts): the view's cursor is kept on it as it goes,
 * until the view is taken somewhere else; and ROUTE, which fits the route on the screen and follows from there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publish: vi.fn(async () => ({ ok: true })), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []) }))
vi.mock('../../scene/ViewFly', () => ({ panGesture: { panning: false }, viewRig: { flying: false }, viewOffset: { flown: false } }))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

import type { Sprite } from '../../lib/sprites/resident'
import type { Position } from '../../lib/space'
import { ROUTE_FILL, ROUTE_HALF_HEIGHT_CELLS, routeScale } from '../../lib/sprites/route'
import { FOLLOW_LEAD_MS, endSpriteFollow, followSprite, followStep, resetSpriteFollowForTest, showSpriteRoute, spriteFollowDeps, useSpriteFollow } from '../spriteFollow'
import { useCyberspace } from '../useCyberspace'

const U = 65536
const BASE = 1n << 40n
/** A made-up class 6 sprite whose home's base is BASE on every axis. */
const SPRITE = { id: 'sprite-a', kind: 'resident', n: 6, bx: BASE, by: BASE, bz: BASE, plane: 0, side: 'blue', hardness: 1, hue: 0 } as unknown as Sprite
/** Where it is, gibsons from its base, as the test moves it. */
let along = 10
const deps = { ...spriteFollowDeps }
const placeAt = (g: number): Position => ({ x: BASE + BigInt(g), y: BASE + 5n, z: BASE + 5n })

beforeEach(() => {
  along = 10
  Object.assign(spriteFollowDeps, {
    place: () => ({ sprite: SPRITE, P: [along * U, 5 * U, 5 * U], at: placeAt(along) }),
    route: () => ({ sprite: SPRITE, P: [along * U, 5 * U, 5 * U], points: new Float64Array([0, 5 * U, 5 * U, 40 * U, 5 * U, 5 * U]), last: 900 }),
    aspect: () => 1,
    fov: () => 55,
    steering: () => false,
    now: () => 1_000_000,
  })
  resetSpriteFollowForTest()
  useCyberspace.getState().viewAt(placeAt(along), 0, 'SPRITE A', 3)
})
afterEach(() => { Object.assign(spriteFollowDeps, deps); resetSpriteFollowForTest(); useCyberspace.getState().clearFocus() })

describe('VIEW follows a sprite', () => {
  it('the cursor is kept on the sprite as it goes', () => {
    followSprite('sprite-a', 0, 'SPRITE A')
    along = 30
    followStep()
    expect(useCyberspace.getState().cursor).toEqual(placeAt(30))
    along = 31
    followStep()
    expect(useCyberspace.getState().cursor).toEqual(placeAt(31))
    expect(useSpriteFollow.getState().follow?.aimed).toEqual(placeAt(31))
  })

  it('it is asked where it will be as far on as the camera\'s ease and half a step lag, so the camera arrives with it', () => {
    const asked: number[] = []
    spriteFollowDeps.place = (_id, ms) => { asked.push(ms); return { sprite: SPRITE, P: [0, 0, 0], at: placeAt(12) } }
    followSprite('sprite-a', 0, 'SPRITE A')
    followStep()
    expect(asked).toEqual([1_000_000 + FOLLOW_LEAD_MS])
  })

  it('the pad or a tap moving the cursor ends it, and the cursor stays where it was put', () => {
    followSprite('sprite-a', 0, 'SPRITE A')
    along = 20
    followStep()
    const moved = { ...placeAt(20), y: BASE + 9n }
    useCyberspace.getState().aimView(moved, 0)
    along = 25
    followStep()
    expect(useSpriteFollow.getState().follow).toBe(null)
    expect(useCyberspace.getState().cursor).toEqual(moved)
  })

  it('a pan or a fly ends it', () => {
    followSprite('sprite-a', 0, 'SPRITE A')
    followStep()
    spriteFollowDeps.steering = () => true
    along = 40
    followStep()
    expect(useSpriteFollow.getState().follow).toBe(null)
    expect(useCyberspace.getState().cursor).toEqual(placeAt(10))
  })

  it('looking at anything else, or VIEW ending, ends it', () => {
    followSprite('sprite-a', 0, 'SPRITE A')
    followStep()
    useCyberspace.getState().viewAt(placeAt(500), 0, 'SOMEWHERE', 3)
    along = 40
    followStep()
    expect(useSpriteFollow.getState().follow).toBe(null)
    expect(useCyberspace.getState().cursor).toEqual(placeAt(500))

    useCyberspace.getState().viewAt(placeAt(10), 0, 'SPRITE A', 3)
    followSprite('sprite-a', 0, 'SPRITE A')
    useCyberspace.getState().clearFocus()
    followStep()
    expect(useSpriteFollow.getState().follow).toBe(null)
  })

  it('a far sprite carries the view with it: the view is set down again ahead of the cursor', () => {
    followSprite('sprite-a', 0, 'SPRITE A')
    along = 10 + 8 * 100 * 2 ** 3
    followStep()
    const s = useCyberspace.getState()
    expect(s.cursor).toEqual(placeAt(along))
    expect(s.anchor).toEqual(placeAt(along))
    expect(s.focus?.label).toBe('SPRITE A')
  })
})

describe('ROUTE', () => {
  it('views the middle of the route and the sprite, at the zoom that fits it, and draws the route', () => {
    expect(showSpriteRoute('sprite-a', 'SPRITE A ROUTE')).toBe(true)
    const s = useCyberspace.getState()
    // The route runs 0 to 40 gibsons along x: the middle is 20, the farthest 20 from it.
    expect(s.focus?.label).toBe('SPRITE A ROUTE')
    expect(s.cursor).toEqual(placeAt(20))
    expect(20 / 2 ** s.scaleExp).toBeLessThanOrEqual(ROUTE_FILL * ROUTE_HALF_HEIGHT_CELLS)
    expect(s.scaleExp).toBeGreaterThanOrEqual(SPRITE.n - 3)
    const r = useSpriteFollow.getState().route
    expect(r?.id).toBe('sprite-a')
    expect(r?.points.length).toBe(6)
  })

  it('fits to the camera the phone really has: a wider portrait lens zooms in closer', () => {
    const long = { sprite: SPRITE, P: [along * U, 5 * U, 5 * U] as [number, number, number], points: new Float64Array([0, 5 * U, 5 * U, 40000 * U, 5 * U, 5 * U]), last: 900 }
    Object.assign(spriteFollowDeps, { route: () => long, aspect: () => 412 / 915 })
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    const at55 = useCyberspace.getState().scaleExp
    Object.assign(spriteFollowDeps, { fov: () => 118 })
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    expect(useCyberspace.getState().scaleExp).toBeLessThan(at55)
    expect(useCyberspace.getState().scaleExp).toBe(routeScale(20000, 412 / 915, SPRITE.n - 3, 118))
  })

  it('follows the sprite from there, keeping the route\'s framing', () => {
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    along = 15
    followStep()
    // The sprite went 5 on: so does the view, from the middle of the route.
    expect(useCyberspace.getState().cursor).toEqual(placeAt(25))
  })

  it('a nudge ends the following but the route stays drawn while its VIEW does; another look takes it off', () => {
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    followStep()
    useCyberspace.getState().aimView(placeAt(3), 0)
    followStep()
    expect(useSpriteFollow.getState().follow).toBe(null)
    expect(useSpriteFollow.getState().route).not.toBe(null)
    useCyberspace.getState().viewAt(placeAt(500), 0, 'SOMEWHERE', 3)
    followStep()
    expect(useSpriteFollow.getState().route).toBe(null)
  })

  it('takes in a turn the sprite passes', () => {
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    spriteFollowDeps.route = () => ({ sprite: SPRITE, P: [along * U, 5 * U, 5 * U], points: new Float64Array([0, 5 * U, 5 * U, 40 * U, 5 * U, 5 * U, 41 * U, 6 * U, 5 * U]), last: 901 })
    for (let i = 0; i < 20; i++) followStep()
    expect(useSpriteFollow.getState().route?.last).toBe(901)
    expect(useSpriteFollow.getState().route?.points.length).toBe(9)
  })

  it('when only where it is was known at the press, the route is fitted again once it comes', () => {
    const real = spriteFollowDeps.route
    spriteFollowDeps.route = () => null
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    expect(useCyberspace.getState().cursor).toEqual(placeAt(10))
    expect(useSpriteFollow.getState().route?.last).toBe(-1)
    spriteFollowDeps.route = real
    for (let i = 0; i < 20; i++) followStep()
    expect(useSpriteFollow.getState().route?.last).toBe(900)
    expect(useCyberspace.getState().cursor).toEqual(placeAt(20))
    expect(useSpriteFollow.getState().follow).not.toBe(null)
  })

  it('a zoom chosen while the route was on its way is kept: the route is drawn, the view not fitted again', () => {
    const real = spriteFollowDeps.route
    spriteFollowDeps.route = () => null
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    const chosen = useCyberspace.getState().scaleExp + 2
    useCyberspace.setState({ scaleExp: chosen })
    spriteFollowDeps.route = real
    for (let i = 0; i < 20; i++) followStep()
    expect(useSpriteFollow.getState().route?.last).toBe(900)
    expect(useCyberspace.getState().scaleExp).toBe(chosen)
    expect(useSpriteFollow.getState().follow).not.toBe(null)
  })

  it('a new route is looked at again a whole refresh after it is shown, not sooner', () => {
    let asked = 0
    const real = spriteFollowDeps.route
    spriteFollowDeps.route = (id) => { asked++; return real(id) }
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    for (let i = 0; i < 7; i++) followStep()
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    asked = 0
    for (let i = 0; i < 19; i++) followStep()
    expect(asked).toBe(0)
    followStep()
    expect(asked).toBe(1)
  })

  it('nothing happens while where it is is not known', () => {
    spriteFollowDeps.route = () => null
    spriteFollowDeps.place = () => null
    expect(showSpriteRoute('sprite-a', 'SPRITE A ROUTE')).toBe(false)
    expect(useCyberspace.getState().focus?.label).toBe('SPRITE A')
  })

  it('ending it takes the route off', () => {
    showSpriteRoute('sprite-a', 'SPRITE A ROUTE')
    endSpriteFollow()
    expect(useSpriteFollow.getState()).toMatchObject({ follow: null, route: null })
  })
})
