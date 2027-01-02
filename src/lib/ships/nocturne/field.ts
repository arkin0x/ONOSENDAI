/**
 * field.ts - NOCTURNE's own antigravity and its lip line, each drawn by a shader.
 *
 * | Part | What |
 * |---|---|
 * | `buildLens` | A LENS IN THE HOLLOW (the design's signature): the field under the cape bends what lies under it. A grid of the core's light on the track bows in toward the core and lifts off the surface into the hollow, most under the core and fading to nothing a craft's width away; its cross lines stream back under the craft with the speed, and the lens deepens with ACCEL and the cushion |
 * | `lipMaterial` | the lip line all round the cape, and a fine line on the cape's top: each side brightens as that side nears a wall |
 *
 * The lens is built in the TRACK's space (y = 0 the surface), as the class's shared field is (undertow/field.ts).
 * No allocation per frame.
 * Shader safety (BUILDER-RULES "black squares"): no pow, no normalize, no sqrt, every divisor a constant or held off
 * zero, every smoothstep with its edges in order, a varying clamped again in the fragment shader, the color clamped 0 to 64.
 */

import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, NormalBlending, ShaderMaterial } from 'three'

export interface LensShow {
  /** The cape's lip over the track, gibsons at scale 1. */
  gap: number
  /** -1 light to 1 squeezed. */
  squeeze: number
  /** The speed's share of the top, 0 to 1, and ACCEL's spool. */
  share: number
  accel: number
  /** 0 on the track to 1 in the air. */
  air: number
  clock: number
}

export interface NocturneLens {
  /** In the track's space: y = 0 is the surface. */
  group: Group
  set(s: LensShow): void
  dispose(): void
}

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0)
/** The grid's cells (across, along), and the lens's reach (across, along): a craft's width away there is nothing. */
const CELL = [0.55, 1.2] as const
const REACH = [2.3, 3.6] as const

/** `coreZ`: where the core's under face is along the craft. */
export function buildLens(coreZ: number, violet: string): NocturneLens {
  const group = new Group()
  group.name = 'lens'
  const HX = 5.2, HZ = 8.2, NX = 26, NZ = 40
  const pos: number[] = []
  const at = (i: number, k: number): void => { pos.push(-HX + (2 * HX * i) / NX, 0.03, coreZ - HZ + (2 * HZ * k) / NZ) }
  for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) { at(i, k); at(i + 1, k); at(i + 1, k + 1); at(i, k); at(i + 1, k + 1); at(i, k + 1) }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false, blending: NormalBlending,
    uniforms: { uViolet: { value: new Color(violet) }, uDeep: { value: 0.5 }, uScroll: { value: 0 }, uPow: { value: 1 }, uPulse: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uDeep;
      varying vec2 vXZ; varying float vK;
      void main() {
        vec3 p = position;
        vec2 c = vec2(0.0, ${coreZ.toFixed(3)});
        vec2 d = (p.xz - c) / vec2(${REACH[0].toFixed(2)}, ${REACH[1].toFixed(2)});
        float k = exp(-min(dot(d, d), 30.0));
        // the track's lines bow in toward the core, and lift off the surface into the hollow
        p.xz = c + (p.xz - c) * (vec2(1.0) - vec2(0.42, 0.3) * k);
        p.y += uDeep * k * k;
        vXZ = position.xz; vK = k;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uViolet; uniform float uScroll; uniform float uPow; uniform float uPulse;
      varying vec2 vXZ; varying float vK;
      void main() {
        float k = clamp(vK, 0.0, 1.0);
        float w = 0.038 + 0.026 * k;
        float gx = abs(fract(vXZ.x / ${CELL[0].toFixed(2)} + 0.5) - 0.5) * ${CELL[0].toFixed(2)};
        float gz = abs(fract((vXZ.y - uScroll) / ${CELL[1].toFixed(2)} + 0.5) - 0.5) * ${CELL[1].toFixed(2)};
        float line = max(exp(-min(gx * gx / (w * w), 40.0)), exp(-min(gz * gz / (w * w), 40.0)));
        float s = smoothstep(0.02, 0.75, k);
        float a = clamp(line * smoothstep(0.008, 0.14, k) * uPow, 0.0, 0.97);
        if (a < 0.004) discard;
        vec3 col = uViolet * (0.55 + 2.1 * s + uPulse * s);
        gl_FragColor = vec4(clamp(col, 0.0, 64.0), a);
        #include <colorspace_fragment>
      }`,
  })
  const sheet = new Mesh(g, m)
  sheet.name = 'lensSheet'; sheet.renderOrder = 2; sheet.frustumCulled = false
  group.add(sheet)
  let scroll = 0, was = NaN
  return {
    group,
    set(s) {
      const t = Number.isFinite(s.clock) ? s.clock : 0
      const dt = Number.isFinite(was) ? Math.min(0.1, Math.max(0, t - was)) : 0
      was = t
      const share = clamp01(Number.isFinite(s.share) ? s.share : 0), accel = clamp01(Number.isFinite(s.accel) ? s.accel : 0)
      const sq = Number.isFinite(s.squeeze) ? Math.min(1, Math.max(-1, s.squeeze)) : 0
      const air = clamp01(Number.isFinite(s.air) ? s.air : 0)
      const gap = Number.isFinite(s.gap) ? Math.min(4, Math.max(0, s.gap)) : 1
      // the cross lines stream back under the craft; kept inside one cell, so a float never loses its fine steps
      scroll = (scroll + dt * 7 * share) % CELL[1]
      const u = m.uniforms
      u.uScroll.value = scroll
      // the lens lifts the lines up past the lip into the hollow, deeper under the throttle and a squeezed cushion; in the air it lets go
      u.uDeep.value = (gap + 0.22 + 0.3 * accel + 0.22 * Math.max(0, sq)) * (1 - 0.8 * air)
      u.uPow.value = (1 - 0.85 * air) * (0.85 + 0.15 * Math.sin(t * 1.6))
      u.uPulse.value = 0.5 * accel + 0.9 * Math.max(0, sq)
    },
    dispose() { g.dispose(); m.dispose() },
  }
}

/**
 * The lip's light. uv.x: the side (0 left, 1 right); uv.y: 0 the lip line itself (always lit), 1 the fine line on the
 * cape's top (dark until that side nears a wall). uL, uR: how near each side is, 0 to 1.
 */
export function lipMaterial(violet: string): ShaderMaterial {
  return new ShaderMaterial({
    toneMapped: false,
    uniforms: { uViolet: { value: new Color(violet) }, uBase: { value: 1 }, uL: { value: 0 }, uR: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uViolet; uniform float uBase; uniform float uL; uniform float uR;
      varying vec2 vUv;
      void main() {
        float near = clamp(mix(uL, uR, step(0.5, vUv.x)), 0.0, 1.0);
        float k = mix(uBase + 2.6 * near, 0.03 + 3.0 * near, step(0.5, vUv.y));
        vec3 col = mix(uViolet, vec3(1.0), 0.35 * near) * k;
        gl_FragColor = vec4(clamp(col, 0.0, 64.0), 1.0);
        #include <colorspace_fragment>
      }`,
  })
}
