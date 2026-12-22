/**
 * HeldThing.tsx - what other people hold, at their right hands, by its name
 * on the wire (lib/live/message.ts: `tool:<name>`). One this client has no
 * model for is an empty hand (`drawsItem`).
 *
 * Everybody's are drawn together: a tool is a few draws and a matrix for each
 * hand it is in, whoever and however many hold it (oneDraw.ts). Drawn one by
 * one, twenty Compilers were most of a phone's frame, and as much for hands
 * that were empty. A tool is made the first time somebody holds one.
 */

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useThree, type RenderCallback, type RootState } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, InstancedBufferAttribute, InstancedMesh, LineBasicMaterial, Matrix4, MeshBasicMaterial, Object3D, Quaternion, Vector3, type Material, type ShaderMaterial } from 'three'
import { refKey } from 'sno-core/parts'
import type { ShardModel } from 'sno-core/shards'
import { compilerModel } from '../../lib/blueprint/compilerModel'
import { useResolved } from '../../lib/parts'
import { missileGeometry } from '../../lib/swarm/missileModel'
import { reducedMotionNow } from '../animMotion'
import { glowLimits, haloKey, joinGlow, spendGlow, type HaloEntry } from '../glowBudget'
import { createCoreMaterial, createHaloMaterial, flowHalos, noRaycast } from '../glowHalos'
import { HEADLAMP_FACES, HEADLAMP_LINES } from '../headlamp'
import { SHARD_DOTS, SHARD_POINTS, createDiscMaterial, sizeDisc } from '../pointDisc'
import { GlowTrust, useGlowAllowed } from '../PointBillboards'
import { DOTS_ORDER, OVERLAY_ORDER, basicFaceProps, lineProps } from '../shardFaces'
import { SHARD_FACES_TONE_MAPPED } from '../shardLight'
import { useBodyFrame } from './BodyGuard'
import { drawsInOne, oneDraw } from './oneDraw'

const COMPILER = 'tool:compiler', MISSILE = 'tool:missile'
const ITEMS: readonly string[] = [COMPILER, MISSILE]
export const drawsItem = (item: string): boolean => ITEMS.includes(item)

/** How long an item is drawn, gibsons. */
const LONG = 1.15
/** The most of one tool drawn: more hands than live state draws people (store/liveState.ts). */
const HANDS = 64

let dart: BufferGeometry | null = null
function dartGeometry(): BufferGeometry {
  if (dart) return dart
  const m = missileGeometry()
  dart = new BufferGeometry()
  dart.setAttribute('position', new BufferAttribute(m.positions, 3))
  const colors = new Float32Array(m.colors.length), c = new Color()
  for (let i = 0; i < colors.length; i += 3) { c.setRGB(m.colors[i], m.colors[i + 1], m.colors[i + 2], 'srgb'); colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b }
  dart.setAttribute('color', new BufferAttribute(colors, 3))
  dart.setIndex(m.index)
  dart.center()
  dart.computeBoundingSphere()
  const k = LONG / (2 * dart.boundingSphere!.radius)
  dart.scale(k, k, k)
  return dart
}

/** The scale and shift that bring a shard to LONG gibsons about its own middle. */
function fit(s: ShardModel): { scale: number; middle: [number, number, number] } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const v of s.vertices) for (let k = 0; k < 3; k++) { const at = v.p[k] + (v.t?.[k] ?? 0) / 120; lo[k] = Math.min(lo[k], at); hi[k] = Math.max(hi[k], at) }
  if (!s.vertices.length) return { scale: LONG / 4, middle: [0, 0, 0] }
  const long = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-6)
  return { scale: LONG / long, middle: [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] }
}

/** A tool in no hand yet, from its own units to the hand's: tipped, brought to its length, about its middle. */
function inHand(tip: number, scale: number, middle: readonly [number, number, number]): Matrix4 {
  return new Matrix4().makeRotationFromEuler(new Euler(tip, 0, 0)).scale(new Vector3(scale, scale, scale)).multiply(new Matrix4().makeTranslation(...middle))
}

/** One kind of tool, drawn in every hand it is in: `begin`, `put` for each hand, `end`. */
class Tool {
  readonly parts: InstancedMesh[] = []
  count = 0
  private readonly matrices = new InstancedBufferAttribute(new Float32Array(HANDS * 16), 16)
  constructor(private readonly fitted: Matrix4) {}
  /** One of its draws. `as`: what three draws it as, a mesh when left out. */
  add(geometry: BufferGeometry, material: Material, order: number, as?: 'isPoints' | 'isLineSegments'): void {
    const m = new InstancedMesh(geometry, material, 0)
    m.instanceMatrix = this.matrices
    // three draws instances of anything by the one flag, `isInstancedMesh`; what of, by these.
    if (as) Object.assign(m, { isMesh: false, [as]: true }, as === 'isLineSegments' ? { isLine: true } : {})
    m.frustumCulled = false
    m.renderOrder = order
    m.raycast = noRaycast
    m.visible = false
    this.parts.push(m)
  }
  begin(): void { this.count = 0 }
  /** In the hand at `hand`. The matrix it came to, or null when there are no more to be drawn. */
  put(hand: Matrix4, out: Matrix4): Matrix4 | null {
    if (this.count >= HANDS) return null
    out.multiplyMatrices(hand, this.fitted).toArray(this.matrices.array, this.count++ * 16)
    return out
  }
  end(): void {
    if (this.count) this.matrices.needsUpdate = true
    for (const m of this.parts) { m.count = this.count; m.visible = this.count > 0 }
  }
  dispose(): void { for (const m of this.parts) { (m.material as Material).dispose(); m.dispose() } }
}

const missileTool = (): Tool => {
  const t = new Tool(inHand(-0.9, 1, [0, 0, 0]))
  t.add(dartGeometry(), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, forceSinglePass: true, toneMapped: false, fog: false }), 0)
  return t
}

/** One hand's share of the glow there is to go round (glowBudget.ts). */
interface Lit { entry: HaloEntry; keep: number | null; leave: () => void; seen: number }

/** The Compiler: its parts as ShardMesh draws them in the world, each one draw for every hand. */
class CompilerTool extends Tool {
  private readonly made: ReturnType<typeof oneDraw>
  private readonly disc: ShaderMaterial | null = null
  private readonly core: ShaderMaterial | null = null
  private readonly halo: ShaderMaterial | null = null
  private readonly keeps = new InstancedBufferAttribute(new Float32Array(HANDS).fill(1), 1)
  private readonly lit = new Map<string, Lit>()
  private readonly order: Lit[] = []
  private frame = 0
  constructor(shard: ShardModel, byRef: Parameters<typeof oneDraw>[1], private readonly canvas: object, private readonly trusted: boolean) {
    const { scale, middle } = fit(shard)
    super(inHand(-0.35, scale, middle))
    const made = this.made = oneDraw(shard, byRef)
    if (made.faces) this.add(made.faces, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, toneMapped: SHARD_FACES_TONE_MAPPED, ...basicFaceProps(1, { ghost: false, world: true }), ...HEADLAMP_FACES }), 0)
    if (made.lines) this.add(made.lines, new LineBasicMaterial({ vertexColors: true, toneMapped: false, ...lineProps(1, false), ...HEADLAMP_LINES }), 0, 'isLineSegments')
    if (made.dots) this.add(made.dots, this.disc = createDiscMaterial(SHARD_DOTS, 0.55, true), DOTS_ORDER, 'isPoints')
    if (made.cores) {
      this.core = createCoreMaterial(1, SHARD_POINTS.glow, 1, true)
      this.core.defines.CORE_EACH = ''
      this.add(made.cores, this.core, DOTS_ORDER)
    }
    if (made.halos) {
      this.halo = createHaloMaterial('light', true)
      this.halo.defines.HALO_EACH = ''
      made.halos.setAttribute('aKeep', this.keeps)
      this.add(made.halos, this.halo, OVERLAY_ORDER)
    }
  }
  /** This hand's glow, from the frame it is first in it. */
  light(who: string, at: Matrix4): void {
    let l = this.lit.get(who)
    if (!l) {
      const g = this.made.glow
      const entry: HaloEntry = { key: haloKey(), trusted: this.trusted, count: g.count, radius: g.radius, centre: g.centre, reach: g.reach, object: new Object3D(), kept: 0 }
      this.lit.set(who, l = { entry, keep: null, leave: joinGlow(this.canvas, entry), seen: 0 })
    }
    l.entry.object.matrixWorld.copy(at)
    l.seen = this.frame
    this.order[this.count - 1] = l
  }
  override begin(): void { super.begin(); this.frame++ }
  /** After the hands: the canvas's sizes, and the glow shared out. */
  draw(state: RootState, delta: number, glows: boolean): void {
    this.end()
    for (const [who, l] of this.lit) if (l.seen !== this.frame) { l.leave(); this.lit.delete(who) }
    if (!this.count) return
    const dpr = state.gl.getPixelRatio(), tall = state.size.height, limits = glowLimits()
    if (this.disc) sizeDisc(this.disc, dpr, tall)
    if (this.core) {
      const u = this.core.uniforms
      u.uDpr.value = dpr; u.uBufferHeight.value = tall * dpr; u.uMinPx.value = limits.pointMinPx; u.uMaxPx.value = limits.pointMaxPx
    }
    if (!this.halo) return
    const mesh = this.parts[this.parts.length - 1]
    mesh.visible = glows
    if (!glows) return
    if (!reducedMotionNow()) flowHalos(state.clock.elapsedTime)
    spendGlow(this.canvas, state.gl.info.render.frame, state.camera, state.size.width, tall, limits)
    let sum = 0
    for (let i = 0; i < this.count; i++) {
      const l = this.order[i]
      const want = l.entry.count > 0 ? Math.min(1, l.entry.kept / l.entry.count) : 1
      // Eased as a halo's share is everywhere (PointBillboards.tsx).
      let k = l.keep ?? want
      k += (want - k) * Math.min(1, delta / 0.25)
      if (Math.abs(want - k) < 0.002) k = want
      l.keep = k
      sum += k
      if (this.keeps.array[i] !== k) { this.keeps.array[i] = k; this.keeps.needsUpdate = true }
    }
    const u = this.halo.uniforms
    // Not read by a shader told of each (HALO_EACH): it says to the frame gate (lib/frameGate.ts) that a share has moved.
    u.uKeep.value = sum
    u.uCoreMinPx.value = limits.pointMinPx; u.uCoreMaxPx.value = limits.pointMaxPx
    u.uMinPx.value = limits.smallestHaloPx; u.uMaxPx.value = limits.largestHalo * tall * dpr
    u.uDpr.value = dpr; u.uBufferHeight.value = tall * dpr
  }
  override dispose(): void {
    super.dispose()
    for (const l of this.lit.values()) l.leave()
    this.lit.clear()
    this.made.dispose()
  }
}

/** Say what is in one person's hand: whose, what, how much of it (0 to 1), and where they stand and how they are turned (nowhere and not at all, left out). */
export type PutInHand = (who: string, item: string, size: number, at?: Vector3, turn?: Quaternion) => void

const feet = new Vector3(), straight = new Quaternion(), hand = new Vector3(), grown = new Vector3()
const place = new Matrix4(), came = new Matrix4()

/** Its frame, asked for anew when its key is: after the frames of whatever was mounted before that. */
function Step({ run }: { run: RenderCallback }): null {
  useBodyFrame(run)
  return null
}

/**
 * What everybody holds. `each` is asked every frame, and says it a hand at a time; nothing is made for a hand that is
 * empty. `after` changes with who there is, so that the hands are read after everybody's body has been placed.
 */
export function HeldThings({ each, after = '' }: { each: (put: PutInHand) => void; after?: string }): JSX.Element {
  const gl = useThree((s) => s.gl)
  const group = useRef<Object3D>(null)
  const glows = useGlowAllowed()
  const trusted = useContext(GlowTrust)
  const [wants, setWants] = useState(false)
  const [shard, setShard] = useState<ShardModel | null>(null)
  useEffect(() => {
    if (!wants) return
    let on = true
    void compilerModel().then((m) => { if (on) setShard(m) })
    return () => { on = false }
  }, [wants])
  const byRef = useResolved(shard)
  const compiler = useMemo(() => {
    // Its parts travel inside it, so they are all here at once or not yet.
    if (!shard || !(shard.refs ?? []).every((r) => byRef.has(refKey(r))) || !drawsInOne(shard, byRef.values())) return null
    return new CompilerTool(shard, byRef, gl, trusted)
  }, [shard, byRef, gl, trusted])
  useEffect(() => () => compiler?.dispose(), [compiler])
  const missile = useMemo(missileTool, [])
  useEffect(() => () => missile.dispose(), [missile])
  const put = useMemo<PutInHand>(() => (who, item, size, at = feet, turn = straight) => {
    if (!(size > 0.01) || !drawsItem(item)) return
    // It drops out of the hand and the next comes up.
    const k = Math.min(1, size)
    hand.set(0.62, 1.15 - 0.45 * (1 - k), -0.42).applyQuaternion(turn).add(at)
    place.compose(hand, turn, grown.setScalar(k))
    if (item === MISSILE) { missile.put(place, came); return }
    if (!compiler) { setWants(true); return }
    if (compiler.put(place, came)) compiler.light(who, group.current ? came.premultiply(group.current.matrixWorld) : came)
  }, [compiler, missile])
  const run: RenderCallback = (state, delta) => {
    compiler?.begin(); missile.begin()
    each(put)
    compiler?.draw(state, delta, glows); missile.end()
  }
  return (
    <group ref={group as never}>
      <Step key={after} run={run} />
      {missile.parts.map((m, i) => <primitive key={`missile ${i}`} object={m} />)}
      {compiler?.parts.map((m, i) => <primitive key={`compiler ${i}`} object={m} />)}
    </group>
  )
}

/** What one person holds, inside a group that stands where they do. */
export function HeldThing({ read }: { read: () => { item: string; size: number } }): JSX.Element {
  return <HeldThings each={(put) => { const { item, size } = read(); put('', item, size) }} />
}
