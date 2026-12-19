/**
 * spriteTap.test.ts - the one tap target of every sprite light
 * (scene/sprites/spriteTap.ts), the last in line for a tap: asked with a
 * tap's own ray it answers with the light under it; its click takes the
 * sprite only when nothing else under the tap would (a shard, a hyperjump
 * block, a port dot, at any depth); to every other target it claims nothing,
 * so a port dot keeps its tap and TERRAIN's Q, E and outline never hear of
 * it; in MAIN only a real tap on the light itself is the sprite's.
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Mesh, PerspectiveCamera, Raycaster, Vector2, type Intersection, type Object3D } from 'three'
import type { FieldSprite } from '../spriteField'
import { PICK_NEAR, PICK_PAD_MAIN_MOUSE, PICK_PAD_MAIN_TOUCH, PICK_PAD_MOUSE, PICK_PAD_TOUCH } from '../spritePick'
import { PASS_FADE } from '../spriteLights'
import { GROUND_TAP, SPRITE_TAP, spriteTakesPress, spriteTapJudge, spriteTapTarget, type SpriteTapEvent, type SpriteTapSource } from '../spriteTap'
import { BLOCKS_TAPS } from '../../TapOccluder'
import { nearestTapClaim, softYields, STOP_TAP, stopTakesTap, tapClaimNearer, TAP_SLOP_PX, yieldsTap, type TapHit } from '../../TapTarget'
import { nearestDot, opensUnderTap } from '../../StopField'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const W = 800, H = 600

function camera(): PerspectiveCamera {
  const c = new PerspectiveCamera(50, W / H, 0.1, 1000)
  c.position.set(0, 0, 20)
  c.lookAt(0, 0, 0)
  c.updateMatrixWorld(true)
  c.updateProjectionMatrix()
  return c
}

const sprite = (id: string): FieldSprite => ({ id, idBytes: new Uint8Array(33), lights: 1, reachQ: 200, boidSeed: new Uint8Array(4), side: 'blue', hardness: 6, hue: 128 })
const press = (pointerType: string): Event => ({ type: 'pointerdown', pointerType }) as unknown as Event

/** A scene of lights at these places, each its own sprite, and the target that answers for them. */
function scene(places: Array<[number, number, number]>, opts: { main?: boolean; locked?: boolean } = {}) {
  const cam = camera()
  const event = { current: null as Event | null }
  const mode = { main: opts.main ?? false, locked: opts.locked ?? false }
  const head = new Float32Array(places.length * 3), look = new Float32Array(places.length * 4)
  places.forEach((p, i) => head.set(p, i * 3))
  const sprites = places.map((_, i) => sprite(`s${i}`))
  let n = places.length
  // R3F's own raycaster, the pointer's; `other` is anybody else's (TERRAIN's).
  const ray = new Raycaster()
  const hidden = { now: false }
  const src: SpriteTapSource = {
    count: () => n, head, look, matrix: () => IDENTITY, spriteOf: (k) => sprites[k] ?? null,
    view: () => ({ camera: cam, size: { height: H }, raycaster: ray, internal: { lastEvent: event } }),
    main: () => mode.main, locked: () => mode.locked, hidden: () => hidden.now,
  }
  const target = spriteTapTarget(src)
  const mesh = new Mesh()
  mesh.raycast = target.raycast as Mesh['raycast']
  mesh.userData = target.userData
  const aim = (x: number, y: number): void => { ray.setFromCamera(new Vector2(x / (W / 2), -(y / (H / 2))), cam) }
  /** A ray `x`, `y` CSS pixels right of and under the view's middle, asked of the target. */
  const cast = (x: number, y: number): Intersection[] => {
    aim(x, y)
    const hits: Intersection[] = []
    mesh.raycast(ray, hits)
    return hits
  }
  /** Where a place stands on screen, CSS pixels from the middle. */
  const screen = (p: [number, number, number]): [number, number] => {
    const f = (H / 2) * cam.projectionMatrix.elements[5]
    return [(p[0] / (20 - p[2])) * f, -(p[1] / (20 - p[2])) * f]
  }
  const taken = vi.fn(), claimed = vi.fn(), stop = vi.fn()
  const click = target.click(taken, claimed)
  /**
   * A whole tap at `x`, `y`: the press, then the click, with `others` under it too. Says whether the sprite took it.
   */
  const tap = (x: number, y: number, others: Array<{ object: { userData?: Record<string, unknown> }; distance: number }> = [], over: { delta?: number; pointer?: string } = {}): boolean => {
    taken.mockClear(); claimed.mockClear(); stop.mockClear()
    event.current = press(over.pointer ?? 'mouse')
    cast(x, y)
    event.current = { type: 'click' } as unknown as Event
    const hits = cast(x, y)
    if (hits.length === 0) return false
    const all = [{ object: mesh, distance: hits[0].distance }, ...others].sort((a, b) => a.distance - b.distance)
    click({ delta: over.delta ?? 0, distance: hits[0].distance, ray: ray.ray, object: mesh, eventObject: mesh, intersections: all, stopPropagation: stop } as SpriteTapEvent)
    // Taken and stopped together, or neither.
    expect(stop.mock.calls.length).toBe(taken.mock.calls.length)
    expect(claimed.mock.calls.length).toBe(taken.mock.calls.length)
    return taken.mock.calls.length === 1
  }
  return { cam, mesh, ray, aim, cast, screen, target, event, mode, tap, taken, hidden, setCount: (k: number) => { n = k } }
}

/** Another tap target under the tap: a shard, an avatar, a chest, whose judge claims at `claims` (null: lets the tap through). */
const other = (distance: number, claims: number | null, data: Record<string, unknown> = {}) => ({ object: { userData: { tapJudge: () => (claims === null ? null : { distance: claims, soft: false }), ...data } }, distance })
const blocks = (distance: number) => ({ object: { userData: { [BLOCKS_TAPS]: true } }, distance })

describe("the sprites' tap target, asked with a tap's ray", () => {
  it('answers with the light under the tap: one hit, where the light stands, and whose light it is', () => {
    const t = scene([[0, 0, 0], [3, 1, -4]])
    const [x, y] = t.screen([3, 1, -4])
    const hits = t.cast(x + 4, y - 3)
    expect(hits.length).toBe(1)
    expect(hits[0].object).toBe(t.mesh)
    expect(hits[0].distance).toBeCloseTo(Math.hypot(3, 1, 24), 1)
    expect(hits[0].point.distanceTo(t.ray.ray.origin)).toBeCloseTo(hits[0].distance, 5)
    expect(t.target.picked()?.id).toBe('s1')
    expect(t.cast(2, 2)[0].distance).toBeCloseTo(20, 1)
    expect(t.target.picked()?.id).toBe('s0')
  })

  it('a tap on nothing answers nothing, and forgets the last sprite', () => {
    const t = scene([[0, 0, 0]])
    expect(t.cast(0, 0).length).toBe(1)
    expect(t.cast(PICK_PAD_MOUSE + 6, 0)).toEqual([])
    expect(t.target.picked()).toBe(null)
  })

  it("a finger gets a fingertip's allowance, a mouse its own: as the press said", () => {
    const t = scene([[0, 0, 0]])
    const between = (PICK_PAD_MOUSE + PICK_PAD_TOUCH) / 2
    expect(t.cast(between, 0)).toEqual([])
    t.event.current = press('touch')
    expect(t.cast(between, 0).length).toBe(1)
    // The click that follows says nothing of its pointer on some browsers: the press's word stands.
    t.event.current = { type: 'click' } as unknown as Event
    expect(t.cast(between, 0).length).toBe(1)
    t.event.current = press('mouse')
    expect(t.cast(between, 0)).toEqual([])
  })

  it('a wheel turn is a zoom, never a tap; and past the ray\'s reach there is no hit', () => {
    const t = scene([[0, 0, 0]])
    t.event.current = { type: 'wheel' } as unknown as Event
    expect(t.cast(0, 0)).toEqual([])
    t.event.current = null
    t.ray.far = 10
    expect(t.cast(0, 0)).toEqual([])
  })

  it('with no light drawn it reads nothing at all', () => {
    const view = vi.fn(), matrix = vi.fn(), main = vi.fn(), locked = vi.fn()
    const target = spriteTapTarget({ count: () => 0, head: [], look: [], matrix, spriteOf: () => null, view, main, locked })
    const hits: Intersection[] = []
    target.raycast.call(new Mesh(), new Raycaster(), hits)
    expect(hits).toEqual([])
    expect(target.picked()).toBe(null)
    for (const f of [view, matrix, main, locked]) expect(f).not.toHaveBeenCalled()
    expect(spriteTakesPress({ x: 0, y: 0 }, new Raycaster(), [Object.assign(new Mesh(), { userData: target.userData })], 100)).toBe(false)
    for (const f of [view, matrix]) expect(f).not.toHaveBeenCalled()
  })

  it('a light that has all but gone out beside the eye takes no tap: PICK_NEAR is in the shader\'s own units, inside its fade', () => {
    // The shader puts a light out only at the eye, between PASS_FADE[0] and PASS_FADE[1] of view depth, render units, as a ray's distance is.
    expect(PICK_NEAR).toBeGreaterThan(PASS_FADE[0])
    expect(PICK_NEAR).toBeLessThan(PASS_FADE[1])
    // Lit a tenth or more where a tap is taken (the shader's smoothstep).
    const u = (PICK_NEAR - PASS_FADE[0]) / (PASS_FADE[1] - PASS_FADE[0])
    expect(u * u * (3 - 2 * u)).toBeGreaterThan(0.1)
    expect(scene([[0, 0, 20 - PICK_NEAR * 0.9]]).cast(0, 0)).toEqual([])
    expect(scene([[0, 0, 20 - PICK_NEAR * 1.2]]).cast(0, 0).length).toBe(1)
  })
})

describe('a sprite is the last thing a tap is for', () => {
  it('alone under the tap, it takes it', () => {
    const t = scene([[0, 0, 0]])
    expect(t.tap(3, 2)).toBe(true)
    expect(t.taken.mock.calls[0][0].id).toBe('s0')
  })

  it('a light in front of a shard: the shard has the tap, however far behind the light it is, and by the widest reach', () => {
    const t = scene([[0, 0, 0]])
    // The light is 20 away; the shard's box is met at 55 and it draws at 60. The tap is a fingertip off the light.
    expect(t.tap(PICK_PAD_TOUCH - 2, 0, [other(55, 60)], { pointer: 'touch' })).toBe(false)
    expect(t.tap(0, 0, [other(55, 60)])).toBe(false)
    // And a shard in front of the light, its box met first: it has it too.
    expect(t.tap(0, 0, [other(5, 8)])).toBe(false)
    // An avatar, a chest, a coin, a message are targets with a judge as a shard is.
    expect(t.tap(0, 0, [other(30, 30, { tapPriority: 'mark' })])).toBe(false)
    expect(t.tap(0, 0, [other(30, 30, { tapPriority: 'box' })])).toBe(false)
  })

  it('a shard that would not take the tap leaves it to the sprite: its box hit but nothing it draws, or hidden by blocks', () => {
    const t = scene([[0, 0, 0]])
    // Its judge lets the tap through (a large shard's box, the tap on air inside it; your own avatar).
    expect(t.tap(0, 0, [other(15, null)])).toBe(true)
    // What it draws is behind blocks, themselves behind the light.
    expect(t.tap(0, 0, [other(25, 40), blocks(30)])).toBe(true)
    // Blocks behind both hide neither: the shard has it.
    expect(t.tap(0, 0, [other(25, 40), blocks(50)])).toBe(false)
  })

  it('a light in front of a hyperjump block: the block has the tap', () => {
    const t = scene([[0, 0, 0]])
    const cube = { object: { userData: { height: 500000, tapPriority: STOP_TAP } }, distance: 45 }
    expect(t.tap(0, 0, [cube])).toBe(false)
    expect(t.tap(PICK_PAD_TOUCH, 0, [cube], { pointer: 'touch' })).toBe(false)
    // Nor is the shard the block stands in kept from leaving it the tap by a light in front (TapTarget stopTakesTap).
    const hits = [{ object: t.mesh, distance: 20 }, cube] as unknown as TapHit[]
    expect(stopTakesTap(hits, () => false)).toBe(true)
  })

  it('a port dot with a sprite behind it, or in front of it: the dot has the tap', () => {
    const t = scene([[0, 0, 0]])
    const dots = new Mesh()
    dots.userData = { tapPriority: STOP_TAP }
    // The sprite's own click leaves it (the dot at 8, in front; at 60, behind).
    expect(t.tap(0, 0, [{ object: dots, distance: 8 }])).toBe(false)
    expect(t.tap(0, 0, [{ object: dots, distance: 60 }])).toBe(false)
    // And the dot's click (StopField pick) is not put off by the sprite: nothing "opens" under it, and its dots are not ended by a light in front.
    t.aim(0, 0)
    const front = [{ object: dots, distance: 8, index: 4, distanceToRay: 0.1 }, { object: t.mesh, distance: 20 }] as unknown as Intersection[]
    const behind = [{ object: t.mesh, distance: 20 }, { object: dots, distance: 60, index: 4, distanceToRay: 0.1 }] as unknown as Intersection[]
    for (const list of [front, behind]) {
      expect(opensUnderTap(list, t.ray.ray, null)).toBe(false)
      expect(nearestDot(list, dots)).toBe(4)
    }
    // Even were a sprite's judge to claim one day, its mark keeps it out of what opens under a dot.
    const claiming = [{ object: { userData: { tapJudge: () => ({ distance: 20, soft: false }), tapPriority: SPRITE_TAP } }, distance: 20 }] as unknown as Intersection[]
    expect(opensUnderTap(claiming, t.ray.ray, null)).toBe(false)
  })

  it('blocks in front of the light hide it; blocks behind it do not', () => {
    const t = scene([[0, 0, 0]])
    expect(t.tap(0, 0, [blocks(12)])).toBe(false)
    expect(t.tap(0, 0, [blocks(30)])).toBe(true)
  })

  it('over the planet: a light in front of the ground keeps its tap, one behind or under it does not', () => {
    const t = scene([[0, 0, 0]])
    const earth = { object: { userData: { tapPriority: GROUND_TAP } }, distance: 900 }
    expect(t.tap(0, 0, [earth])).toBe(true)
    // Behind it or under it the light is not met at all.
    t.hidden.now = true
    expect(t.tap(0, 0, [earth])).toBe(false)
    expect(t.cast(0, 0)).toEqual([])
  })

  it('a drag is the camera\'s', () => {
    const t = scene([[0, 0, 0]])
    expect(t.tap(0, 0, [], { delta: TAP_SLOP_PX + 1 })).toBe(false)
    expect(t.tap(0, 0, [], { delta: TAP_SLOP_PX })).toBe(true)
  })

  it('a click takes only the sprite the press was on: a press on something else cannot become a sprite\'s', () => {
    const t = scene([[0, 0, 0], [6, 0, 0]])
    const click = t.target.click(t.taken, () => {})
    const fire = (x: number, y: number): number => {
      t.taken.mockClear()
      t.event.current = { type: 'click' } as unknown as Event
      const hits = t.cast(x, y)
      if (hits.length) click({ delta: 0, distance: hits[0].distance, ray: t.ray.ray, object: t.mesh, intersections: [{ object: t.mesh, distance: hits[0].distance }], stopPropagation: () => {} })
      return t.taken.mock.calls.length
    }
    const [x1] = t.screen([6, 0, 0])
    // Pressed on empty space (the captured mouse mined a block there), the click's ray on a light: nothing.
    t.event.current = press('mouse'); t.cast(120, 120)
    expect(fire(0, 0)).toBe(0)
    // Pressed on one sprite, let go on another: nothing.
    t.event.current = press('mouse'); t.cast(x1, 0)
    expect(fire(0, 0)).toBe(0)
    // Pressed and let go on the same one: taken.
    t.event.current = press('mouse'); t.cast(0, 0)
    expect(fire(1, 1)).toBe(1)
  })
})

describe('to every other target a sprite claims nothing', () => {
  it('its judge answers null, and it is marked as the last in line', () => {
    const t = scene([[0, 0, 0]])
    expect(spriteTapJudge(null, 7)).toBe(null)
    expect(t.mesh.userData.tapPriority).toBe(SPRITE_TAP)
    expect(t.mesh.userData.tapJudge).toBe(spriteTapJudge)
    expect(t.mesh.userData.aimAt).toBeUndefined()
  })

  it('no target gives way to it: not your own avatar, not a fog, not a finger held in VIEW', () => {
    const t = scene([[0, 0, 0]])
    t.aim(0, 0)
    const self = new Mesh()
    const hits = [{ object: t.mesh, distance: 20 }, { object: self, distance: 30 }] as unknown as TapHit[]
    expect(yieldsTap(hits, self, t.ray.ray)).toBe(false)
    expect(softYields(hits, self, t.ray.ray, 30)).toBe(false)
    expect(nearestTapClaim(t.ray, [t.mesh] as Object3D[])).toBe(null)
  })
})

describe('MAIN: a tap is mining', () => {
  const objects = (t: ReturnType<typeof scene>): Object3D[] => [t.mesh]

  it('Q with a light on the cross mines the block behind it; so do E and the captured mouse, and the outline never flickers', () => {
    const t = scene([[0, 0, 0]], { main: true })
    t.aim(0, 0)
    // What TERRAIN asks for the outline (a few times a second), Q, E and the captured press: every target's claim.
    // The light is 20 away, dead on the cross, the block 25 away: nothing claims, the block is aimed at and mined.
    expect(tapClaimNearer(t.ray, objects(t), 25)).toBe(false)
    // A press with no place of its own (Q, E, the captured mouse: `at` null) is never the sprite's.
    expect(spriteTakesPress(null, t.ray, objects(t), 25)).toBe(false)
    // Out of MAIN the same holds.
    t.mode.main = false
    expect(tapClaimNearer(t.ray, objects(t), 25)).toBe(false)
  })

  it('TERRAIN asks the sprites once, for the press alone, with the press\'s own place', () => {
    const src = readFileSync(join(process.cwd(), 'src/scene/TerrainLayer.tsx'), 'utf8')
    expect(src.split('spriteTakesPress(').length - 1).toBe(1)
    expect(src).toContain("act.kind === 'mine' && spriteTakesPress(act.at, ray,")
  })

  it('a real tap on the light itself is the sprite\'s and mines nothing behind it; a block in front of the light is mined', () => {
    const t = scene([[0, 0, 0]], { main: true })
    const at = { x: 0, y: 0 }
    t.aim(0, 0)
    expect(spriteTakesPress(at, t.ray, objects(t), 25)).toBe(true)
    expect(spriteTakesPress(at, t.ray, objects(t), 12)).toBe(false)
    expect(t.tap(0, 0, [blocks(25)])).toBe(true)
    expect(t.tap(0, 0, [blocks(12)])).toBe(false)
  })

  it('a finger held while TERRAIN asks for its outline: press, the cross\'s ray asked of every target, then the click, and the sprite is taken', () => {
    // The light is off the cross (the view's middle), where the finger is.
    const t = scene([[4, 2, 0]], { main: true })
    const [x, y] = t.screen([4, 2, 0])
    const terrain = new Raycaster()
    t.event.current = press('touch')
    expect(t.cast(x, y).length).toBe(1)
    // 150 ms on, the finger still down (the last event is still the press): the outline's check, along the cross's ray.
    terrain.setFromCamera(new Vector2(0, 0), t.cam)
    expect(tapClaimNearer(terrain, objects(t), 25)).toBe(false)
    const asked: Intersection[] = []
    t.mesh.raycast(terrain, asked)
    expect(asked).toEqual([])
    // The lift, and its click.
    t.event.current = { type: 'click' } as unknown as Event
    const hits = t.cast(x, y)
    // TERRAIN's own ray for the press, between the click's ray and its handler or after it: no matter.
    terrain.setFromCamera(new Vector2(x / (W / 2), -(y / (H / 2))), t.cam)
    expect(spriteTakesPress({ x, y }, terrain, objects(t), 25)).toBe(true)
    const taken = vi.fn()
    t.target.click(taken, () => {})({ delta: 0, distance: hits[0].distance, ray: t.ray.ray, object: t.mesh, intersections: [{ object: t.mesh, distance: hits[0].distance }, blocks(25)], stopPropagation: () => {} })
    expect(taken).toHaveBeenCalledTimes(1)
    expect(taken.mock.calls[0][0].id).toBe('s0')
    // And a question along a ray that is on the light is still only a question: a press elsewhere stays a press elsewhere.
    t.event.current = press('touch')
    t.cast(-200, -150)
    t.mesh.raycast(terrain, [])
    t.event.current = { type: 'click' } as unknown as Event
    const again = t.cast(x, y)
    const none = vi.fn()
    t.target.click(none, () => {})({ delta: 0, distance: again[0].distance, ray: t.ray.ray, object: t.mesh, intersections: [{ object: t.mesh, distance: again[0].distance }], stopPropagation: () => {} })
    expect(none).not.toHaveBeenCalled()
  })

  it('the press and the click agree: where the click leaves the tap to something else, the press mines as before', () => {
    const t = scene([[0, 0, 0]], { main: true })
    const at = { x: 0, y: 0 }
    /** Another thing in the scene the ray meets `distance` along it, with these marks. */
    const thing = (distance: number, data: Record<string, unknown>): Object3D => {
      const m = new Mesh()
      m.userData = data
      m.raycast = ((_r: Raycaster, hits: Intersection[]) => { hits.push({ distance, object: m } as unknown as Intersection) }) as Mesh['raycast']
      return m
    }
    const both = (o: Object3D, distance: number, block: number): [boolean, boolean] => {
      const clicked = t.tap(0, 0, [{ object: o, distance }, blocks(block)])
      t.aim(0, 0)
      return [spriteTakesPress(at, t.ray, [t.mesh, o], block), clicked]
    }
    // A hyperjump block between the light and the block, and one behind the block: the click leaves it, so the press mines.
    expect(both(thing(22, { tapPriority: STOP_TAP }), 22, 25)).toEqual([false, false])
    expect(both(thing(40, { tapPriority: STOP_TAP }), 40, 25)).toEqual([false, false])
    // A shard that draws in front of the block: its tap. Behind the block it is hidden, and the sprite has the tap.
    expect(both(thing(22, { tapJudge: () => ({ distance: 23, soft: false }) }), 22, 25)).toEqual([false, false])
    expect(both(thing(22, { tapJudge: () => ({ distance: 40, soft: false }) }), 22, 25)).toEqual([true, true])
    // A shard's box with nothing drawn under the tap, and the planet's body: the sprite's.
    expect(both(thing(22, { tapJudge: () => null }), 22, 25)).toEqual([true, true])
    expect(both(thing(900, { tapPriority: GROUND_TAP }), 900, 25)).toEqual([true, true])
    // A light under the ground is not met at all: no hit for the click, and the press mines.
    t.hidden.now = true
    expect(t.cast(0, 0)).toEqual([])
    expect(spriteTakesPress(at, t.ray, [t.mesh], 25)).toBe(false)
  })

  it('its reach is tighter in MAIN: a tap a fingertip off the light mines', () => {
    const t = scene([[0, 0, 0]], { main: true })
    const at = { x: 0, y: 0 }
    t.event.current = press('touch')
    const off = (PICK_PAD_MAIN_TOUCH + PICK_PAD_TOUCH) / 2
    expect(PICK_PAD_MAIN_TOUCH).toBeLessThan(PICK_PAD_TOUCH)
    expect(PICK_PAD_MAIN_MOUSE).toBeLessThan(PICK_PAD_MOUSE)
    expect(t.cast(off, 0)).toEqual([])
    expect(spriteTakesPress(at, t.ray, objects(t), 25)).toBe(false)
    expect(t.cast(PICK_PAD_MAIN_TOUCH - 2, 0).length).toBe(1)
    expect(spriteTakesPress(at, t.ray, objects(t), 25)).toBe(true)
    // Out of MAIN that fingertip is the sprite's.
    t.mode.main = false
    expect(t.cast(off, 0).length).toBe(1)
  })

  it('with the mouse captured the press mines at the cross: the sprite takes nothing, press or click', () => {
    const t = scene([[0, 0, 0]], { main: true, locked: true })
    expect(t.cast(0, 0)).toEqual([])
    expect(t.tap(0, 0)).toBe(false)
    expect(spriteTakesPress({ x: 0, y: 0 }, t.ray, objects(t), 25)).toBe(false)
    // Captured out of MAIN (WALK) the cross taps it, as it taps a shard.
    t.mode.main = false
    expect(t.tap(0, 0)).toBe(true)
  })
})
