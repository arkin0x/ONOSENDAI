/**
 * field.ts - APSIS's own antigravity, drawn by a shader: RIPPLES PRESSED INTO THE TRACK (the design's signature). A
 * ring is pressed into the surface under the core on every beat, spreads like a stone dropped in water and is left
 * behind as the craft moves on, fading. The beats come quicker with the speed and ACCEL, and the rings burn brighter on
 * a landing. With them, the push itself: three rings hanging in the hollow, stepping down to the track.
 *
 * Built in the TRACK's space (y = 0 the surface), as the class's shared field is (undertow/field.ts): the hull rises
 * and squats over it. No allocation per frame.
 * Shader safety (BUILDER-RULES "black squares"): no pow, no normalize, no sqrt but length() of a finite vector, every
 * divisor a constant or held off zero, every smoothstep with its edges in order, the color clamped 0 to 64.
 */

import { AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, NormalBlending, ShaderMaterial, TorusGeometry } from 'three'

export interface RippleShow {
  /** The belly's lip over the track, gibsons at scale 1, and at rest. */
  gap: number
  rest: number
  /** -1 light to 1 squeezed. */
  squeeze: number
  /** The speed's share of the top, 0 to 1, and ACCEL's spool. */
  share: number
  accel: number
  /** 0 on the track to 1 in the air. */
  air: number
  clock: number
}

export interface ApsisField {
  /** In the track's space: y = 0 is the surface. */
  group: Group
  set(s: RippleShow): void
  dispose(): void
}

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0)
/** How many rings live at once, and the sheet they are drawn on (x across, z from ahead of the core to far behind). */
const RINGS = 6
const X = 7.5, Z0 = -6.5, Z1 = 33

/** `coreZ`: where the core's under face is along the craft. `hang`: the top of the hollow over the track at rest (the hanging rings start under it). `horns`: each horn's tip (x, z). */
export function buildRipples(coreZ: number, hang: number, violet: string, horns: ReadonlyArray<readonly [number, number]> = []): ApsisField {
  const group = new Group()
  group.name = 'ripples'
  const vio = new Color(violet)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([-X, 0.02, coreZ + Z0, X, 0.02, coreZ + Z0, X, 0.02, coreZ + Z1, -X, 0.02, coreZ + Z0, X, 0.02, coreZ + Z1, -X, 0.02, coreZ + Z1], 3))
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, blending: NormalBlending,
    uniforms: { uViolet: { value: vio }, uBeat: { value: 0 }, uDrift: { value: 0 }, uPow: { value: 1 }, uPress: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = vec2(position.x, position.z - (${coreZ.toFixed(3)})); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uViolet; uniform float uBeat; uniform float uDrift; uniform float uPow; uniform float uPress;
      varying vec2 vP;
      void main() {
        float rings = 0.0;
        for (int k = 0; k < ${RINGS}; k++) {
          // this ring's age in beats: born under the core, it spreads, and the craft leaves it behind
          float age = clamp(uBeat, 0.0, 1.0) + float(k);
          float life = age / ${RINGS.toFixed(1)};
          float rx = 0.55 + 0.82 * age;
          vec2 d = vec2(vP.x, vP.y - uDrift * age) / vec2(rx, rx * 1.2);
          float q = (length(d) - 1.0) * rx / 0.075;
          float fade = (1.0 - life) * (1.0 - life) * smoothstep(0.0, 0.07, life);
          rings += exp(-min(q * q, 40.0)) * fade;
        }
        // the press itself: a soft pool under the core, hot on a landing
        float pr = length(vP / vec2(1.7, 2.1));
        float pool = (1.0 - smoothstep(0.15, 1.0, pr)) * (0.22 + 0.7 * uPress);
        // gone before the sheet's own edges
        float edge = (1.0 - smoothstep(${(X - 1.5).toFixed(1)}, ${X.toFixed(1)}, abs(vP.x))) * smoothstep(${Z0.toFixed(1)}, ${(Z0 + 1.5).toFixed(1)}, vP.y) * (1.0 - smoothstep(${(Z1 - 5).toFixed(1)}, ${Z1.toFixed(1)}, vP.y));
        float a = clamp((rings * 1.15 + pool) * uPow * edge, 0.0, 0.97);
        if (a < 0.004) discard;
        vec3 col = uViolet * (0.85 + 1.5 * min(rings, 1.5) + 1.2 * uPress);
        gl_FragColor = vec4(clamp(col, 0.0, 64.0), a);
        #include <colorspace_fragment>
      }`,
  })
  const sheet = new Mesh(g, m)
  sheet.name = 'rippleSheet'; sheet.renderOrder = 2; sheet.frustumCulled = false

  // the push, hanging in the hollow: three rings stepping down to the track (their heights a share of the hollow's)
  const hp: number[] = []
  for (let i = 0; i < 3; i++) {
    const t = new TorusGeometry(0.5 + i * 0.3, 0.018, 5, 40).toNonIndexed()
    const p = t.getAttribute('position')
    // the ring lies flat, a little longer than wide; y is its share of the hollow's height
    for (let k = 0; k < p.count; k++) hp.push(p.getX(k), 0.82 - i * 0.27 + p.getZ(k) / Math.max(0.2, hang), coreZ + p.getY(k) * 1.25)
    t.dispose()
  }
  // and a small pair under each horn, close over the track
  for (const [hx, hz] of horns) for (let i = 0; i < 2; i++) {
    const t = new TorusGeometry(0.3 + i * 0.22, 0.014, 5, 24).toNonIndexed()
    const p = t.getAttribute('position')
    for (let k = 0; k < p.count; k++) hp.push(hx + p.getX(k), 0.26 - i * 0.12 + p.getZ(k) / Math.max(0.2, hang), hz + p.getY(k))
    t.dispose()
  }
  const hg = new BufferGeometry()
  hg.setAttribute('position', new Float32BufferAttribute(hp, 3))
  const hm = new MeshBasicMaterial({ color: vio.clone(), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide })
  const rings = new Mesh(hg, hm)
  rings.name = 'rippleHang'; rings.renderOrder = 3; rings.frustumCulled = false
  rings.scale.y = hang

  group.add(sheet, rings)
  let beat = 0, was = NaN
  return {
    group,
    set(s) {
      const t = Number.isFinite(s.clock) ? s.clock : 0
      const dt = Number.isFinite(was) ? Math.min(0.1, Math.max(0, t - was)) : 0
      was = t
      const share = clamp01(Number.isFinite(s.share) ? s.share : 0), accel = clamp01(Number.isFinite(s.accel) ? s.accel : 0)
      const sq = Number.isFinite(s.squeeze) ? Math.min(1, Math.max(-1, s.squeeze)) : 0
      const air = clamp01(Number.isFinite(s.air) ? s.air : 0)
      const rest = s.rest > 0.05 ? s.rest : 0.8
      const gap = Number.isFinite(s.gap) ? Math.min(4, Math.max(0.05, s.gap)) : rest
      // a beat for each ring it presses: quicker with the speed and the throttle. Kept in 0 to 1: the rings hand on to the next as it turns over.
      beat = (beat + dt * (0.7 + 2.1 * share + 0.8 * accel)) % 1
      const press = Math.max(0, sq)
      const u = m.uniforms
      u.uBeat.value = beat
      // left behind: nothing at rest (a stone dropped in still water), a long trail at the top
      u.uDrift.value = 4.6 * share
      u.uPress.value = press
      u.uPow.value = (1 - air) * (0.95 + 0.25 * accel + 0.5 * press)
      sheet.visible = air < 0.98
      // the hanging rings: from the hollow's top down to the track, pulsing once a beat, let go in the air
      rings.scale.y = gap + (hang - rest)
      const pulse = 1 - beat
      hm.color.copy(vio).multiplyScalar((1 - 0.7 * air) * (0.3 + 0.4 * pulse * pulse + 0.3 * press))
    },
    dispose() { g.dispose(); m.dispose(); hg.dispose(); hm.dispose() },
  }
}
