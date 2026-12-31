/** What people hold (HeldThing.tsx): drawn together, and exactly as ShardMesh draws the one Compiler. */
import { createElement as h } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { Group, Matrix4, Quaternion, Vector3, type BufferGeometry, type InstancedMesh, type Material, type Mesh, type Object3D, type ShaderMaterial } from 'three'
import { compilerModel } from '../../../lib/blueprint/compilerModel'
import type { Drawn } from '../../../lib/live/viewer'
import { sceneStamp } from '../../../lib/frameGate'
import { drawnAvatars } from '../../../lib/targets'
import { useLiveDrawn } from '../../../store/liveState'
import { r3fRoot, type R3fRoot } from '../../../test/r3fRoot'
import { GlowWorldCanvas } from '../../PointBillboards'
import { ShardMesh } from '../../ShardMesh'
import { HeldThings, type PutInHand } from '../HeldThing'
import { LiveCarried } from '../LiveScene'

let r: R3fRoot | null = null
let tick = 0
afterEach(async () => { await r?.unmount(); r = null; useLiveDrawn.setState({ drawn: {} }); for (const k of Object.keys(drawnAvatars)) delete drawnAvatars[k] })
async function draw(node: JSX.Element, frames = 6): Promise<Object3D> {
  r ??= await r3fRoot()
  await r.render(h(GlowWorldCanvas, null, node))
  ;(r.state().gl as unknown as { info: unknown }).info = { render: { get frame() { return tick } } }
  await go(frames)
  return r.state().scene
}
async function go(frames: number): Promise<void> { for (let i = 0; i < frames; i++) { tick++; await r!.frame(); await new Promise((f) => setTimeout(f, 0)) } }
const each = (n: number, item = 'tool:compiler') => (put: PutInHand): void => { for (let i = 0; i < n; i++) put(String(i), item, 1, new Vector3(i, 0, -5)) }
const tools = (s: Object3D): InstancedMesh[] => { const out: InstancedMesh[] = []; s.traverse((o) => { if ((o as InstancedMesh).isInstancedMesh && o.visible) out.push(o as InstancedMesh) }); return out }
const kind = (o: Object3D): string => {
  const m = (o as Mesh).material as ShaderMaterial, x = o as Partial<{ isPoints: boolean; isLine: boolean }>
  return x.isPoints ? 'dots' : x.isLine ? 'lines' : m.uniforms?.uRadius ? 'halos' : m.uniforms?.uSize ? 'cores' : 'faces'
}
const DRAWN_BY = ['transparent', 'opacity', 'depthWrite', 'depthTest', 'side', 'toneMapped', 'fog', 'forceSinglePass', 'vertexColors', 'blending', 'blendSrc', 'blendDst', 'blendSrcAlpha', 'blendDstAlpha', 'blendEquation'] as const
const look = (m: Material): unknown[] => DRAWN_BY.map((k) => (m as unknown as Record<string, unknown>)[k])

/** Every place something is drawn at, in the hand's own frame, with its colour and what sizes it, rounded and sorted. */
function places(o: Object3D, m: Matrix4, as: string): string[] {
  const g = (o as Mesh).geometry as BufferGeometry, u = ((o as Mesh).material as ShaderMaterial).uniforms
  const offs = g.getAttribute('aOffset'), at = offs ?? g.getAttribute('position'), col = g.getAttribute(offs ? 'aColor' : 'color')
  const k = Math.hypot(m.elements[0], m.elements[1], m.elements[2]), v = new Vector3(), out: string[] = []
  const each = g.getAttribute('aHalo') ?? g.getAttribute('aSize'), stack = g.getAttribute('aStack')
  const say = (i: number): void => {
    v.fromBufferAttribute(at as never, i).applyMatrix4(m)
    const sizes = as === 'halos' ? (each ? [each.getX(i) * k, each.getY(i) * k, each.getZ(i)] : [u.uRadius.value * k, u.uCore.value * k, u.uStrength.value])
      : as === 'cores' ? [(each ? each.getX(i) : u.uSize.value) * k] : as === 'dots' ? [stack ? stack.getX(i) : 1] : []
    const seed = as === 'halos' ? [g.getAttribute('aSeed').getX(i)] : []
    out.push([v.x, v.y, v.z, col.getX(i), col.getY(i), col.getZ(i), ...sizes, ...seed].map((n) => (Math.round(n * 1e4) / 1e4 + 0).toFixed(4)).join(' '))
  }
  const index = g.getIndex()
  if (offs) { const step = o instanceof Object && (o as InstancedMesh).isInstancedMesh ? 4 : 1; for (let i = 0; i < at.count; i += step) say(i) }
  else if (index) for (let i = 0; i < index.count; i++) say(index.getX(i))
  else if (as === 'lines') for (let i = 0; i + 1 < at.count; i++) { say(i); say(i + 1) }
  else for (let i = 0; i < at.count; i++) say(i)
  return out
}

describe('the Compiler in a hand', () => {
  it('is what ShardMesh draws of it, point for point, by materials that draw the same', async () => {
    const shard = (await compilerModel())!
    const scene = await draw(h('group', { name: 'one' }, h(ShardMesh, { shard, world: true, still: true })), 12)
    const inv = new Matrix4()
    const want: Record<string, { at: string[]; look: unknown[]; order: number; draws: number }> = {}
    scene.updateMatrixWorld(true)
    scene.traverse((o) => {
      if (!(o as Mesh).geometry || !o.visible) return
      const as = kind(o), w = (want[as] ??= { at: [], look: look((o as Mesh).material as Material), order: o.renderOrder, draws: 0 })
      w.at.push(...places(o, inv.copy(o.matrixWorld), as)); w.draws++
      expect(look((o as Mesh).material as Material), as).toEqual(w.look)
    })
    expect(Object.keys(want).sort()).toEqual(['cores', 'dots', 'faces', 'halos', 'lines'])
    await r!.unmount(); r = null

    const held = tools(await draw(h(HeldThings, { each: each(1) }), 12))
    expect(held).toHaveLength(5)
    // From the hand back to the Compiler's own units: the tip, the length and the middle are the hand's.
    for (const o of held) {
      const as = kind(o)
      expect(look(o.material as Material), as).toEqual(want[as].look)
      expect(o.renderOrder, as).toBe(want[as].order)
      expect(places(o, new Matrix4(), as).sort(), as).toEqual(want[as].at.sort())
    }
    expect(Object.values(want).reduce((n, w) => n + w.draws, 0)).toBeGreaterThan(12)
  })
  it('is as many draws in twenty hands as in one, and none in an empty hand', async () => {
    let n = 0
    const hands = (put: PutInHand): void => each(n)(put)
    const scene = await draw(h(HeldThings, { each: hands }))
    expect(tools(scene)).toEqual([])
    n = 20; await go(8)
    expect(tools(scene).map((t) => t.count)).toEqual([20, 20, 20, 20, 20])
    const at = new Matrix4()
    tools(scene)[0].getMatrixAt(7, at)
    expect(at.elements[12]).toBeCloseTo(7.62, 0)
    n = 1; await go(1)
    expect(tools(scene).map((t) => t.count)).toEqual([1, 1, 1, 1, 1])
    n = 0; await go(1)
    expect(tools(scene)).toEqual([])
  })
  it('shares out its glow: one far off or behind you has none to spend, and the nearest keep theirs', async () => {
    const hands = (put: PutInHand): void => { for (let i = 0; i < 20; i++) put(String(i), 'tool:compiler', 1, new Vector3(0, 0, 6 - i * 0.5)) }
    const scene = await draw(h(HeldThings, { each: hands }), 40)
    const keep = tools(scene).find((t) => kind(t) === 'halos')!.geometry.getAttribute('aKeep')
    expect(keep.getX(0)).toBe(1)
    expect(keep.getX(19)).toBeLessThan(1)
  })
})

const person = (item: string, over: Partial<Drawn> = {}): Drawn => ({ origin: { x: 0n, y: 0n, z: 0n }, x: 0, y: 0, z: 0, turn: [0, 0, 0, 1], up: [0, 1, 0], mode: 0, item, itemSize: 1, ship: null, shipSize: 0, size: 1, opacity: 1, live: 1, source: 'live', cut: false, blending: false, ...over })
const stand = (pk: string, x: number): Group => { const at = new Group(), body = new Group(); at.add(body); at.position.set(x, 0, -4); drawnAvatars[pk] = body; return at }

describe('the hands of the people near you', () => {
  it('hold what they say, where they stand, and one whose numbers break nothing takes nobody else along', async () => {
    const ann = stand('ann', 3); stand('bob', 5); stand('cat', 7)
    const cat = person('tool:missile')
    Object.defineProperty(cat, 'turn', { get() { throw new Error('bad turn') } })
    useLiveDrawn.setState({ drawn: { cat, ann: person('tool:missile'), bob: person('tool:missile', { opacity: 0.2 }), dan: person('tool:missile'), eve: person('tool:who knows') } })
    const said = console.error; console.error = () => {}
    const scene = await draw(h(LiveCarried))
    console.error = said
    expect(tools(scene).map((t) => t.count)).toEqual([1])
    const m = new Matrix4(), p = new Vector3()
    const where = (): number => { tools(scene)[0].getMatrixAt(0, m); return m.decompose(p, new Quaternion(), new Vector3()), p.x }
    const before = where()
    const stamp = sceneStamp(scene as never, r!.state().camera as never)
    ann.position.x += 2; await go(1)
    expect(where() - before).toBeCloseTo(2, 5)
    expect(stamp).toBeTypeOf('number')
  })
  it('costs the scene nothing for people with empty hands, on foot', async () => {
    const count = (s: Object3D): number => { let n = 0; s.traverse(() => { n++ }); return n }
    stand('ann', 1)
    useLiveDrawn.setState({ drawn: { ann: person('') } })
    const one = count(await draw(h(LiveCarried)))
    const people = Object.fromEntries(Array.from({ length: 20 }, (_, i) => { stand(`p${i}`, i); return [`p${i}`, person('')] }))
    useLiveDrawn.setState({ drawn: people })
    await go(3)
    expect(count(r!.state().scene) - one).toBe(19)
  })
})
