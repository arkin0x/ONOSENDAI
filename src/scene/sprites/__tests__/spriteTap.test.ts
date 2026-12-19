/**
 * spriteTap.test.ts - the one tap target of every sprite light
 * (scene/sprites/spriteTap.ts): asked with a tap's own ray it answers with
 * the light under it, as one hit where that light stands; it stands among the
 * scene's tap targets, so blocks in front hide it, a mark under the same tap
 * keeps it, and TERRAIN mines nothing behind a sprite the tap takes; with no
 * light drawn it reads nothing.
 */
import { describe, expect, it, vi } from 'vitest'
import { Mesh, PerspectiveCamera, Raycaster, Vector2, type Intersection, type Object3D } from 'three'
import type { FieldSprite } from '../spriteField'
import { PICK_PAD_MOUSE, PICK_PAD_TOUCH } from '../spritePick'
import { spriteTapClick, spriteTapJudge, spriteTapRaycast, type SpriteTapSource } from '../spriteTap'
import { BLOCKS_TAPS } from '../../TapOccluder'
import { nearestTapClaim, tapClaimNearer, TAP_SLOP_PX } from '../../TapTarget'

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

/** A scene of lights at these places, each its own sprite, and the target that answers for them. */
function target(places: Array<[number, number, number]>, event: { current: Event | null } = { current: null }) {
  const cam = camera()
  const head = new Float32Array(places.length * 3), look = new Float32Array(places.length * 4)
  places.forEach((p, i) => head.set(p, i * 3))
  const sprites = places.map((_, i) => sprite(`s${i}`))
  let n = places.length
  const src: SpriteTapSource = {
    count: () => n, head, look, matrix: () => IDENTITY, spriteOf: (k) => sprites[k] ?? null,
    view: () => ({ camera: cam, size: { height: H }, internal: { lastEvent: event } }),
  }
  const picked = { current: null as FieldSprite | null }
  const mesh = new Mesh()
  mesh.raycast = spriteTapRaycast(src, picked) as Mesh['raycast']
  mesh.userData = { tapJudge: spriteTapJudge }
  const ray = new Raycaster()
  /** A tap `x`, `y` CSS pixels right of and under the view's middle. */
  const cast = (x: number, y: number): Intersection[] => {
    ray.setFromCamera(new Vector2((x / (W / 2)), -(y / (H / 2))), cam)
    const hits: Intersection[] = []
    mesh.raycast(ray, hits)
    return hits
  }
  /** Where a place stands on screen, CSS pixels from the middle. */
  const screen = (p: [number, number, number]): [number, number] => {
    const v = { x: p[0], y: p[1], z: p[2] }
    const depth = 20 - v.z
    const f = (H / 2) * cam.projectionMatrix.elements[5]
    return [(v.x / depth) * f, -(v.y / depth) * f]
  }
  return { cam, mesh, ray, cast, picked, screen, setCount: (k: number) => { n = k } }
}

describe("the sprites' tap target, asked with a tap's ray", () => {
  it('answers with the light under the tap: one hit, where the light stands, and whose light it is', () => {
    const t = target([[0, 0, 0], [3, 1, -4]])
    const [x, y] = t.screen([3, 1, -4])
    const hits = t.cast(x + 4, y - 3)
    expect(hits.length).toBe(1)
    expect(hits[0].object).toBe(t.mesh)
    expect(hits[0].distance).toBeCloseTo(Math.hypot(3, 1, 24), 1)
    expect(hits[0].point.distanceTo(t.ray.ray.origin)).toBeCloseTo(hits[0].distance, 5)
    expect(t.picked.current?.id).toBe('s1')
    expect(t.cast(2, 2)[0].distance).toBeCloseTo(20, 1)
    expect(t.picked.current?.id).toBe('s0')
  })

  it('a tap on nothing answers nothing, and forgets the last sprite', () => {
    const t = target([[0, 0, 0]])
    expect(t.cast(0, 0).length).toBe(1)
    expect(t.cast(PICK_PAD_MOUSE + 6, 0)).toEqual([])
    expect(t.picked.current).toBe(null)
  })

  it("a finger gets a fingertip's allowance, a mouse its own: as the press said", () => {
    const ev = { current: null as Event | null }
    const t = target([[0, 0, 0]], ev)
    const between = (PICK_PAD_MOUSE + PICK_PAD_TOUCH) / 2
    expect(t.cast(between, 0)).toEqual([])
    ev.current = { type: 'pointerdown', pointerType: 'touch' } as unknown as Event
    expect(t.cast(between, 0).length).toBe(1)
    // The click that follows says nothing of its pointer on some browsers: the press's word stands.
    ev.current = { type: 'click' } as unknown as Event
    expect(t.cast(between, 0).length).toBe(1)
    ev.current = { type: 'pointerdown', pointerType: 'mouse' } as unknown as Event
    expect(t.cast(between, 0)).toEqual([])
  })

  it('a wheel turn is a zoom, never a tap; and past the ray\'s reach there is no hit', () => {
    const ev = { current: { type: 'wheel' } as unknown as Event | null }
    const t = target([[0, 0, 0]], ev)
    expect(t.cast(0, 0)).toEqual([])
    ev.current = null
    t.ray.far = 10
    expect(t.cast(0, 0)).toEqual([])
  })

  it('with no light drawn it reads nothing at all', () => {
    const view = vi.fn()
    const matrix = vi.fn()
    const src: SpriteTapSource = { count: () => 0, head: [], look: [], matrix, spriteOf: () => null, view }
    const picked = { current: sprite('stale') as FieldSprite | null }
    const hits: Intersection[] = []
    spriteTapRaycast(src, picked).call(new Mesh(), new Raycaster(), hits)
    expect(hits).toEqual([])
    expect(picked.current).toBe(null)
    expect(view).not.toHaveBeenCalled()
    expect(matrix).not.toHaveBeenCalled()
  })
})

describe('it stands among the scene\'s tap targets', () => {
  it('TERRAIN mines nothing behind a sprite the tap takes, and still mines a block in front of one (tapClaimNearer)', () => {
    const t = target([[0, 0, 0]])
    t.ray.setFromCamera(new Vector2(0, 0), t.cam)
    const objects = [t.mesh] as Object3D[]
    // The light is 20 away. A block 25 away is behind it: the tap is the sprite's.
    expect(tapClaimNearer(t.ray, objects, 25)).toBe(true)
    // A block 12 away is in front of it: the block is mined.
    expect(tapClaimNearer(t.ray, objects, 12)).toBe(false)
    // Off the sprite altogether: the block is mined.
    t.ray.setFromCamera(new Vector2(0.5, 0.5), t.cam)
    expect(tapClaimNearer(t.ray, objects, 25)).toBe(false)
    // A finger held in VIEW on a sprite is on a thing that opens (ViewTapLayer opensUnder: a claim with no aimAt).
    t.ray.setFromCamera(new Vector2(0, 0), t.cam)
    const claim = nearestTapClaim(t.ray, objects)!
    expect(claim.object).toBe(t.mesh)
    expect(claim.distance).toBeCloseTo(20, 1)
    expect(claim.object.userData.aimAt).toBeUndefined()
  })

  it('its claim is solid, where the light stands', () => {
    expect(spriteTapJudge(null, 7)).toEqual({ distance: 7, soft: false })
  })
})

describe("the target's click", () => {
  const self = { userData: { tapJudge: spriteTapJudge } }
  const make = () => {
    const picked = { current: sprite('s1') as FieldSprite | null }
    const taken = vi.fn(), claimed = vi.fn(), stop = vi.fn()
    const click = spriteTapClick(picked, taken, claimed)
    const fire = (over: { delta?: number; distance?: number; others?: Array<{ object: { userData?: Record<string, unknown> }; distance: number }> } = {}): void => {
      const distance = over.distance ?? 20
      click({ delta: over.delta ?? 0, distance, intersections: [{ object: self, distance }, ...(over.others ?? [])], stopPropagation: stop })
    }
    return { picked, taken, claimed, stop, fire }
  }

  it('takes the sprite its ray met, stops the tap there, and tells the window it meant something', () => {
    const c = make()
    c.fire()
    expect(c.taken).toHaveBeenCalledTimes(1)
    expect(c.taken.mock.calls[0][0].id).toBe('s1')
    expect(c.stop).toHaveBeenCalledTimes(1)
    expect(c.claimed).toHaveBeenCalledTimes(1)
  })

  it('a drag is the camera\'s: nothing taken, and the tap travels on', () => {
    const c = make()
    c.fire({ delta: TAP_SLOP_PX + 1 })
    expect([c.taken.mock.calls.length, c.stop.mock.calls.length, c.claimed.mock.calls.length]).toEqual([0, 0, 0])
    c.fire({ delta: TAP_SLOP_PX })
    expect(c.taken).toHaveBeenCalledTimes(1)
  })

  it('blocks in front of the light hide it: the tap is theirs; blocks behind it do not', () => {
    const c = make()
    c.fire({ others: [{ object: { userData: { [BLOCKS_TAPS]: true } }, distance: 12 }] })
    expect([c.taken.mock.calls.length, c.stop.mock.calls.length]).toEqual([0, 0])
    c.fire({ others: [{ object: { userData: { [BLOCKS_TAPS]: true } }, distance: 30 }] })
    expect(c.taken).toHaveBeenCalledTimes(1)
  })

  it('a star, a coin or a message under the same tap keeps it, unless blocks hide that mark', () => {
    const c = make()
    c.fire({ others: [{ object: { userData: { tapPriority: 'mark' } }, distance: 40 }] })
    expect([c.taken.mock.calls.length, c.stop.mock.calls.length]).toEqual([0, 0])
    c.fire({ others: [{ object: { userData: { tapPriority: 'mark' } }, distance: 40 }, { object: { userData: { [BLOCKS_TAPS]: true } }, distance: 30 }] })
    expect(c.taken).toHaveBeenCalledTimes(1)
  })

  it('with no sprite under the click it does nothing', () => {
    const c = make()
    c.picked.current = null
    c.fire()
    expect([c.taken.mock.calls.length, c.stop.mock.calls.length, c.claimed.mock.calls.length]).toEqual([0, 0, 0])
  })
})
