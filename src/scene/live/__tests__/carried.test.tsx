/** What others carry (LiveScene.tsx): a name out of a message is never more than a name, and one bad body takes nobody else's with it. */
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Box3, Group, type InstancedMesh, type Mesh } from 'three'

const bad = vi.hoisted(() => ({ render: '', frame: '' }))
vi.mock('../ShipBody', async (real) => {
  const it = await real<typeof import('../ShipBody')>()
  const { useBodyFrame } = await import('../BodyGuard')
  const { createElement: h, Fragment } = await import('react')
  return { ...it, ShipBody: (p: Parameters<typeof it.ShipBody>[0]) => {
    const step = p.read().ship?.[1]
    if (bad.render && step === 99) throw new Error(bad.render)
    useBodyFrame(() => { if (bad.frame && p.read().ship?.[1] === 98) throw new Error(bad.frame) })
    return h(Fragment, null, h('group', { name: `ship ${p.kind}` }), h(it.ShipBody, p))
  } }
})
vi.mock('../../../lib/blueprint/compilerModel', () => ({ compilerModel: () => new Promise(() => {}) }))

import { readLive, writeLive, type LiveMessage, type ShipState } from '../../../lib/live/message'
import type { Drawn } from '../../../lib/live/viewer'
import { drawnAvatars } from '../../../lib/targets'
import { useLiveDrawn } from '../../../store/liveState'
import { r3fRoot, type R3fRoot } from '../../../test/r3fRoot'
import { drawsItem } from '../HeldThing'
import { LiveCarried } from '../LiveScene'
import { hullsKept } from '../ShipBody'
import { PLAIN, bodyKind, shipBodyOf } from '../shipBodies'

/** What every object in JavaScript has without being given it. */
const BUILT_IN = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', '__defineGetter__', 'isPrototypeOf', 'toLocaleString']
const drawn = (ship: ShipState | null, item = ''): Drawn => ({ origin: { x: 0n, y: 0n, z: 0n }, x: 0, y: 0, z: 0, turn: [0, 0, 0, 1], up: [0, 1, 0], mode: 0, item, itemSize: 1, ship, shipSize: 1, size: 1, opacity: 1, live: 1, source: 'live', cut: false, blending: false })
const id = (n: number): string => String(n).repeat(64)

let r: R3fRoot | null = null
const logged: string[] = []
beforeEach(() => { logged.length = 0; vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { logged.push(a.map(String).join(' ')) }) })
afterEach(async () => {
  await r?.unmount(); r = null
  bad.render = bad.frame = ''
  useLiveDrawn.setState({ drawn: {} })
  for (const k of Object.keys(drawnAvatars)) delete drawnAvatars[k]
  vi.restoreAllMocks()
})

async function scene(people: Record<string, Drawn>): Promise<{ ships: () => string[]; others: () => boolean }> {
  for (const pk of Object.keys(people)) { const parent = new Group(), body = new Group(); parent.add(body); drawnAvatars[pk] = body }
  useLiveDrawn.setState({ drawn: people })
  r = await r3fRoot()
  await r.render(createElement('group', null, createElement('group', { name: 'the world' }), createElement(LiveCarried)))
  for (let i = 0; i < 4; i++) await r.frame()
  const names = (): string[] => { const n: string[] = []; r!.state().scene.traverse((o) => { if (o.name) n.push(o.name) }); return n }
  return { ships: () => names().filter((n) => n.startsWith('ship ')).sort(), others: () => names().includes('the world') }
}

describe('a ship by a name nobody here knows', () => {
  it('passes the reader and comes to one kind, whatever the name: constructor, toString, __proto__', () => {
    for (const name of BUILT_IN) {
      const m = readLive(writeLive({ v: 1, t: 1, g: 0, w: 1_000, p: 0, m: [[0, 0, 0, 0, 3]], s: [name, 1, 0] } as LiveMessage).text)
      expect(m?.s?.[0], name).toBe(name)
      expect(bodyKind(name), name).toBe(PLAIN)
      expect(typeof shipBodyOf(name).geometry, name).toBe('function')
      expect(shipBodyOf(name).engine.at, name).toHaveLength(3)
    }
    expect(bodyKind('skiff')).toBe('skiff')
    for (const no of [undefined, null, 7, {}, ['skiff']]) expect(bodyKind(no)).toBe(PLAIN)
  })
  it('is drawn, with everybody else, and none of the names becomes a key', async () => {
    const people = Object.fromEntries(BUILT_IN.map((n, i) => [id(i), drawn([n, 1, 0])]))
    const s = await scene({ ...people, [id(9)]: drawn(['skiff', 2, 0]) })
    expect(s.ships()).toEqual([...BUILT_IN.map(() => `ship ${PLAIN}`), 'ship skiff'])
    expect(logged.filter((l) => l.includes('live movement'))).toEqual([])
    expect(hullsKept().every((k) => k === PLAIN || k === 'skiff')).toBe(true)
  })
  it('keeps two hulls at most, through thousands of different names', async () => {
    const one = drawn(['skiff', 1, 0])
    const s = await scene({ [id(1)]: one })
    for (let i = 0; i < 3_000; i++) { expect(bodyKind(`ship-${i}`)).toBe(PLAIN); shipBodyOf(`ship-${i}`) }
    for (let i = 0; i < 200; i++) { one.ship = [`ship-${i}`, 1, 0]; await r!.frame() }
    expect(s.ships()).toEqual([`ship ${PLAIN}`])
    expect(hullsKept().length).toBeLessThanOrEqual(2)
  })
  it('has a flame no longer than a real one, whatever step it says', async () => {
    await scene({ [id(1)]: drawn(['skiff', 255, 100]) })
    for (let i = 0; i < 200; i++) await r!.frame()
    let long = 0
    r!.state().scene.traverse((o) => { if ((o as Mesh).isMesh && o.renderOrder >= 3) long = Math.max(long, o.scale.z) })
    expect(long).toBeGreaterThan(0)
    expect(long).toBeLessThan(12)
    // The Skiff's own fire is one mesh the shader shortens: its length is a share, never past 1, whatever the step.
    let fires = 0
    r!.state().scene.traverse((o) => { const u = ((o as Mesh).material as { uniforms?: Record<string, { value: number }> } | undefined)?.uniforms; if (u?.uLen) { fires++; expect(u.uLen.value).toBeLessThanOrEqual(1); expect(u.uBurn.value).toBeLessThanOrEqual(1); expect(u.uPower.value).toBeLessThanOrEqual(1) } })
    expect(fires).toBe(1)
  })
})

describe('a held thing by a name nobody here knows', () => {
  it('is an empty hand', () => {
    for (const n of BUILT_IN) { expect(drawsItem(n)).toBe(false); expect(drawsItem(`tool:${n}`)).toBe(false) }
  })
})

describe('a body that throws', () => {
  it('while it is drawn goes by itself: the others near you and the world stay', async () => {
    bad.render = 'broken body'
    const s = await scene({ [id(1)]: drawn(['skiff', 99, 0], 'tool:missile'), [id(2)]: drawn(['skiff', 1, 0]) })
    expect(s.ships()).toEqual(['ship skiff'])
    expect(s.others()).toBe(true)
  })
  it('in a frame does the same, and the frames go on', async () => {
    bad.frame = 'broken frame'
    const s = await scene({ [id(1)]: drawn(['skiff', 98, 0]), [id(2)]: drawn(['skiff', 1, 0]) })
    for (let i = 0; i < 5; i++) await r!.frame()
    expect(s.ships()).toEqual(['ship skiff'])
    expect(s.others()).toBe(true)
  })
})

describe("a ship's pieces", () => {
  it('stand where its own model has them, straight under its group, whatever the ship', async () => {
    for (const kind of ['skiff', 'sailfin', PLAIN]) {
      const look = shipBodyOf(kind), b = look.build!(() => ({ on: false, power: 0, burn: 0 }))
      const box = new Box3().setFromObject(b.object), k = look.width / (box.max.x - box.min.x)
      b.object.scale.setScalar(k); b.object.position.set(0, -box.min.y * k, 0); b.object.updateMatrixWorld(true)
      const want: number[][] = []
      b.object.traverse((o) => { if ((o as Mesh).isMesh) want.push(o.matrixWorld.toArray()) })
      await scene({ [id(1)]: drawn([kind, 1, 0]) })
      const got: number[][] = []
      r!.state().scene.updateMatrixWorld(true)
      r!.state().scene.traverse((o) => { if ((o as Mesh).isMesh && !(o as InstancedMesh).isInstancedMesh) got.push(o.matrixWorld.toArray()) })
      expect(want.length, kind).toBeGreaterThan(0)
      expect(got.map((m) => m.map((n) => Math.round(n * 1e5) / 1e5 + 0)), kind).toEqual(want.map((m) => m.map((n) => Math.round(n * 1e5) / 1e5 + 0)))
      b.dispose(); await r!.unmount(); r = null
    }
  })
})
