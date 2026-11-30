/**
 * tvTerrainEditsFx.ts: TERRAIN's edits on Cyberspace TV, drawn
 * (lib/tv/terrainEdits.ts says what; store/useTvTerrain.ts tvTerrainEdits
 * holds them; scene/TvTerrain.tsx owns this and places it).
 *
 * - A BURST, when a layer reaches tape time: the blocks it placed drop into
 *   their cells over DROP_MS (falling, so they speed up), and as they land
 *   the blocks it took break into FRAGMENTS each that fly out, fall and
 *   shrink away over SHATTER_MS. A Quarry-sized clear flies harder and
 *   flashes. One draw call a burst: an instanced box, its flight worked in
 *   the vertex shader from one clock uniform, so a frame costs one uniform
 *   write, nothing per block on the CPU.
 * - A GHOST for each drawn chunk: the cells layers published a little after
 *   tape time will place, as see-through blocks with bright edges, breathing
 *   gently. One draw call a chunk, built again only when the ghost changes.
 *
 * Each in its chunk's own frame (the meshes' originMatrix), a cell one unit.
 * Opaque fragments write the world's untagged alpha (0), as rock does, so
 * the bloom passes them by; the ghost blends over what is behind and keeps
 * its alpha. Frustum culling is off for these meshes: their boxes fly out
 * of the box geometry's bounds. Geometry is the burst's or the ghost's own,
 * disposed with it; the two materials live as long as this does.
 */

import { BoxGeometry, CustomBlending, AddEquation, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, SrcAlphaFactor, Vector4, ZeroFactor, type Matrix4 } from 'three'
import { blockKind } from '../lib/terrain/blocks'
import { BURST_MS, DROP_H, DROP_MS, FRAGMENTS, SHATTER_MS, cellXyz } from '../lib/tv/terrainEdits'
import type { ChunkBase } from '../lib/terrain/coords'
import { MAX_BURSTS, type TvBurst, type TvGhost } from '../store/useTvTerrain'

const burstVertex = /* glsl */ `
attribute vec3 aCell;
attribute vec3 aColor;
attribute vec4 aFly;
attribute float aMode;
uniform vec4 uClock;
uniform vec4 uBurst;
varying vec3 vColor;
varying vec3 vNormal;
void main() {
  // uClock.x: now, s. uBurst: its start, the swap (both s), the drop and the shatter (s).
  float t = uClock.x - uBurst.x;
  float swap = uBurst.y - uBurst.x;
  vec3 c = aCell + 0.5;
  float size = 1.0;
  if (aMode < 0.5) {
    // A placed block falling into its cell, gone once it lands (the new mesh holds it from then).
    float k = clamp(t / uBurst.z, 0.0, 1.0);
    c.y += ${DROP_H.toFixed(2)} * (1.0 - k * k);
    size = t >= swap ? 0.0 : 0.98;
  } else {
    // A fragment of a removed block: out, falling and shrinking, from the swap.
    float s = t - swap;
    float k = clamp(s / uBurst.w, 0.0, 1.0);
    c += aFly.xyz * s * aFly.w;
    c.y -= 4.9 * s * s;
    size = s < 0.0 ? 0.0 : 0.34 * (1.0 - k);
  }
  vColor = aColor;
  vNormal = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(c + position * size, 1.0);
}
`

const burstFragment = /* glsl */ `
varying vec3 vColor;
varying vec3 vNormal;
void main() {
  // Lit by which way the face looks, as the terrain is (roughly), and the world's untagged alpha: no bloom.
  float shade = 0.62 + 0.38 * max(vNormal.y, 0.0) + 0.12 * abs(vNormal.x);
  gl_FragColor = vec4(vColor * shade, 0.0);
}
`

const ghostVertex = /* glsl */ `
attribute vec3 aCell;
attribute vec3 aColor;
varying vec3 vColor;
varying vec3 vLocal;
void main() {
  vColor = aColor;
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aCell + 0.5 + position * 0.96, 1.0);
}
`

const ghostFragment = /* glsl */ `
uniform vec4 uClock;
varying vec3 vColor;
varying vec3 vLocal;
void main() {
  // Bright where two faces meet: the block's edges read even where its faces are faint.
  vec3 a = abs(vLocal);
  float e = step(0.44, a.x) + step(0.44, a.y) + step(0.44, a.z);
  float edge = step(1.5, e);
  float breathe = 0.85 + 0.15 * sin(uClock.x * 2.4);
  float alpha = mix(0.22, 0.75, edge) * breathe;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), 0.35 + 0.4 * edge), alpha);
}
`

/** A block's colour as the shader takes it: its kind's, raw 0..1 channels (as the tiles are written). */
function colorOf(id: number, out: Float32Array, o: number): void {
  const hex = blockKind(id)?.color ?? '#808080'
  const n = parseInt(hex.slice(1), 16)
  out[o] = ((n >> 16) & 255) / 255
  out[o + 1] = ((n >> 8) & 255) / 255
  out[o + 2] = (n & 255) / 255
}

/** A small seeded random, so the same burst always flies the same way. */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13; s >>>= 0
    s ^= s >>> 17
    s ^= s << 5; s >>>= 0
    return s / 2 ** 32
  }
}

interface Shown { mesh: Mesh; base: ChunkBase; material?: ShaderMaterial }

export class TvEditsFx {
  readonly group = new Group()
  private readonly clock = { value: new Vector4() }
  private readonly burstBase: ShaderMaterial
  private readonly ghostMaterial: ShaderMaterial
  private readonly bursts = new Map<number, Shown & { end: number }>()
  /** The same bursts as a list, walked each frame by index (a Map's iterator is made anew each time). */
  private readonly burstList: Array<Shown & { end: number; id: number }> = []
  private readonly ghosts = new Map<string, Shown & { from: string }>()
  private seen = -1
  private readonly xyz: [number, number, number] = [0, 0, 0]

  constructor() {
    this.group.name = 'tv-terrain-edits'
    this.burstBase = new ShaderMaterial({ vertexShader: burstVertex, fragmentShader: burstFragment, uniforms: { uClock: this.clock, uBurst: { value: new Vector4() } } })
    this.ghostMaterial = new ShaderMaterial({
      vertexShader: ghostVertex, fragmentShader: ghostFragment, uniforms: { uClock: this.clock },
      transparent: true, depthWrite: false,
      // Blended over what is behind; the alpha under it kept, so it never blooms.
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    })
  }

  /** How many bursts and ghosts are built (tests, probes). */
  counts(): { bursts: number; ghosts: number } {
    return { bursts: this.bursts.size, ghosts: this.ghosts.size }
  }

  /**
   * One frame: brought in line with the store's edits when they changed
   * (`version`), the finished bursts let go, the clock set. Returns whether
   * anything was added, so the caller places it (`place`).
   */
  frame(edits: { bursts: readonly TvBurst[]; ghosts: ReadonlyMap<string, TvGhost>; version: number }, now: number): boolean {
    this.clock.value.x = now / 1000
    let added = false
    if (edits.version !== this.seen) {
      this.seen = edits.version
      // A burst the store no longer holds (a new tape, off TERRAIN) is let go now, not at its end.
      for (let i = this.burstList.length - 1; i >= 0; i--) {
        const b = this.burstList[i]
        if (edits.bursts.some((e) => e.id === b.id)) continue
        this.dropShown(b)
        this.bursts.delete(b.id)
        this.burstList.splice(i, 1)
      }
      for (const b of edits.bursts) {
        if (this.bursts.has(b.id) || now - b.start >= BURST_MS) continue
        const built = { ...this.buildBurst(b), id: b.id }
        this.bursts.set(b.id, built)
        this.burstList.push(built)
        added = true
        // Never more than MAX_BURSTS built: the oldest goes first.
        while (this.burstList.length > MAX_BURSTS) {
          const old = this.burstList.shift()!
          this.dropShown(old)
          this.bursts.delete(old.id)
        }
      }
      for (const [key, g] of this.ghosts) {
        const want = edits.ghosts.get(key)
        if (want && want.from === g.from) continue
        this.dropShown(g)
        this.ghosts.delete(key)
      }
      for (const [key, g] of edits.ghosts) {
        if (this.ghosts.has(key)) continue
        this.ghosts.set(key, this.buildGhost(g))
        added = true
      }
    }
    for (let i = this.burstList.length - 1; i >= 0; i--) {
      const b = this.burstList[i]
      if (now < b.end) continue
      this.dropShown(b)
      this.bursts.delete(b.id)
      this.burstList.splice(i, 1)
    }
    return added
  }

  /** Every burst and ghost placed in its chunk's frame (`matrixOf` as the chunk meshes are), and shown only in `plane`. */
  place(matrixOf: (base: ChunkBase, out: Matrix4) => void, plane: number): void {
    for (const s of [...this.bursts.values(), ...this.ghosts.values()]) {
      s.mesh.visible = s.base.plane === plane
      matrixOf(s.base, s.mesh.matrix)
      s.mesh.matrixWorldNeedsUpdate = true
    }
  }

  dispose(): void {
    for (const b of this.bursts.values()) this.dropShown(b)
    for (const g of this.ghosts.values()) this.dropShown(g)
    this.bursts.clear()
    this.burstList.length = 0
    this.ghosts.clear()
    this.burstBase.dispose()
    this.ghostMaterial.dispose()
  }

  private dropShown(s: Shown): void {
    this.group.remove(s.mesh)
    s.mesh.geometry.dispose()
    s.material?.dispose()
  }

  private buildBurst(b: TvBurst): Shown & { end: number } {
    const d = b.diff
    const n = d.placed.count + d.removed.count * FRAGMENTS
    const cell = new Float32Array(n * 3), color = new Float32Array(n * 3), fly = new Float32Array(n * 4), mode = new Float32Array(n)
    const rand = seeded(b.id * 2654435761)
    const xyz = this.xyz
    let i = 0
    for (let k = 0; k < d.placed.count; k++, i++) {
      cellXyz(d.placed.cells[2 * k], xyz)
      cell[3 * i] = xyz[0]; cell[3 * i + 1] = xyz[1]; cell[3 * i + 2] = xyz[2]
      colorOf(d.placed.cells[2 * k + 1], color, 3 * i)
      mode[i] = 0
    }
    // A Quarry-sized clear flies out harder, from its middle.
    let mx = 0, my = 0, mz = 0
    for (let k = 0; k < d.removed.count; k++) { cellXyz(d.removed.cells[2 * k], xyz); mx += xyz[0]; my += xyz[1]; mz += xyz[2] }
    const r = Math.max(1, d.removed.count)
    mx /= r; my /= r; mz /= r
    const speed = d.blast ? 7 : 3
    for (let k = 0; k < d.removed.count; k++) {
      cellXyz(d.removed.cells[2 * k], xyz)
      for (let f = 0; f < FRAGMENTS; f++, i++) {
        cell[3 * i] = xyz[0] + (rand() - 0.5) * 0.5; cell[3 * i + 1] = xyz[1] + (rand() - 0.5) * 0.5; cell[3 * i + 2] = xyz[2] + (rand() - 0.5) * 0.5
        colorOf(d.removed.cells[2 * k + 1], color, 3 * i)
        let dx = rand() - 0.5, dy = rand() * 0.8 + 0.4, dz = rand() - 0.5
        if (d.blast) { dx += (xyz[0] - mx) * 0.25; dy += (xyz[1] - my) * 0.25; dz += (xyz[2] - mz) * 0.25 }
        const len = Math.hypot(dx, dy, dz) || 1
        fly[4 * i] = dx / len; fly[4 * i + 1] = dy / len; fly[4 * i + 2] = dz / len
        fly[4 * i + 3] = speed * (0.6 + 0.8 * rand())
        mode[i] = 1
      }
    }
    const box = new BoxGeometry(1, 1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = box.index
    geo.setAttribute('position', box.getAttribute('position'))
    geo.setAttribute('normal', box.getAttribute('normal'))
    geo.setAttribute('aCell', new InstancedBufferAttribute(cell, 3))
    geo.setAttribute('aColor', new InstancedBufferAttribute(color, 3))
    geo.setAttribute('aFly', new InstancedBufferAttribute(fly, 4))
    geo.setAttribute('aMode', new InstancedBufferAttribute(mode, 1))
    geo.instanceCount = n
    // Each burst its own start and swap: a material sharing the program and the clock, its own timing.
    const material = this.burstBase.clone()
    material.uniforms = { uClock: this.clock, uBurst: { value: new Vector4(b.start / 1000, b.swapAt / 1000, DROP_MS / 1000, SHATTER_MS / 1000) } }
    const mesh = new Mesh(geo, material)
    mesh.matrixAutoUpdate = false
    mesh.frustumCulled = false
    mesh.name = `tv-terrain-burst-${b.key}`
    this.group.add(mesh)
    return { mesh, base: b.base, material, end: b.swapAt + SHATTER_MS + 50 }
  }

  private buildGhost(g: TvGhost): Shown & { from: string } {
    const n = g.cells.count
    const cell = new Float32Array(n * 3), color = new Float32Array(n * 3)
    const xyz = this.xyz
    for (let k = 0; k < n; k++) {
      cellXyz(g.cells.cells[2 * k], xyz)
      cell[3 * k] = xyz[0]; cell[3 * k + 1] = xyz[1]; cell[3 * k + 2] = xyz[2]
      colorOf(g.cells.cells[2 * k + 1], color, 3 * k)
    }
    const box = new BoxGeometry(1, 1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = box.index
    geo.setAttribute('position', box.getAttribute('position'))
    geo.setAttribute('aCell', new InstancedBufferAttribute(cell, 3))
    geo.setAttribute('aColor', new InstancedBufferAttribute(color, 3))
    geo.instanceCount = n
    const mesh = new Mesh(geo, this.ghostMaterial)
    mesh.matrixAutoUpdate = false
    mesh.frustumCulled = false
    mesh.renderOrder = 2
    mesh.name = `tv-terrain-ghost-${g.key}`
    this.group.add(mesh)
    return { mesh, base: g.base, from: g.from }
  }
}
