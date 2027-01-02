/**
 * quarryDrops.ts - the Quarry Charge's drops on the GPU (scene/QuarryFx.tsx
 * draws them; store/useQuarry.ts holds them; lib/terrain/quarry.ts the
 * rules). Every block a blast took floats as a small copy of itself in its
 * own cell, turning slowly and bobbing, and shrinking and rising as it fades
 * in its last seconds. A drop flying to you (store/quarryHoming.ts) speeds
 * up from its cell to your body's middle on a slight arc, turning faster and
 * shrinking a little as it arrives; with reduced motion it fades where it is.
 *
 * One InstancedMesh per block kind, in the TERRAIN field's frame. The
 * turning, the bob and the fade are the vertex shader's, from one time
 * uniform shared by every kind and two numbers per drop (its phase and when
 * it evaporates), so a frame only sets the time (`tick`). The instances are
 * written again only when the drops change, a drop sets off, or the field
 * moves its origin (`update`); a flight is worked in the shader from when it
 * set off, how far it had to go and the body's middle (one uniform), with the
 * same numbers lib/terrain/quarry.ts flightShare uses, so it arrives exactly
 * when the store carries it, and a kind's arrays are made again only when it needs more
 * room than it has (doubling). Nothing is made in a frame that only draws.
 *
 * The drops blend without touching alpha (shardFaces.ts NO_BLOOM_BLEND): they
 * read as blocks, not as light.
 *
 * Lit as the blocks round them are (owner, 2026-12-29, round 10: "in a cave they are overwhelmingly bright"): each
 * drop carries the light of its cell (the chunk's own, lib/terrain/light.ts shineInto, read again only when a chunk's
 * light changes: DropLight), never darker than the lamp at your eye gives the blocks (terrain/terrainMaterial.ts
 * EYE_LAMP), and a ship's glow (lib/ships/shipGlow.ts) lights them as it lights the blocks. In the open (or with Block
 * shading off) the light is full and they look as they always did. Every kind of drop alike.
 */

import { BoxGeometry, BufferGeometry, DataTexture, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, RGBAFormat, ShaderMaterial, Vector2, Vector3 } from 'three'
import { DECK_TO_KIND, UNKNOWN_KIND, type BlockKind } from '../lib/terrain/blocks'
import { makeTile } from '../lib/terrain/tiles'
import { crafted } from '../lib/materials/craft/cells'
import { onePiece } from '../lib/materials/craft/one'
import { craftGeometry, dropCraft, type DropCraft } from '../terrain/craftMaterial'
import { DROP_FADE_MS, DROP_SIZE, HOME_ACCEL, dropPlace, HOME_MAX_SPEED, HOME_REDUCED_MS, type Drop } from '../lib/terrain/quarry'
import type { Flight } from '../store/quarryHoming'
import { NO_BLOOM_BLEND } from './shardFaces'
import { SHIP_GLOW_MOST, SHIP_GLOWS, shipGlowUniforms } from '../lib/ships/shipGlow'

/** The faintest a drop is drawn, as the blocks' floor and a loose block's copy (scene/LooseFx.tsx SHINE_FLOOR), and the brightest its cell's light makes it. */
export const DROP_SHINE = { floor: 0.05, most: 1.2 } as const

/**
 * Where the drops read the light of the cells they float in: `shine` writes a cell's (field cells, cs offsets) into
 * `out`, 1 where none is worked out; `epoch` changes whenever any chunk's light does (scene/TerrainLayer.tsx
 * chunkLightsEpoch), and only then is every drop's light read again.
 */
export interface DropLight { epoch: () => number; shine: (x: number, y: number, z: number, out: Vector3) => Vector3 }

/** The page's clock for the shader, in seconds from when this loaded: small numbers, so a float keeps them exact. */
const EPOCH = Date.now()
export const secondsOf = (wallMs: number): number => (wallMs - EPOCH) / 1000

/**
 * A drop's motion and light, for every kind's vertex shader (the tiled cube's here, a crafted material's piece in
 * terrain/craftMaterial.ts dropCraft): the turning, the bob, the fade, the flight and the light of its cell, from the
 * time uniform and its instance, worked out in one place so every kind moves alike.
 */
export const DROP_MOTION = /* glsl */ `
  // Where it floats and its size: its instance's matrix for the tiled cube; for a crafted piece (DROP) its own aPlace, so
  // the piece's many attributes and the drop's stay within what every GPU takes (16).
  #ifdef DROP
  attribute vec4 aPlace;
  #define DROP_AT_NOW aPlace.xyz
  #define DROP_SIZE_NOW aPlace.w
  #else
  #define DROP_AT_NOW instanceMatrix[3].xyz
  #define DROP_SIZE_NOW length(instanceMatrix[0].xyz)
  #endif
  attribute vec2 aDrop;
  // The light of its cell (DropLight), 0 to DROP_SHINE.most a channel.
  attribute vec3 aLight;
  // The lamp at your eye (terrainMaterial.ts EYE_LAMP): its light and its reach in cells.
  uniform vec2 uLamp;
  uniform vec4 shipGlowPos[${SHIP_GLOWS}];
  uniform vec4 shipGlowCol[${SHIP_GLOWS}];
  uniform int shipGlowN;
  // A flight: when it set off (seconds, -1 for none), how far it had to go (cells), its arc's lean, and 1 for reduced motion.
  attribute vec4 aHome;
  uniform float uTime;
  uniform float uFade;
  uniform vec3 uBody;
  uniform float uAccel;
  uniform float uVmax;
  uniform float uReduced;
  float flownAt(float t) {
    float tv = uVmax / uAccel;
    return t < tv ? 0.5 * uAccel * t * t : 0.5 * uAccel * tv * tv + uVmax * (t - tv);
  }
  // Where a drop is now: its middle (the field's cells), how far it is turned about the up axis, how big it is (its
  // instance's size times its shrink) and how much of it is left to draw (0 once it arrives).
  struct DropPose { vec3 mid; float spin; float size; float level; };
  DropPose dropPose() {
    DropPose o;
    // How much of its flight it has made (lib/terrain/quarry.ts flightShare), 0 while it floats.
    float prog = 0.0;
    bool reduced = aHome.w > 0.5;
    if (aHome.x >= 0.0) {
      float e = uTime - aHome.x;
      if (e > 0.0) prog = reduced ? clamp(e / uReduced, 0.0, 1.0) : aHome.y > 0.0001 ? clamp(flownAt(e) / aHome.y, 0.0, 1.0) : 1.0;
    }
    float flying = reduced ? 0.0 : prog;
    // Turning slowly about the up axis, each drop at its own phase, and faster as it flies.
    o.spin = uTime * 0.9 + aDrop.x + flying * flying * 6.0;
    // Whole until its last seconds, then shrinking as it fades; gone once it arrives (or, reduced, as it fades out).
    float lv = clamp((aDrop.y - uTime) / uFade, 0.0, 1.0);
    o.size = DROP_SIZE_NOW * (0.35 + 0.65 * lv) * (1.0 - 0.45 * flying * flying);
    // Reduced motion: only its light goes, where it is (no shrink, no rise).
    o.level = reduced ? lv * (1.0 - prog) : lv;
    if (prog >= 0.999) o.level = 0.0;
    vec3 p0 = DROP_AT_NOW;
    o.mid = p0;
    // The bob, in cells, and a little rise as it evaporates; the bob settles as it flies.
    o.mid.y += (0.07 * sin(uTime * 2.1 + aDrop.x * 1.7)) * (1.0 - flying) + 0.25 * (1.0 - lv);
    if (flying > 0.0) {
      // From its cell to the body's middle on a slight arc: up, and leaning to one side of the line.
      vec3 d = uBody - p0;
      vec3 across = cross(d, vec3(0.0, 1.0, 0.0));
      float l = length(across);
      across = l > 0.001 ? across / l : vec3(1.0, 0.0, 0.0);
      vec3 mid = p0 + 0.5 * d + vec3(0.0, 0.3 * aHome.y, 0.0) + across * (aHome.z * 0.35 * aHome.y);
      float u = flying, v = 1.0 - flying;
      o.mid += v * v * p0 + 2.0 * v * u * mid + u * u * uBody - p0;
    }
    return o;
  }
  // A point or direction in the drop's own frame, turned as the drop is.
  vec3 dropTurn(vec3 p, float a) {
    float c = cos(a), s = sin(a);
    return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  }
  // The light on it: its cell's, never under the lamp at your eye (cells from it: the field's own size), and a ship's lights, as they light the blocks (terrainMaterial.ts).
  vec3 dropLight(vec4 wp, vec4 mv, vec3 n) {
    float gib = length(mv.xyz) / max(length(modelMatrix[0].xyz), 1e-6);
    float near = clamp(1.0 - gib / max(uLamp.y, 1e-3), 0.0, 1.0);
    vec3 lit = max(aLight, vec3(max(${DROP_SHINE.floor.toFixed(3)}, uLamp.x * near * near)));
    if (shipGlowN > 0) {
      vec3 wn = normalize(mat3(modelMatrix) * n);
      vec3 sg = vec3(0.0);
      for (int i = 0; i < ${SHIP_GLOWS}; i++) {
        if (i >= shipGlowN) break;
        vec3 d = shipGlowPos[i].xyz - wp.xyz;
        float r = max(shipGlowPos[i].w, 1e-4);
        float q = clamp(1.0 - dot(d, d) / (r * r), 0.0, 1.0);
        float facing = clamp(dot(wn, d) * inversesqrt(max(dot(d, d), 1e-8)) * 0.8 + 0.2, 0.0, 1.0);
        sg += shipGlowCol[i].rgb * (q * q * facing);
      }
      lit += sg * (${SHIP_GLOW_MOST.toFixed(3)} / max(${SHIP_GLOW_MOST.toFixed(3)}, max(sg.r, max(sg.g, sg.b))));
    }
    return lit;
  }
`

const DROP_VERTEX = /* glsl */ `
  ${DROP_MOTION}
  varying vec3 vLight;
  varying vec2 vUv;
  varying float vShade;
  varying float vLevel;
  void main() {
    DropPose d = dropPose();
    vLevel = d.level;
    vec3 n = dropTurn(normal, d.spin);
    vec4 w = vec4(d.mid + dropTurn(position, d.spin) * d.size, 1.0);
    vShade = n.y > 0.5 ? 1.0 : n.y < -0.5 ? 0.5 : abs(n.x) > 0.5 ? 0.78 : 0.66;
    vUv = uv;
    vec4 wp = modelMatrix * w;
    vec4 mv = viewMatrix * wp;
    gl_Position = projectionMatrix * mv;
    vLight = dropLight(wp, mv, n);
  }
`

const DROP_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uEdge;
  varying vec2 vUv;
  varying float vShade;
  varying float vLevel;
  varying vec3 vLight;
  void main() {
    if (vLevel <= 0.01) discard;
    vec4 t = texture2D(uMap, vUv);
    // A bright edge, so a small block reads against the ground it floats over: as dim as the drop in the dark.
    vec2 e = min(vUv, 1.0 - vUv);
    float rim = 1.0 - smoothstep(0.0, 0.09, min(e.x, e.y));
    float edgeLit = min(max(vLight.r, max(vLight.g, vLight.b)), 1.0);
    gl_FragColor = vec4(t.rgb * vShade * 1.2 * vLight + uEdge * rim * 0.55 * edgeLit, vLevel);
  }
`

/** A kind's side tile as a texture, raw channels as the blocks' own (terrain/terrainMaterial.ts). */
export function tileTexture(kind: BlockKind, face = 1): DataTexture {
  const data = new Uint8Array(16 * 16 * 4)
  makeTile(kind, face).forEach((p, i) => {
    const g = 1 + p[3] * 0.6
    data[i * 4] = Math.min(255, Math.round(p[0] * g)); data[i * 4 + 1] = Math.min(255, Math.round(p[1] * g)); data[i * 4 + 2] = Math.min(255, Math.round(p[2] * g)); data[i * 4 + 3] = 255
  })
  const t = new DataTexture(data, 16, 16, RGBAFormat)
  t.magFilter = NearestFilter
  t.minFilter = NearestFilter
  // Rows run top down in the tile, a texture's bottom up.
  t.flipY = true
  t.needsUpdate = true
  return t
}

/** A crafted kind's holder draws nothing of its own: no geometry, a material never drawn. */
const EMPTY = new BufferGeometry()
const HIDDEN = new MeshBasicMaterial({ visible: false })

const dropPieces = new Map<number, { solid: BufferGeometry; glass: BufferGeometry | null } | null>()
/**
 * A crafted material's drop (owner, 2027-01-01: "the block that pops out is the small version of the material block
 * model"): the piece it places (craft/one.ts onePiece), as geometries the craft materials read (terrain/craftMaterial.ts
 * craftGeometry): its metal, and its glass where it has any. Drawn in the field's own metal, glass and glow
 * (craftMaterial.ts dropCraft). Null for every other block, which floats as its own tiled cube. Made once per kind.
 */
export function dropPiece(id: number): { solid: BufferGeometry; glass: BufferGeometry | null } | null {
  if (dropPieces.has(id)) return dropPieces.get(id)!
  const p = crafted(id) ? onePiece(id) : null
  const made = p && (p.solid.indices.length || p.glass.indices.length)
    ? { solid: craftGeometry(p.solid), glass: p.glass.indices.length ? craftGeometry(p.glass) : null }
    : null
  dropPieces.set(id, made)
  return made
}

/** A colour's raw channels, 0 to 1. */
function raw(hex: string): Vector3 {
  const n = parseInt(hex.slice(1), 16)
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/** One kind's drops on the GPU. */
/**
 * A crafted material's `mesh` holds its instances (their matrices and how many) and draws nothing; `piece` draws them, its
 * metal and its glass, children of it in the craft look (an instanced geometry on a plain mesh: an InstancedMesh's shader
 * would declare its matrix's four attributes beside the piece's many, past what a GPU takes). `material` null: the field's one craft pair.
 */
export interface KindDrops { mesh: InstancedMesh; piece: Mesh[]; drop: InstancedBufferAttribute; home: InstancedBufferAttribute; light: InstancedBufferAttribute; place: InstancedBufferAttribute; material: ShaderMaterial | null; texture: DataTexture | null; capacity: number }

const UNIT_BOX = new BoxGeometry(1, 1, 1)
const scratch = new Matrix4()
const shine = new Vector3()

/** The drops of one scene: made once, updated when the drops change, ticked every frame. */
export class DropField {
  readonly group = new Group()
  readonly kinds = new Map<number, KindDrops>()
  /** The time every kind's shader reads, in seconds (secondsOf). */
  readonly time = { value: 0 }
  /** The body's middle in the field's cells, where a flying drop goes: every kind's shader reads it. */
  readonly body = { value: new Vector3() }
  /** The lamp at your eye, its light and reach in cells (terrainMaterial.ts EYE_LAMP; EYE_GLIMMER with Headlamp off): every kind's shader reads it. */
  readonly lamp = { value: new Vector2(0.18, 6) }
  /** Where the cells' light is read (DropLight), and the epoch it was last read at. */
  private lightOf: DropLight | null = null
  private litEpoch = -1
  /** How many times every drop's light was read again (for tests: only when a chunk's light changes). */
  relights = 0
  /** What the instances were last written for. */
  private built: { version: number; field: unknown; origin: unknown; plane: number; homing: number } = { version: -1, field: null, origin: null, plane: -1, homing: -1 }
  /** How many times the instances were written (for tests: a frame that only draws writes none). */
  writes = 0
  /** How many instances were written in all, whole or changed (for tests: a pickup writes the few it touched, not every drop). */
  instancesWritten = 0
  /** Each kind's drops in instance order, and where each drop is drawn: its kind and instance. */
  private lists = new Map<number, Drop[]>()
  private at = new Map<Drop, number>()
  /** The flight written into each drop's instance (only the flying ones). */
  private flown = new Map<Drop, Flight>()
  /** The field's origin and plane the instances stand in. */
  private origin: { x: bigint; y: bigint; z: bigint } = { x: 0n, y: 0n, z: 0n }
  private plane = 0
  /** The crafted kinds' materials, one pair for them all, made with the first crafted drop. */
  private craft: DropCraft | null = null
  /** The drops now, kept between updates so an update makes no set. */
  private readonly alive = new Set<Drop>()

  constructor() {
    this.group.name = 'quarry-drops'
  }

  /**
   * The drops as they are: written again only when `version`, the flights'
   * `homingVersion` or the field (`field`, its `origin` and `plane`) differs
   * from the last time. True when they were written. A field that moved
   * writes every instance; otherwise only the drops that came, went or set
   * off are written, each in its own instance (a drop gone takes the last
   * instance of its kind into its place), and only those instances go to the
   * GPU (owner, 2026-12-03: picking up drops with thousands left over wrote
   * every one of them again at every pickup).
   */
  update(field: { world: { origin: { x: bigint; y: bigint; z: bigint } }; plane: number }, drops: readonly Drop[], version: number, flights?: ReadonlyMap<Drop, Flight>, homingVersion = 0, light?: DropLight): boolean {
    const b = this.built
    const origin = field.world.origin
    // A chunk's light changed (or the reader did): every drop's light read again, and only that.
    const lightOf = light ?? null
    const epoch = lightOf ? lightOf.epoch() : -1
    const relight = lightOf !== this.lightOf || epoch !== this.litEpoch
    this.lightOf = lightOf; this.litEpoch = epoch
    if (b.version === version && b.field === field && b.origin === origin && b.plane === field.plane && b.homing === homingVersion) {
      if (relight) this.relightAll()
      return false
    }
    const whole = b.field !== field || b.origin !== origin || b.plane !== field.plane
    const dropsChanged = b.version !== version
    const homingChanged = b.homing !== homingVersion
    b.version = version; b.field = field; b.origin = origin; b.plane = field.plane; b.homing = homingVersion
    if (whole) this.writeAll(origin, field.plane, drops, flights)
    else {
      if (dropsChanged) this.changeDrops(drops, flights)
      if (homingChanged) this.changeFlights(flights)
      if (relight) this.relightAll()
    }
    this.writes++
    return true
  }

  /** One drop's light, from its cell (full light with no reader), into instance `i`. */
  private putLight(k: KindDrops, i: number, at: { x: number; y: number; z: number }): void {
    if (!this.lightOf) { k.light.setXYZ(i, 1, 1, 1); return }
    this.lightOf.shine(Math.floor(at.x), Math.floor(at.y), Math.floor(at.z), shine)
    const c = (v: number): number => (v >= DROP_SHINE.most ? DROP_SHINE.most : v > 0 ? v : 0)
    k.light.setXYZ(i, c(shine.x), c(shine.y), c(shine.z))
  }

  /** Every drop's light read again, each kind's whole light array sent. */
  private relightAll(): void {
    for (const [id, list] of this.lists) {
      const k = this.kinds.get(id)
      if (!k) continue
      for (let i = 0; i < list.length; i++) this.putLight(k, i, dropPlace(list[i], this.origin))
      k.light.clearUpdateRanges()
      k.light.needsUpdate = true
    }
    this.relights++
  }

  /** The frame: only the time moves, and the body flying drops go to (field cells). */
  tick(wallMs: number, body?: { x: number; y: number; z: number }): void {
    this.time.value = secondsOf(wallMs)
    if (body) this.body.value.set(body.x, body.y, body.z)
  }

  /** A kind's mesh, made or grown to hold `n` drops (grown: made again and written whole, which only a blast asks). */
  private kindFor(id: number, n: number): KindDrops {
    const had = this.kinds.get(id)
    if (had && had.capacity >= n) return had
    if (had) this.free(had)
    const capacity = Math.max(16, 2 ** Math.ceil(Math.log2(Math.max(1, n))))
    const uniforms = {
      uTime: this.time, uFade: { value: DROP_FADE_MS / 1000 }, uBody: this.body, uAccel: { value: HOME_ACCEL }, uVmax: { value: HOME_MAX_SPEED },
      uReduced: { value: HOME_REDUCED_MS / 1000 }, uLamp: this.lamp, ...shipGlowUniforms,
    }
    // A crafted material floats as the piece it places, in the field's own metal, glass and glow; any other block as its tiled cube.
    const piece = dropPiece(id)
    let material: ShaderMaterial | null = null, texture: DataTexture | null = null, geometry: BufferGeometry
    if (piece) {
      this.craft ??= dropCraft(uniforms, DROP_MOTION)
      geometry = piece.solid
    } else {
      const kind = DECK_TO_KIND[id] ?? UNKNOWN_KIND
      texture = tileTexture(kind)
      material = new ShaderMaterial({
        vertexShader: DROP_VERTEX, fragmentShader: DROP_FRAGMENT,
        uniforms: { ...uniforms, uMap: { value: texture }, uEdge: { value: raw(kind.edge) } },
        transparent: true, depthWrite: true, toneMapped: false, ...NO_BLOOM_BLEND,
      })
      geometry = UNIT_BOX.clone()
    }
    const drop = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2)
    drop.setUsage(DynamicDrawUsage)
    const home = new InstancedBufferAttribute(new Float32Array(capacity * 4).fill(-1), 4)
    home.setUsage(DynamicDrawUsage)
    const light = new InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3)
    light.setUsage(DynamicDrawUsage)
    const place = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    place.setUsage(DynamicDrawUsage)
    if (!piece) { geometry.setAttribute('aDrop', drop); geometry.setAttribute('aHome', home); geometry.setAttribute('aLight', light) }
    const craft = piece ? this.craft! : null
    const mesh = new InstancedMesh(craft ? EMPTY : geometry, material ?? HIDDEN, capacity)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    const drawn: Mesh[] = []
    if (craft) {
      for (const [g, m, order] of [[geometry, craft.solid, 6], [piece!.glass, craft.glass, 7]] as const) {
        if (!g?.getIndex()?.count) continue
        const ig = new InstancedBufferGeometry().copy(g as unknown as InstancedBufferGeometry)
        ig.instanceCount = 0
        ig.setAttribute('aDrop', drop); ig.setAttribute('aHome', home); ig.setAttribute('aLight', light); ig.setAttribute('aPlace', place)
        const one = new Mesh(ig, m)
        one.frustumCulled = false
        one.renderOrder = order
        one.raycast = () => {}
        one.name = `quarry-drops-${id}-${order === 6 ? 'metal' : 'glass'}`
        // As many as its kind holds; the mirror turned to the world (its sky stays level however the field turns).
        one.onBeforeRender = () => { ig.instanceCount = mesh.count; craft.turnTo(one) }
        drawn.push(one)
        mesh.add(one)
      }
    }
    // Its bounds are one box at the origin; where the drops float is the instances'.
    mesh.frustumCulled = false
    mesh.renderOrder = 6
    mesh.name = `quarry-drops-${id}`
    mesh.raycast = () => {}
    mesh.count = 0
    mesh.visible = false
    this.group.add(mesh)
    const k = { mesh, piece: drawn, drop, home, light, place, material, texture, capacity }
    this.kinds.set(id, k)
    return k
  }

  private free(k: KindDrops): void {
    k.mesh.removeFromParent()
    if (k.mesh.geometry !== EMPTY) k.mesh.geometry.dispose()
    for (const m of k.piece) m.geometry.dispose()
    k.material?.dispose()
    k.texture?.dispose()
  }

  /** One drop into instance `i` of its kind: where it floats in this field, its size, its phase, when it evaporates and its flight. */
  private put(k: KindDrops, i: number, d: Drop, f: Flight | undefined): void {
    // Its cell's middle, worked out once per drop and field.
    const at = dropPlace(d, this.origin)
    const x = at.x - 0.5, y = at.y - 0.5, z = at.z - 0.5
    scratch.makeScale(DROP_SIZE, DROP_SIZE, DROP_SIZE).setPosition(at.x, at.y, at.z)
    k.mesh.setMatrixAt(i, scratch)
    k.place.setXYZW(i, at.x, at.y, at.z, DROP_SIZE)
    // A phase from its cell, so neighbours never bob in step.
    k.drop.setXY(i, (((x * 12.9898 + y * 78.233 + z * 37.719) % 6.2832) + 6.2832) % 6.2832, secondsOf(d.expires))
    this.putLight(k, i, at)
    this.putFlight(k, i, d, f)
    this.instancesWritten++
  }

  private putFlight(k: KindDrops, i: number, d: Drop, f: Flight | undefined): void {
    if (f) { k.home.setXYZW(i, Math.max(0, secondsOf(f.start)), f.len, f.side, f.reduced ? 1 : 0); this.flown.set(d, f) }
    else { k.home.setXYZW(i, -1, 0, 0, 0); this.flown.delete(d) }
  }

  /** Instance `i` of a kind is to go to the GPU (its matrix, its drop and its flight), alone. */
  private dirty(k: KindDrops, i: number): void {
    k.mesh.instanceMatrix.addUpdateRange(i * 16, 16)
    k.drop.addUpdateRange(i * 2, 2)
    k.home.addUpdateRange(i * 4, 4)
    k.light.addUpdateRange(i * 3, 3)
    k.place.addUpdateRange(i * 4, 4)
    k.place.needsUpdate = true
    k.mesh.instanceMatrix.needsUpdate = true
    k.drop.needsUpdate = true
    k.home.needsUpdate = true
    k.light.needsUpdate = true
  }

  /** Every drop's instance written, the whole arrays sent: a new field (or its origin moved), or the first time. */
  private writeAll(o: { x: bigint; y: bigint; z: bigint }, plane: number, drops: readonly Drop[], flights?: ReadonlyMap<Drop, Flight>): void {
    this.origin = o
    this.plane = plane
    this.lists.clear()
    this.at.clear()
    this.flown.clear()
    for (const d of drops) {
      if (d.plane !== plane) continue
      const list = this.lists.get(d.id)
      if (list) list.push(d)
      else this.lists.set(d.id, [d])
    }
    for (const [id, k] of this.kinds) if (!this.lists.has(id)) { k.mesh.count = 0; k.mesh.visible = false }
    for (const [id, list] of this.lists) this.writeKind(id, list, flights)
  }

  /** One kind's instances written whole, from its list. */
  private writeKind(id: number, list: Drop[], flights?: ReadonlyMap<Drop, Flight>): void {
    const k = this.kindFor(id, list.length)
    for (let i = 0; i < list.length; i++) { this.at.set(list[i], i); this.put(k, i, list[i], flights?.get(list[i])) }
    k.mesh.count = list.length
    k.mesh.visible = list.length > 0
    // The whole arrays: no ranges, so nothing of an earlier partial write is kept waiting.
    k.mesh.instanceMatrix.clearUpdateRanges(); k.drop.clearUpdateRanges(); k.home.clearUpdateRanges(); k.light.clearUpdateRanges(); k.place.clearUpdateRanges()
    k.place.needsUpdate = true
    k.mesh.instanceMatrix.needsUpdate = true
    k.drop.needsUpdate = true
    k.home.needsUpdate = true
    k.light.needsUpdate = true
  }

  /** The drops changed in the same field: those gone leave their instances, those new take new ones. */
  private changeDrops(drops: readonly Drop[], flights?: ReadonlyMap<Drop, Flight>): void {
    const alive = this.alive
    alive.clear()
    for (const d of drops) if (d.plane === this.plane) alive.add(d)
    // Gone: the kind's last instance moves into its place.
    for (const [d, i] of this.at) if (!alive.has(d)) this.removeAt(d, i)
    // New (a blast's): at the end of their kind; a kind with too little room is made again once, whole, with them.
    let adds: Map<number, Drop[]> | null = null
    for (const d of alive) {
      if (this.at.has(d)) continue
      adds ??= new Map()
      const l = adds.get(d.id)
      if (l) l.push(d)
      else adds.set(d.id, [d])
    }
    alive.clear()
    if (!adds) return
    for (const [id, more] of adds) {
      const list = this.lists.get(id) ?? []
      this.lists.set(id, list)
      const had = this.kinds.get(id)
      if (!had || had.capacity < list.length + more.length) { for (const d of more) list.push(d); this.writeKind(id, list, flights); continue }
      for (const d of more) {
        const i = list.length
        list.push(d)
        this.at.set(d, i)
        this.put(had, i, d, flights?.get(d))
        this.dirty(had, i)
      }
      had.mesh.count = list.length
      had.mesh.visible = true
    }
  }

  private removeAt(d: Drop, i: number): void {
    const list = this.lists.get(d.id)
    const k = this.kinds.get(d.id)
    this.at.delete(d)
    this.flown.delete(d)
    if (!list || !k) return
    const last = list.length - 1
    if (i !== last) {
      const moved = list[last]
      list[i] = moved
      this.at.set(moved, i)
      // Its instance copied into the place left: matrix, drop and flight as they were.
      k.mesh.instanceMatrix.array.copyWithin(i * 16, last * 16, last * 16 + 16)
      ;(k.drop.array as Float32Array).copyWithin(i * 2, last * 2, last * 2 + 2)
      ;(k.home.array as Float32Array).copyWithin(i * 4, last * 4, last * 4 + 4)
      ;(k.light.array as Float32Array).copyWithin(i * 3, last * 3, last * 3 + 3)
      ;(k.place.array as Float32Array).copyWithin(i * 4, last * 4, last * 4 + 4)
      this.instancesWritten++
      this.dirty(k, i)
    }
    list.length = last
    k.mesh.count = last
    k.mesh.visible = last > 0
  }

  /** The flights changed: each drop that set off, or stopped flying, has its own instance written again. */
  private changeFlights(flights?: ReadonlyMap<Drop, Flight>): void {
    for (const [d, f] of this.flown) if (flights?.get(d) !== f) this.reflight(d, flights?.get(d))
    if (flights) for (const [d, f] of flights) if (this.flown.get(d) !== f) this.reflight(d, f)
  }

  private reflight(d: Drop, f: Flight | undefined): void {
    const i = this.at.get(d)
    const k = this.kinds.get(d.id)
    if (i === undefined || !k) { this.flown.delete(d); return }
    this.putFlight(k, i, d, f)
    this.instancesWritten++
    this.dirty(k, i)
  }

  dispose(): void {
    for (const k of this.kinds.values()) this.free(k)
    this.kinds.clear()
    this.craft?.dispose()
    this.craft = null
    this.lists.clear()
    this.at.clear()
    this.flown.clear()
  }
}
