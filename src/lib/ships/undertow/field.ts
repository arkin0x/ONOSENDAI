/**
 * field.ts - UNDERTOW's lights that are drawn by a shader of their own (owner, 2026-12-31, after the first ride):
 *
 * | Part | What |
 * |---|---|
 * | `speedMaterial` | the speed as ONE smooth fill along a thin lamp on each of the hood's edges (no marks): dark glass with a faint amber thread where it is unlit (all of it, parked), lit amber up to the speed, white-hot and pulsing at the top |
 * | `buildField` | the violet antigrav field between the pads and the track: a skirt of falling pulses under each pad from its sole down to the surface, a pool where it meets the surface (wide and soft when the hull is high, tight and hot with a dark dent when it is low, dipping under the surface), a landing's squash (the whole field pressed flat and wide on the course for a moment) and its flash (a hard white-hot glow in each pool), and the turn's waves: half rings streaming out over the track on the OUTSIDE of the turn |
 *
 * The field is built in the TRACK's space (y = 0 the surface), not the hull's: the hull rises and squats over it.
 * Shader safety: no pow, no normalize, every divisor a constant or held off zero. No allocation per frame.
 */

import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, NormalBlending, ShaderMaterial } from 'three'

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0)

// ---------------------------------------------------------------- the speed, a smooth fill
/**
 * uv.x: 0 at the cab to 1 at the nose along the hood (drawn longer toward the nose, so it fills evenly from the seat);
 * 2 to 3 the same on a part that fills evenly along its own length. uv.y: across the strip.
 */
export function speedMaterial(off: Color, on: Color, max: Color): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uFill: { value: 0 }, uPulse: { value: 1 }, uOff: { value: off.clone() }, uOn: { value: on.clone() }, uMax: { value: max.clone() } },
    side: DoubleSide,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uFill; uniform float uPulse; uniform vec3 uOff; uniform vec3 uOn; uniform vec3 uMax;
      varying vec2 vUv;
      void main() {
        float lin = step(1.5, vUv.x);
        float t = clamp(vUv.x - 2.0 * lin, 0.0, 1.0);
        // the hood: the far end is drawn longer (1.2 to the 8th, less one, is 3.2998; its log with one added 1.4586)
        float u = mix(log(1.0 + t * 3.2998) / 1.4586, t, lin);
        float f = clamp(uFill, 0.0, 1.0);
        float e = 0.012;
        float edge = f * (1.0 + 2.0 * e) - e;
        float lit = 1.0 - smoothstep(edge - e, edge + e, u);
        // brighter toward its leading end, so the end is what the eye finds
        float head = exp(-max(0.0, edge - u) / 0.09);
        // across the lamp: the light is a bar inside its glass, hottest down its middle
        float v = clamp(vUv.y, 0.0, 1.0);
        float bar = smoothstep(0.04, 0.2, v) * (1.0 - smoothstep(0.8, 0.96, v));
        float mid = 1.0 - abs(v - 0.5) * 2.0;
        // unlit it is dark glass, a faint thread of the lamp's color down it: never a painted band
        float thread = exp(-(v - 0.5) * (v - 0.5) / 0.006);
        vec3 glass = vec3(0.004, 0.004, 0.006) + uOff * (0.05 + 0.75 * thread);
        vec3 col = mix(glass, uOn * (0.78 + 0.6 * head) * (0.6 + 0.4 * mid), lit * bar);
        float hot = smoothstep(0.975, 1.0, f);
        col = mix(col, uMax * uPulse * (0.7 + 0.3 * mid), hot * bar);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  })
}

// ---------------------------------------------------------------- the antigrav field
/** A pad as the field sees it: its middle (x, z), its sole's half width and half length. */
export type FieldPad = readonly [x: number, z: number, halfW: number, halfL: number]

export interface FieldShow {
  /** The pads' soles over the track, gibsons at scale 1 (under 0: pressed into it). */
  gap: number
  /** The gap at rest. */
  rest: number
  /** -1 light to 1 squeezed. */
  squeeze: number
  /** -1 hard left to 1 hard right. */
  turn: number
  /** 0 on the track to 1 in the air. */
  air: number
  clock: number
  /** A landing's hit as it fades, 0 to 1 (body.ts): the field squashed flat on the course for a moment. Left out: none. */
  squash?: number
  /** A landing's flash as it fades, 0 to 1 (body.ts): a hard hot glow where each pad's field meets the course. Left out: none. */
  flash?: number
}

export interface UndertowField {
  /** In the track's space: y = 0 is the surface. */
  group: Group
  set(s: FieldShow): void
  dispose(): void
}

const COMMON = { transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, blending: NormalBlending } as const

/** The hull's outline as the waves see it: half width, half length, its middle's z. */
const UNDERTOW_HULL = { hw: 3.4, hl: 8, z: -0.5 }

/**
 * Drawn a little nearer the eye than it stands (its place on the screen unmoved), so a track that curves up round the
 * craft (a dip, a wall's curl) never hides it. Never from the seat: there it is drawn over the world already.
 *
 * Never drawn through the hull (owner, 2027-01-01: "you can see the antigrav effects through the racer when looking
 * down from above"): the pull is along the eye's line, so from above it lifted the field toward the eye, and at the
 * game's size (a craft is drawn at about half scale, the pull was 1.1 of the world's units: over two of the craft's)
 * that was over the hull's top. The pull is now held to what raises a point by no more than `uRise` (the craft's own
 * units: under the hull's lip, set each frame from the gap). From behind and from the side, where the eye's line is
 * shallow, the whole pull still fits; the steeper the eye looks down, the less is left.
 */
const PULL = /* glsl */ `
  uniform float uPull; uniform float uRise;
  vec4 pulled(vec4 mv) {
    // the track's up as the eye sees it, its length the craft's size; cs: that size by the sine of the eye's angle over the track
    vec3 up = modelViewMatrix[1].xyz;
    float s2 = max(dot(up, up), 1e-6);
    float cs = dot(up, -mv.xyz) / max(length(mv.xyz), 1e-4);
    float pull = min(uPull, uRise * s2 / max(cs, 1e-4));
    mv.xyz *= 1.0 - pull / max(uPull * 2.0 + 0.5, -mv.z);
    return mv;
  }`

/** `seat`: from the seat (calmer waves, lower over the track, nothing drawn nearer). */
export function buildField(pads: readonly FieldPad[], violet: string, opts: { seat?: boolean; hull?: { hw: number; hl: number; z: number } } = {}): UndertowField {
  const seat = !!opts.seat
  // The hull the waves wrap: UNDERTOW's, or the craft's own (hover craft on this field: NOCTURNE's wider cape).
  const HULL = opts.hull ?? UNDERTOW_HULL
  const uPull = { value: seat ? 0 : 1.1 }
  // How far the pull may raise the field, the craft's units (set from the gap: under the lip); the sleeves, which hang from the pads, half of it.
  const uRise = { value: 0.4 }, uRiseSkirt = { value: 0.2 }
  const group = new Group()
  group.name = 'field'
  const vio = new Color(violet)
  const uT = { value: 0 }, uViolet = { value: vio }

  // ---- the skirts: a six-sided sleeve under each pad, four bands from the sole (aH 0) to the surface (aH 1)
  const ROWS = 4
  const sp: number[] = [], sh: number[] = [], so: number[] = []
  for (const [cx, cz, w, l] of pads) {
    const ring: Array<[number, number]> = [[0, -l], [w, -l * 0.5], [w, l * 0.62], [0, l], [-w, l * 0.62], [-w, -l * 0.5]]
    const out = ring.map(([x, z]) => { const a = x / w, b = (z / l) * 0.6, n = Math.hypot(a, b) || 1; return [a / n, b / n] as const })
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6
      for (let r = 0; r < ROWS; r++) {
        const h0 = r / ROWS, h1 = (r + 1) / ROWS
        for (const [k, h] of [[i, h0], [j, h0], [j, h1], [i, h0], [j, h1], [i, h1]] as const) {
          sp.push(cx + ring[k][0], 0.55 * (1 - h), cz + ring[k][1]); sh.push(h); so.push(out[k][0], out[k][1])
        }
      }
    }
  }
  const skirtG = new BufferGeometry()
  skirtG.setAttribute('position', new Float32BufferAttribute(sp, 3))
  skirtG.setAttribute('aH', new Float32BufferAttribute(sh, 1))
  skirtG.setAttribute('aOut', new Float32BufferAttribute(so, 2))
  const skirtM = new ShaderMaterial({
    ...COMMON,
    // the sleeves hang from the pads: pulled only a little, or they would be drawn over their own pads
    uniforms: { uT, uViolet, uPull: { value: seat ? 0 : 0.3 }, uRise: uRiseSkirt, uTop: { value: 0.55 }, uBot: { value: 0 }, uFlare: { value: 0.15 }, uPow: { value: 1 }, uAir: { value: 0 }, uRate: { value: 1.6 } },
    vertexShader: /* glsl */ `${PULL}
      attribute float aH; attribute vec2 aOut;
      uniform float uTop; uniform float uBot; uniform float uFlare;
      varying float vH; varying float vD; varying float vY;
      void main() {
        vec3 p = position;
        p.y = mix(uTop, uBot, aH);
        p.xz += aOut * (0.04 + uFlare * aH * aH);
        vH = aH; vD = aH * (uTop - uBot); vY = p.y;
        gl_Position = projectionMatrix * pulled(modelViewMatrix * vec4(p, 1.0));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uT; uniform vec3 uViolet; uniform float uPow; uniform float uAir; uniform float uRate;
      varying float vH; varying float vD; varying float vY;
      void main() {
        // pulses a fixed way apart, falling: the fewer you count, the closer the hull
        float p = fract(vD / 0.21 - uT * uRate);
        float band = exp(-(p - 0.5) * (p - 0.5) / 0.03);
        float foot = smoothstep(0.7, 1.0, vH);
        float a = uPow * (0.34 + 0.66 * band + 0.3 * foot);
        a *= 1.0 - uAir * smoothstep(0.25, 0.9, vH);
        // under the surface it is the deep of the color
        float under = 1.0 - smoothstep(-0.06, 0.0, vY);
        vec3 col = uViolet * mix(0.85 + 1.25 * band + 0.5 * foot, 0.45, under);
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
        #include <colorspace_fragment>
      }`,
  })
  const skirt = new Mesh(skirtG, skirtM)
  skirt.name = 'fieldSkirt'; skirt.renderOrder = 3; skirt.frustumCulled = false

  // ---- the pools: where each pad's field meets the surface
  const pp: number[] = [], pu: number[] = []
  for (const [cx, cz, w, l] of pads) {
    const hx = w * 6.5, hz = l * 1.6
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pp.push(cx + a * hx, 0.012, cz + b * hz); pu.push(a, b) }
  }
  const poolG = new BufferGeometry()
  poolG.setAttribute('position', new Float32BufferAttribute(pp, 3))
  poolG.setAttribute('aUv', new Float32BufferAttribute(pu, 2))
  const poolM = new ShaderMaterial({
    ...COMMON,
    uniforms: { uT, uViolet, uPull, uRise, uGap: { value: 1 }, uDip: { value: 0 }, uPow: { value: 1 }, uFlash: { value: 0 } },
    vertexShader: /* glsl */ `${PULL}
      attribute vec2 aUv; varying vec2 vP; uniform float uDip;
      // pressed low, the pool rides up a little: it is the read that must never be lost
      void main() { vP = aUv; vec3 p = position; p.y += 0.1 * uDip; gl_Position = projectionMatrix * pulled(modelViewMatrix * vec4(p, 1.0)); }`,
    fragmentShader: /* glsl */ `
      uniform float uT; uniform vec3 uViolet; uniform float uGap; uniform float uDip; uniform float uPow; uniform float uFlash;
      varying vec2 vP;
      void main() {
        float r = length(vP);
        float g = clamp(uGap, 0.0, 1.0);
        // high: small, soft and faint. Low: the field is pressed out over the surface, wide, hard-edged and strong.
        float rc = mix(0.74, 0.4, g);
        float pool = (1.0 - smoothstep(rc * mix(0.86, 0.35, g), rc, r)) * mix(0.96, 0.6, g);
        // ripples running out over the surface from the pool's edge, stronger the lower it is
        float q = fract(r * 4.0 - uT * 1.6);
        float ring = exp(-(q - 0.5) * (q - 0.5) / 0.018) * smoothstep(rc * 0.8, rc, r) * (1.0 - smoothstep(rc, 0.98, r)) * mix(1.0, 0.45, g);
        // pressed into the surface: a dark dent inside a hot rim
        float dent = uDip * (1.0 - smoothstep(rc * 0.45, rc * 0.8, r));
        float rim = uDip * exp(-(r - rc * 0.9) * (r - rc * 0.9) / 0.004);
        float a = clamp(pool + ring + rim, 0.0, 0.97) * (1.0 - smoothstep(0.9, 1.0, r)) * uPow;
        vec3 col = uViolet * (1.0 + 0.8 * ring + 1.3 * rim + 0.3 * (1.0 - g)) * (1.0 - 0.7 * dent);
        // a landing's flash: white-hot at the pad, amber out to the pool's edge, over whatever the pool is doing
        float fl = clamp(uFlash, 0.0, 1.0);
        float hot = fl * (1.0 - smoothstep(0.08, 0.5 + 0.45 * fl, r));
        col = mix(col, mix(vec3(1.7, 0.78, 0.2), vec3(3.0, 2.8, 2.4), hot * hot), clamp(hot * 1.6, 0.0, 1.0));
        a = max(a, clamp(hot * 1.5, 0.0, 0.98));
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
  })
  const pool = new Mesh(poolG, poolM)
  pool.name = 'fieldPool'; pool.renderOrder = 2; pool.frustumCulled = false

  // ---- the turn's waves: half rings round the hull on one side (this is the right; the mesh is mirrored for the left)
  const NX = 54, NZ = 30, X0 = 0.3, X1 = 13, Z0 = -18, Z1 = 10
  const wp: number[] = []
  const at = (i: number, k: number): void => { wp.push(X0 + ((X1 - X0) * i) / NX, 0.03, Z0 + ((Z1 - Z0) * k) / NZ) }
  for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) { at(i, k); at(i + 1, k); at(i + 1, k + 1); at(i, k); at(i + 1, k + 1); at(i, k + 1) }
  const waveG = new BufferGeometry()
  waveG.setAttribute('position', new Float32BufferAttribute(wp, 3))
  const WAVE = /* glsl */ `
    uniform float uT; uniform float uTurn; uniform float uReach; uniform float uGain;
    // x: the crest (0 to 1), y: how much of the field is here (0 to 1), z: the crest drawn broad (what lifts the sheet)
    float ell(vec2 xz) { return length(vec2(xz.x / ${HULL.hw.toFixed(2)}, (xz.y - (${HULL.z.toFixed(2)})) / ${HULL.hl.toFixed(2)})); }
    vec3 wave(vec2 xz) {
      float e = ell(xz);
      float reach = (0.3 + 1.3 * uTurn) * uReach;
      float s = (e - 1.0) / reach;
      float env = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.5, 1.0, s)) * smoothstep(0.2, 1.4, xz.x);
      // gone before the sheet's own ends, fore and aft
      env *= smoothstep(${Z0.toFixed(1)}, ${(Z0 + 4).toFixed(1)}, xz.y) * (1.0 - smoothstep(${(Z1 - 5).toFixed(1)}, ${Z1.toFixed(1)}, xz.y));
      float p = fract((e - 1.0) / 0.46 - uT * 1.7);
      float d2 = (p - 0.5) * (p - 0.5);
      return vec3(exp(-d2 / (0.007 * uGain)), env * min(1.0, uTurn * 1.8), exp(-d2 / 0.03));
    }`
  const waveM = new ShaderMaterial({
    ...COMMON,
    uniforms: { uT, uViolet, uPull, uRise, uTurn: { value: 0 }, uReach: { value: seat ? 1 : 1.5 }, uGain: { value: seat ? 1 : 1.7 }, uCone: { value: seat ? 0.2 : 0.36 } },
    vertexShader: /* glsl */ `${WAVE}${PULL}
      uniform float uCone;
      varying vec2 vXZ;
      void main() {
        vec3 p = position;
        vec3 w = wave(p.xz);
        // a shallow cone, rising with the way out from the hull: the waves clear a wall's curl and a bank, and stand up to the eye behind
        p.y += 0.3 * w.z * w.y + uCone * ${HULL.hw.toFixed(2)} * max(0.0, ell(p.xz) - 1.0);
        vXZ = position.xz;
        gl_Position = projectionMatrix * pulled(modelViewMatrix * vec4(p, 1.0));
      }`,
    fragmentShader: /* glsl */ `${WAVE}
      uniform vec3 uViolet; varying vec2 vXZ;
      void main() {
        vec3 w = wave(vXZ);
        float a = min(0.97, w.y * (0.06 * uGain + 1.3 * w.x));
        if (a < 0.004) discard;
        gl_FragColor = vec4(uViolet * (0.9 + 0.9 * w.x), a);
        #include <colorspace_fragment>
      }`,
  })
  const waves = new Mesh(waveG, waveM)
  waves.name = 'fieldWaves'; waves.renderOrder = 2; waves.frustumCulled = false; waves.visible = false

  group.add(pool, skirt, waves)

  return {
    group,
    set(s) {
      const t = Number.isFinite(s.clock) ? s.clock : 0
      // kept small: a float loses its fine steps on a long clock
      uT.value = t % 600
      const rest = s.rest > 0.05 ? s.rest : 0.55
      const squash = clamp01(Number.isFinite(s.squash) ? (s.squash as number) : 0)
      const flash = clamp01(Number.isFinite(s.flash) ? (s.flash as number) : 0)
      // a landing presses the whole field flat on the course: the gap drawn as all but gone, whatever the hull's float says
      const gap = (Number.isFinite(s.gap) ? Math.min(3, Math.max(-0.6, s.gap)) : rest) * (1 - 0.9 * squash)
      const sq = Number.isFinite(s.squeeze) ? Math.min(1, Math.max(-1, s.squeeze)) : 0
      const air = clamp01(Number.isFinite(s.air) ? s.air : 0)
      const g01 = clamp01(gap / rest)
      // the pull never lifts the field as high as the hull's lip (PULL)
      uRise.value = Math.max(0.06, 0.8 * gap)
      uRiseSkirt.value = 0.5 * uRise.value
      // low: the foot of the field goes under the surface, and spreads
      const low = 1 - clamp01(gap / (rest * 0.6))
      const bot = -0.3 * low
      const breath = 0.92 + 0.08 * Math.sin(t * 2.2)
      const su = skirtM.uniforms
      su.uTop.value = Math.max(bot + 0.03, gap)
      su.uBot.value = bot
      su.uFlare.value = 0.14 + 0.5 * (1 - g01) + 0.9 * squash
      su.uPow.value = Math.min(1.25, (0.85 + 0.3 * Math.max(0, sq) + 0.25 * (1 - g01) + 0.3 * squash) * breath)
      su.uAir.value = air
      su.uRate.value = 1.6 + 0.9 * Math.max(0, sq)
      const pu2 = poolM.uniforms
      pu2.uGap.value = g01
      pu2.uDip.value = low
      pu2.uPow.value = (1 - air) * breath
      pu2.uFlash.value = flash
      pool.visible = air < 0.98 || flash > 0.01
      const turn = Number.isFinite(s.turn) ? Math.min(1, Math.max(-1, s.turn)) : 0
      const k = Math.abs(turn)
      waves.visible = k > 0.02
      // turning left, they push out to the right
      waves.scale.x = turn < 0 ? 1 : -1
      waveM.uniforms.uTurn.value = k
    },
    dispose() {
      skirtG.dispose(); skirtM.dispose(); poolG.dispose(); poolM.dispose(); waveG.dispose(); waveM.dispose()
    },
  }
}
