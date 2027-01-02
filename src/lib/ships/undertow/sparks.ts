/**
 * sparks.ts - UNDERTOW's sparks (owner, 2027-01-01: "sparks on impact would be awesome", "landing from airtime should
 * punish you too, because you hit the course"): hot needles thrown off the course where the hull hits it.
 *
 * | Part | What |
 * |---|---|
 * | `SPARK_TUNE` | every knob of the sparks, in this one place |
 * | `buildSparks` | ONE draw: a fixed pool of needles (instanced, nothing made per frame), in the TRACK's space (y = 0 the surface, nose -Z), as the field is |
 * | `burst(impact, share)` | a landing: a spray from under all four pads, thrown out, up and back, its count, reach and length by how hard it hit (a gentle touchdown throws next to nothing) |
 * | `step(dt, share, scrape, side)` | a frame: a wall's scrape throws a steady stream off that side's outer edge (rate and length by its strength), and every spark flies: it starts with the craft and is left behind as the course takes it, falls, bounces off the surface and skids along it, cooling white-hot to amber to ember |
 *
 * Seen from the craft a thing left on the course runs backward at the craft's speed: drawn at `back` of it, so a spark
 * crosses the hull's length in a tenth to a third of a second. Each needle is drawn along its own flight, pointed at
 * both ends. Shader safety: no pow, no normalize, every divisor held off zero; every number checked before it is kept.
 */

import { AdditiveBlending, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from 'three'

/** How many sparks there can be at once. The oldest is taken when every one is in flight. */
export const SPARK_POOL = 160

export const SPARK_TUNE = {
  /** How fast the course runs backward under the craft as the sparks see it, units a second at scale 1: at rest, and at the top speed. */
  back: [14, 82] as const,
  /** How fast a spark is taken by the course (left behind), a second. */
  drag: 3.2,
  /** The fall, units a second per second. */
  gravity: 34,
  /** A bounce off the surface: the share of its fall it keeps, under what fall it skids instead, and the share of its slide over the course it keeps each bounce. */
  bounce: { keep: 0.38, skidUnder: 2.2, slide: 0.62 },
  /** A skidding spark's slide over the course dies at this rate, a second. */
  skid: 5,
  /** A landing: sparks at a full impact (fewer by `curve`), none under `least`; how far out, up and back they are thrown, and how long they live, seconds. */
  land: { count: 104, curve: 1.5, least: 0.04, out: [1, 11] as const, up: [3, 16] as const, with: [0.12, 0.6] as const, life: [0.32, 0.95] as const },
  /** A scrape: sparks a second at a full scrape, none under `least`; how far in off the wall and up they are thrown, and how long they live. */
  scrape: { rate: 170, least: 0.03, in: [0.6, 7] as const, up: [1, 9] as const, with: [0.28, 0.8] as const, life: [0.22, 0.7] as const },
  /** A needle: its length is its flight over this many seconds (between `short` and `long`, units), its width at its widest, units. */
  streak: { seconds: 0.034, short: 0.14, long: 3.6, width: 0.05 },
  /** Drawn this much nearer the eye from outside (as the field is), so a course that curls up round the craft never hides them. */
  pull: 0.6,
} as const

/** A pad as the sparks see it: its middle (x, z), its sole's half width and half length. */
export type SparkPad = readonly [x: number, z: number, halfW: number, halfL: number]

export interface UndertowSparks {
  /** In the track's space: y = 0 is the surface. */
  mesh: Mesh
  /** A landing. `impact` 0 to 1, `share` the speed as a share of the top. */
  burst(impact: number, share: number): void
  /** A frame of `dt` seconds. `scrape` 0 to 1 on `side` (-1 left, 1 right). */
  step(dt: number, share: number, scrape: number, side: number): void
  /** How many are in flight. */
  alive(): number
  /** The sparks themselves, for a check: places and flights (three numbers each), lives left as a share. */
  readonly at: Float32Array
  readonly flight: Float32Array
  readonly heat: Float32Array
  dispose(): void
}

const num = (v: number, or = 0): number => (Number.isFinite(v) ? v : or)
const unit = (v: number): number => Math.min(1, Math.max(0, num(v)))
const mix = (r: readonly [number, number], k: number): number => r[0] + (r[1] - r[0]) * k

/** The hull's outer edge, x at a z: from the nose pads' to the rear pads' points (look.ts: 3.44 out at the rear). */
const edgeX = (z: number): number => 2.35 + 1.09 * unit((z + 4.4) / 8.6)

/** `seat`: from the seat (nothing drawn nearer). `rand`: the dice, 0 to 1 (a check gives its own). */
export function buildSparks(pads: readonly SparkPad[], opts: { seat?: boolean; rand?: () => number } = {}): UndertowSparks {
  const rand = opts.rand ?? Math.random
  const N = SPARK_POOL, T = SPARK_TUNE
  const at = new Float32Array(N * 3), flight = new Float32Array(N * 3)
  const age = new Float32Array(N), life = new Float32Array(N), heat = new Float32Array(N)
  const wide = new Float32Array(N), long = new Float32Array(N)
  const head = new Float32Array(N * 3), tail = new Float32Array(N * 3), glow = new Float32Array(N * 2)
  let next = 0, count = 0, owed = 0

  // a needle: a point at its tail, its widest four fifths of the way along, a point at its head
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0.8, -1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0.8, 1, 0], 3))
  const aHead = new InstancedBufferAttribute(head, 3), aTail = new InstancedBufferAttribute(tail, 3), aGlow = new InstancedBufferAttribute(glow, 2)
  g.setAttribute('aHead', aHead); g.setAttribute('aTail', aTail); g.setAttribute('aGlow', aGlow)
  g.instanceCount = N
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide, blending: AdditiveBlending,
    uniforms: { uPull: { value: opts.seat ? 0 : T.pull }, uWidth: { value: T.streak.width } },
    vertexShader: /* glsl */ `
      attribute vec3 aHead; attribute vec3 aTail; attribute vec2 aGlow;
      uniform float uPull; uniform float uWidth;
      varying float vU; varying float vV; varying float vHeat;
      vec4 pulled(vec4 mv) { mv.xyz *= 1.0 - uPull / max(uPull * 2.0 + 0.5, -mv.z); return mv; }
      void main() {
        vec4 h = pulled(modelViewMatrix * vec4(aHead, 1.0));
        vec4 t = pulled(modelViewMatrix * vec4(aTail, 1.0));
        vec2 d = h.xy - t.xy;
        float l = length(d);
        // across its flight as the eye sees it; flying straight at the eye, any way across will do
        vec2 n = l > 0.0001 ? vec2(-d.y, d.x) / l : vec2(1.0, 0.0);
        float size = length(modelViewMatrix[0].xyz);
        vec4 p = mix(t, h, position.x);
        p.xy += n * position.y * uWidth * clamp(aGlow.y, 0.0, 4.0) * size;
        vU = position.x; vV = position.y; vHeat = clamp(aGlow.x, 0.0, 1.0);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying float vU; varying float vV; varying float vHeat;
      void main() {
        float u = clamp(vU, 0.0, 1.0);
        float core = 1.0 - clamp(abs(vV), 0.0, 1.0);
        // its head is the hottest of it, its tail already cooling
        float h = vHeat * (0.4 + 0.6 * u);
        vec3 ember = vec3(0.85, 0.16, 0.02) * 0.7;
        vec3 amber = vec3(1.0, 0.55, 0.1) * 1.7;
        vec3 white = vec3(1.0, 0.95, 0.84) * 3.0;
        vec3 col = mix(mix(ember, amber, clamp(h * 2.0, 0.0, 1.0)), white, clamp(h * 2.0 - 1.0, 0.0, 1.0));
        float a = core * (0.3 + 0.7 * core) * (0.2 + 0.8 * u * u) * smoothstep(0.0, 0.22, vHeat);
        if (a < 0.003) discard;
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new Mesh(g, m)
  mesh.name = 'sparks'; mesh.renderOrder = 4; mesh.frustumCulled = false; mesh.visible = false

  const rear = pads.filter((p) => p[1] > 0), nose = pads.filter((p) => p[1] <= 0)
  const backOf = (share: number): number => mix(T.back, unit(share))
  /** Throw one: from (x, y, z), flying (vx, vy, vz), living `l` seconds, `k` its size (0 to 1). */
  const throwOne = (x: number, y: number, z: number, vx: number, vy: number, vz: number, l: number, k: number): void => {
    const i = next
    next = (next + 1) % N
    if (!(life[i] > 0)) count++
    at[i * 3] = x; at[i * 3 + 1] = Math.max(0, y); at[i * 3 + 2] = z
    flight[i * 3] = vx; flight[i * 3 + 1] = vy; flight[i * 3 + 2] = vz
    age[i] = 0; life[i] = Math.max(0.05, l); heat[i] = 1
    wide[i] = (0.55 + 0.9 * rand()) * (0.5 + 0.7 * k)
    long[i] = (0.6 + 0.8 * rand()) * (0.55 + 0.75 * k)
  }
  /** Write every spark's needle for the draw. */
  const write = (): void => {
    const S = T.streak
    for (let i = 0; i < N; i++) {
      const a = i * 3
      if (!(life[i] > 0)) { glow[i * 2] = 0; glow[i * 2 + 1] = 0; tail[a] = head[a]; tail[a + 1] = head[a + 1]; tail[a + 2] = head[a + 2]; continue }
      const vx = flight[a], vy = flight[a + 1], vz = flight[a + 2]
      const v = Math.hypot(vx, vy, vz)
      const len = Math.min(S.long, Math.max(S.short, v * S.seconds * long[i]))
      const k = v > 1e-3 ? len / v : 0
      head[a] = at[a]; head[a + 1] = at[a + 1]; head[a + 2] = at[a + 2]
      // at rest on the course it is a short needle lying along it
      tail[a] = at[a] - vx * k; tail[a + 1] = Math.max(0, at[a + 1] - vy * k); tail[a + 2] = at[a + 2] - (v > 1e-3 ? vz * k : -len)
      glow[i * 2] = heat[i]; glow[i * 2 + 1] = wide[i]
    }
    aHead.needsUpdate = true; aTail.needsUpdate = true; aGlow.needsUpdate = true
    mesh.visible = count > 0
  }

  return {
    mesh, at, flight, heat,
    alive: () => count,
    burst(impact, share) {
      const k = unit(impact), L = T.land
      if (k < L.least || !pads.length) return
      const n = Math.min(N, Math.round(L.count * Math.pow(k, L.curve)))
      const back = backOf(share), reach = 0.45 + 0.55 * k
      for (let j = 0; j < n; j++) {
        // three in five off the great rear pads
        const from = rand() < 0.6 && rear.length ? rear : nose.length ? nose : pads
        const p = from[Math.min(from.length - 1, Math.floor(rand() * from.length))]
        const out = p[0] < 0 ? -1 : 1
        // most fly out from under the pad, a few in under the hull
        const way = rand() < 0.8 ? out : -out
        throwOne(
          p[0] + (rand() * 2 - 1) * p[2], 0.02 + 0.16 * rand(), p[1] + (rand() * 2 - 1) * p[3] * 0.85,
          way * mix(L.out, rand()) * reach + (rand() - 0.5) * 4,
          mix(L.up, rand() * rand()) * reach,
          back * mix(L.with, rand()) + (rand() - 0.5) * 9 * reach,
          mix(L.life, rand()) * (0.7 + 0.5 * k), k,
        )
      }
      write()
    },
    step(dtIn, shareIn, scrapeIn, sideIn) {
      const dt = Math.min(0.1, Math.max(0, num(dtIn))), share = unit(shareIn), back = backOf(share)
      const k = unit(scrapeIn), side = num(sideIn) < 0 ? -1 : 1, C = T.scrape
      // ---- the scrape's stream, off that side's outer edge
      if (k >= C.least && num(sideIn) !== 0) {
        owed = Math.min(24, owed + C.rate * k * dt)
        const reach = 0.5 + 0.5 * k
        while (owed >= 1) {
          owed -= 1
          // most off the rear pad's point (the widest of the craft), the rest along the edge up to the nose pad
          const z = rand() < 0.6 ? 2.4 + 3.4 * rand() : -5.4 + 8 * rand()
          throwOne(
            side * (edgeX(z) + 0.12 * rand()), 0.08 + 0.7 * rand(), z,
            -side * mix(C.in, rand() * rand()) * reach + (rand() - 0.5) * 2,
            mix(C.up, rand() * rand()) * reach,
            back * mix(C.with, rand()),
            mix(C.life, rand()) * (0.75 + 0.45 * k), k,
          )
        }
      } else owed = 0
      if (count === 0) { if (mesh.visible) write(); return }
      // ---- every spark's flight
      const B = T.bounce
      const take = 1 - Math.exp(-T.drag * dt), skid = Math.exp(-T.skid * dt)
      for (let i = 0; i < N; i++) {
        if (!(life[i] > 0)) continue
        age[i] += dt
        if (age[i] >= life[i]) { life[i] = 0; heat[i] = 0; count--; continue }
        const a = i * 3
        let vx = flight[a], vy = flight[a + 1], vz = flight[a + 2]
        const down = at[a + 1] <= 0 && vy === 0
        // the course takes it: left behind faster and faster
        vz += (back - vz) * take
        if (down) { vx *= skid; vz = back + (vz - back) * skid }
        else vy -= T.gravity * dt
        let y = at[a + 1] + vy * dt
        if (y <= 0 && !down) {
          y = 0
          vy = -vy > B.skidUnder ? -vy * B.keep : 0
          vx *= B.slide; vz = back + (vz - back) * B.slide
        }
        at[a] += vx * dt; at[a + 1] = y; at[a + 2] += vz * dt
        flight[a] = vx; flight[a + 1] = vy; flight[a + 2] = vz
        heat[i] = 1 - age[i] / life[i]
        // a wild number never reaches the draw
        if (!(Number.isFinite(at[a]) && Number.isFinite(at[a + 1]) && Number.isFinite(at[a + 2]))) { life[i] = 0; heat[i] = 0; at[a] = at[a + 1] = at[a + 2] = 0; flight[a] = flight[a + 1] = flight[a + 2] = 0; count-- }
      }
      write()
    },
    dispose() { g.dispose(); m.dispose() },
  }
}
