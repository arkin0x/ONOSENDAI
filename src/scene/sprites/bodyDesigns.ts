/**
 * bodyDesigns.ts - the cast of sprite bodies (ideation/sprite-designs/DESIGNS.md; owner, 2026-12-25: "i don't want all
 * sprites to be balls of light", "having different kinds to find", "some sprites mathematical, pixelated, or geometric
 * too"). Each is a template (what one instance is drawn with) and a body function in GLSL (where its vertices are, from
 * the genome, the time and the mood), drawn by the one shader in bodyShader.ts, one instanced mesh a design
 * (bodyMeshes.ts).
 *
 * Every design is its own entry in BODY_DESIGNS, and a kind names one by its id (lib/sprites/kinds.ts, through
 * bodies.ts): dropping a design is dropping its line there and its kind's line in the kinds table. Ported from the
 * design lab (lab/src/designs.ts) as drawn there, with: the Lamp grid's frames from the CPU (lampFrames.ts), the
 * Knot's strands at KNOT_SEGS segments (half the lab's cost, Fable's own suggestion), and the numbers each design takes
 * of the sprite (`extra`) read from the sprite, not the lab's stand-ins.
 *
 * Look only (DECK-0011 §6). The glsl text is the lab's, line for line where not said otherwise above.
 */

import { BodyTemplate } from './bodyShader'
import { LAMP_FRAMES, LAMP_W, lampRung } from './lampFrames'
import { LIFE_H, LIFE_W, lifeShip } from './lifeShips'

/** What a design reads of a sprite on the CPU, for its own number (iState.w). */
export interface BodyInput {
  /** Its genome (the sprite's digest, 32 bytes). */
  dna: Uint8Array
  /** Its number of lights, 1 to 21 (§3.5). */
  lights: number
  /** Seconds since the newest block came (the Corona's burst). */
  sinceBlockS: number
}

export interface BodyDesign {
  id: string
  /** Its body radius, in the sprite's body radii. */
  size: number
  /** The heading it is pictured with (the CODEX's picture, hud/bodySnapshot.ts): the lab's. */
  pose: readonly [number, number, number]
  /** The design's own number (iState.w). */
  extra?: (s: BodyInput) => number
  build: (t: BodyTemplate) => void
  glsl: string
}

type Design = BodyDesign

/** The Knot's segments a strand (the lab's 176 was nine times today's lights). */
export const KNOT_SEGS = 120

const P = (part: number, u = 0, v = 0): [number, number, number] => [part, u, v]

// ---------------------------------------------------------------- organic light

const jelly: Design = {
  id: 'jelly', size: 1, pose: [0.35, 0.8, 0.45],
  build(t: BodyTemplate) {
    for (let m = 0; m < 9; m++) t.strand(m, 0, 1, 9)
    t.strand(20, 0, 1, 36); t.strand(21, 0, 1, 24, { w: 0.7 })
    for (let k = 0; k < 7; k++) t.strand(30 + k, 0, 1, 9)
    t.glow(40, 0, 0, 2.2)
  },
  glsl: /* glsl */ `
  float jBeat() { float b = 0.5 + 0.5 * sin(T * (1.6 + 1.4 * E.y + SHY * 2.0) + PH); return b * b * (3.0 - 2.0 * b); }
  vec2 bell(float u) { // radius, height along the axis
    float beat = jBeat();
    float R = (0.62 + 0.2 * E.x) * (1.0 - 0.4 * SHY + 0.22 * CUR);
    float H = (0.55 + 0.35 * (1.0 - E.x)) * (1.0 + 0.3 * SHY - 0.25 * CUR);
    float a = u * 1.75;
    float sq = mix(0.26, 0.1, SHY) * beat * smoothstep(0.15, 1.0, u);
    return vec2(R * sin(a) * (1.0 - sq), H * cos(a) * (1.0 + 0.14 * beat) + 0.25);
  }
  vec3 body(float part, float u, float v) {
    float N = 5.0 + pick(D.x, 5.0);
    float NT = 3.0 + pick(D.y, 5.0);
    float beat = jBeat();
    float ph = T * (1.6 + 1.4 * E.y) + PH;
    if (part < 9.5) {
      if (part > N - 0.5) { gLight = 0.0; return vec3(0.0); }
      float th = TAU * part / N;
      vec2 b = bell(u);
      gLight = 0.5 + 0.5 * u;
      return vec3(b.x * cos(th), b.x * sin(th), b.y);
    }
    if (part < 21.5) {
      float at = part < 20.5 ? 1.0 : 0.56;
      vec2 b = bell(at);
      float th = TAU * u;
      float r = b.x * (1.0 + 0.09 * E.z * cos(N * th) * (at > 0.9 ? 1.0 : 0.0));
      gLight = at > 0.9 ? 1.0 : 0.45;
      return vec3(r * cos(th), r * sin(th), b.y);
    }
    if (part < 39.5) {
      float k = part - 30.0;
      if (k > NT - 0.5) { gLight = 0.0; return vec3(0.0); }
      float th = TAU * (k + 0.5) / NT;
      vec2 b = bell(1.0);
      float L = (1.1 + 1.6 * D.z) * (1.0 - 0.55 * SHY);
      float r = b.x * (0.8 - 0.35 * u + CUR * 0.9 * u) + 0.16 * u * sin(u * 5.0 - ph + k * 2.4);
      float th2 = th + 0.25 * u * cos(u * 4.0 - ph * 0.8 + k);
      gLight = 1.0 - 0.8 * u; gWidth = 1.0 - 0.5 * u;
      return vec3(r * cos(th2), r * sin(th2), b.y - u * L * (1.0 + 0.3 * (beat - 0.5)));
    }
    gLight = 0.7 + 0.8 * beat + CUR; gWhite = 0.6;
    return vec3(0.0, 0.0, bell(0.45).y);
  }`,
}

const moth: Design = {
  id: 'moth', size: 1, pose: [0.5, 0.72, 0.48],
  build(t: BodyTemplate) {
    for (const w of [0, 1]) {
      t.tri(P(w, 0.04, 0), P(w, 1, 0.75), P(w, 0.8, -0.45))
      t.tri(P(w, 0.04, 0), P(w, 0.8, -0.45), P(w, 0.3, -1))
      for (let k = 0; k < 4; k++) t.strand(w, 0, 0.95, 4, { v: 100 + k, w: 0.7 })
    }
    for (const w of [2, 3]) {
      t.tri(P(w, 0.04, 0.3), P(w, 0.7, 0.5), P(w, 1, -0.6))
      t.tri(P(w, 0.04, 0.3), P(w, 1, -0.6), P(w, 0.25, -0.7))
    }
    t.strand(10, 0, 1, 4, { w: 1.6 })
    t.strand(11, 0, 1, 5, { w: 0.6 }); t.strand(12, 0, 1, 5, { w: 0.6 })
    t.glow(13, 0, 0, 1.3); t.glow(14, 0, 0, 1.3); t.glow(15, 0, 0, 1.1)
  },
  glsl: /* glsl */ `
  vec3 wing(float w, float u, float v) {
    float side = mod(w, 2.0) < 0.5 ? -1.0 : 1.0;
    float hind = step(1.5, w);
    float span = mix(1.1 + 0.5 * D.x, 0.65 + 0.4 * D.z, hind);
    float sweep = mix(-0.1 + 0.6 * D.y, -0.25 - 0.7 * E.x, hind);
    float chord = mix(0.62 + 0.25 * E.y, 0.75, hind);
    float rate = mix(9.0 + 6.0 * E.z, 2.4, CUR);
    float amp = mix(mix(1.0, 0.1, SHY), 0.3, CUR);
    float base = mix(mix(0.25, 1.38, SHY), 0.06, CUR);
    float env = 0.8 + 0.2 * sin(T * 1.3 + PH);
    float th = base + amp * env * 0.95 * sin(T * rate + PH - u * 0.9 - hind * 0.7);
    float x = span * u;
    float z = sweep * u + v * chord * (1.0 - 0.5 * u) + mix(0.14, -0.26, hind);
    return vec3(side * x * cos(th), x * sin(th), z);
  }
  vec3 body(float part, float u, float v) {
    if (part < 3.5) {
      if (v > 50.0) { // a vein
        float k = v - 100.0;
        float veins = 2.0 + pick(E.w, 3.0);
        if (k > veins - 0.5) { gLight = 0.0; return vec3(0.0); }
        gLight = 0.7 - 0.3 * u;
        return wing(part, u, mix(0.6, -0.85, (k + 0.5) / veins) * u);
      }
      return wing(part, u, v);
    }
    if (part < 10.5) { gLight = 1.2; gWhite = 0.5; gWidth = 1.0 - 0.6 * abs(u - 0.4); return vec3(0.0, 0.0, mix(0.42, -0.5, u)); }
    if (part < 12.5) {
      float s = part < 11.5 ? -1.0 : 1.0;
      gLight = 0.8 - 0.4 * u;
      return vec3(s * (0.05 + 0.3 * u - 0.12 * CUR * u), 0.22 * u * u + 0.1 * SHY * u, 0.42 + (0.45 + 0.25 * CUR) * u - 0.25 * u * u);
    }
    if (part < 14.5) { gLight = (0.35 + 0.8 * D.w) * (1.0 + 2.0 * CUR); gWhite = 0.5; return wing(part - 13.0, 0.62, -0.1); }
    gLight = 1.0; gWhite = 0.7; return vec3(0.0, 0.0, 0.42);
  }`,
}

const school: Design = {
  id: 'school', size: 1.2, pose: [0.75, 0.1, 0.5],
  extra: (s) => Math.max(5, s.lights),
  build(t: BodyTemplate) { for (let k = 0; k < 21; k++) { t.tri(P(k, 0), P(k, 2), P(k, 1), 1.6); t.tri(P(k, 0), P(k, 1), P(k, 3), 1.6) } },
  glsl: /* glsl */ `
  vec3 body(float part, float u, float v) {
    if (part > X - 0.5) { gLight = 0.0; return vec3(0.0); }
    float k = part;
    float g = fract(k * 0.61803398875 + D.y), g2 = fract(k * 0.7548776662 + D.z);
    float spread = (0.5 + 0.13 * sqrt(X)) * mix(1.0, 0.4, SHY) * mix(1.0, 1.45, CUR);
    float ang = TAU * g, rr = sqrt(g2);
    float zf = (fract(k * 0.5698402910 + E.x) - 0.5) * 2.0;
    float form = E.y;
    vec3 o = vec3(rr * cos(ang) * mix(0.5, 0.9, form), rr * sin(ang) * mix(0.35, 0.9, form), zf * mix(1.6, 0.8, form)) * spread;
    o.z *= mix(1.0, 0.3, CUR);
    float w = T * (0.9 + 0.8 * E.z) * mix(1.0, 1.7, SHY) + PH;
    o += 0.12 * vec3(sin(w * 1.3 + k * 1.7), sin(w * 1.1 + k * 2.3), sin(w * 0.9 + k * 0.9));
    float turn = w * 0.7 - o.z * 1.2;
    float yaw = 0.35 * sin(turn) + 0.08 * sin(w * 2.3 + k);
    float roll = 1.1 * sin(turn + 0.6);
    float len = 0.22 + 0.16 * D.w, wid = len * (0.16 + 0.12 * E.w);
    vec3 lp = u < 0.5 ? vec3(0.0, 0.0, len) : u < 1.5 ? vec3(0.05 * sin(w * 6.0 + k * 2.0), 0.0, -len * 0.85) : u < 2.5 ? vec3(-wid, wid * 0.6, -len * 0.1) : vec3(wid, wid * 0.6, -len * 0.1);
    lp.xy = rot(roll) * lp.xy;
    lp.xz = rot(yaw) * lp.xz;
    gLight = 0.75 + 0.45 * g;
    return o + lp;
  }`,
}

const eel: Design = {
  id: 'eel', size: 1, pose: [0.7, 0.3, 0.6],
  build(t: BodyTemplate) {
    t.strand(0, 0, 1, 26, { w: 1.3 }); t.strand(1, 0.02, 1, 24, { w: 0.8 }); t.strand(2, 0.02, 1, 24, { w: 0.8 })
    for (let j = 0; j < 20; j++) { t.seg(100 + j, 0, 0, 0, 1, 0.6); t.seg(200 + j, 0, 0, 0, 1, 0.6) }
    t.tri(P(5, 0), P(5, 1), P(5, 3), 1.5); t.tri(P(5, 0), P(5, 3), P(5, 2), 1.5)
    t.glow(6, 0, 0, 1.4)
  },
  glsl: /* glsl */ `
  vec3 spine(float s) {
    s = clamp(s, 0.0, 1.0);
    float L = 2.6 + 1.8 * D.x;
    float w = T * (2.2 + 1.5 * E.x) * mix(1.0, 0.45, CUR) + PH;
    float kk = 5.0 + 4.0 * D.y;
    float A = (0.07 + 0.34 * s) * (0.8 + 0.5 * E.y);
    vec3 p = vec3(A * sin(kk * s - w), 0.5 * A * sin(kk * 0.6 * s - w * 0.7 + 1.0), 0.9 - L * s);
    float lift = CUR * (1.0 - smoothstep(0.0, 0.45, s));
    p.y += 0.6 * lift * lift; p.x += 0.2 * lift * sin(T * 1.2);
    float th = s * TAU * 1.6 + T * 0.4, r = 0.75 * (1.0 - 0.55 * s);
    vec3 c = vec3(r * sin(th), 0.3 * s - 0.15, r * cos(th) - 0.2);
    return mix(p, c, smoothstep(0.0, 1.0, SHY));
  }
  float girth(float s) { s = clamp(s, 0.0, 1.0); return (0.07 + 0.14 * E.z) * pow(1.0 - s + 1e-4, 0.7) * smoothstep(0.0, 0.07, s); }
  vec3 body(float part, float u, float v) {
    float beatL = 0.55 + 0.9 * pow4(sin(u * 9.0 - T * 3.0 * (1.0 + CUR) + PH));
    if (part < 0.5) { gLight = beatL; gWhite = 0.45; return spine(u); }
    if (part < 2.5) { gLight = 0.55; float s = part < 1.5 ? 1.0 : -0.6; return spine(u) + vec3(0.0, s * girth(u), 0.0); }
    if (part > 99.5) {
      bool fringe = part > 199.5;
      float j = part - (fringe ? 200.0 : 100.0);
      float N = 8.0 + pick(D.z, 13.0);
      if (j > N - 0.5) { gLight = 0.0; return vec3(0.0); }
      float s = (j + 1.0) / (N + 1.0);
      float g = girth(s);
      gLight = 0.5;
      if (!fringe) return spine(s) + vec3(0.0, mix(-0.6, 1.0, v) * g, 0.0);
      float f = (0.08 + 0.3 * E.w) * (D.w > 0.3 ? 1.0 : 0.0) * (1.0 - 0.5 * s);
      if (f <= 0.0) { gLight = 0.0; return vec3(0.0); }
      gLight = 0.7 - 0.5 * v;
      return spine(s + v * 0.035) + vec3(0.0, g + v * f, 0.0);
    }
    vec3 h = spine(0.0), ahead = sn(h - spine(0.05));
    if (part < 5.5) {
      gLight = 1.1; gWhite = 0.4;
      if (u < 0.5) return h + ahead * 0.3;
      if (u < 1.5) return h + vec3(0.0, 0.11, 0.0);
      if (u < 2.5) return h + vec3(0.0, -0.08, 0.0);
      return spine(0.06);
    }
    gLight = 1.3 + CUR; gWhite = 0.8; return h + ahead * 0.08;
  }`,
}

const ray: Design = {
  id: 'ray', size: 2.2, pose: [0.55, 0.62, 0.5],
  build(t: BodyTemplate) {
    for (let j = 0; j < 9; j++) for (const s of [-1, 1]) t.strand(j, 0.05, 1, 5, { v: s, w: 0.7 })
    for (const s of [-1, 1]) { t.strand(20, 0, 1, 16, { v: s, w: 1.2 }); t.strand(23, 0, 1, 4, { v: s }) }
    t.strand(21, 0, 1, 6, { w: 1.4 }); t.strand(22, 0, 1, 12)
    t.glow(24, 0, 0, 1.2); t.glow(25, -1, 0, 1); t.glow(25, 1, 0, 1)
  },
  glsl: /* glsl */ `
  vec3 wingS(float c, float s) {
    c = clamp(c, 0.0, 1.0);
    float span = 1.0 + 0.5 * D.x;
    float c0 = 0.34 + 0.1 * D.y;
    // A kite: widest at c0, where the tip is a point; the trailing edge hollow.
    float plan = c < c0 ? pow(max(c / c0, 1e-4), 0.75) : pow(max((1.0 - c) / (1.0 - c0), 1e-4), 1.3 + 0.8 * D.y);
    float a = abs(s);
    float w = T * (1.5 + 1.0 * E.x) * mix(1.0, 0.55, CUR) + PH;
    float amp = (0.42 + 0.25 * E.y) * mix(1.0, 0.25, SHY) * mix(1.0, 1.3, CUR);
    float y = amp * a * sqrt(a) * sin(w - c * 1.6 - a * 1.3) - SHY * 0.55 * a * a;
    float z = 0.55 - 1.1 * c - 0.5 * a * a * (0.5 + D.z);
    vec3 p = vec3(sign(s) * span * plan * a * cos(clamp(y, -1.2, 1.2) * 0.7), y, z);
    p.xy = rot(CUR * 0.85) * p.xy;
    return p;
  }
  vec3 body(float part, float u, float v) {
    float w = T * (1.5 + 1.0 * E.x) + PH;
    if (part < 8.5) {
      float N = 5.0 + pick(D.w, 5.0);
      if (part > N - 0.5) { gLight = 0.0; return vec3(0.0); }
      gLight = 0.3 + 0.5 * pow4(sin(w * 0.8 - part * 0.7 - u));
      return wingS((part + 0.5) / N, v * u);
    }
    if (part < 20.5) { gLight = 0.8; return wingS(u, v); }
    if (part < 21.5) { gLight = 1.1; gWhite = 0.5; return wingS(u, 0.0); }
    if (part < 22.5) {
      float L = 1.6 + 1.5 * E.z;
      gLight = 1.0 - 0.85 * u; gWidth = 1.0 - 0.6 * u;
      vec3 p = wingS(1.0, 0.0) + vec3(0.08 * u * sin(u * 5.0 - w * 1.3), 0.12 * u * sin(u * 6.0 - w * 1.5), -u * L);
      return p;
    }
    if (part < 23.5) { gLight = 0.9 - 0.4 * u; return wingS(0.0, 0.0) + vec3(v * (0.12 + 0.1 * sin(u * PI)), -0.08 * u, 0.05 + 0.32 * u); }
    if (part < 24.5) { gLight = 0.9; return wingS(1.0, 0.0) + vec3(0.0, 0.0, -(1.6 + 1.5 * E.z)); }
    gLight = 1.0 + CUR; gWhite = 0.7; return wingS(0.05, 0.0) + vec3(u * 0.1, 0.03, 0.0);
  }`,
}

const crane: Design = {
  id: 'crane', size: 1.6, pose: [0.62, 0.38, 0.65],
  build(t: BodyTemplate) {
    t.tri(P(0, 0), P(0, 2), P(0, 1), 1.4); t.tri(P(0, 0), P(0, 1), P(0, 3), 1.4)
    for (const s of [1, 2]) {
      t.tri(P(s, 0), P(s, 2), P(s, 1), 1.2); t.tri(P(s, 1), P(s, 2), P(s, 3), 1.2); t.tri(P(s, 2), P(s, 4), P(s, 3), 1.2)
      for (let k = 0; k < 4; k++) t.seg(s, 10 + k, 0, 0, 1, 0.7)
    }
    t.strand(10, 0, 1, 7, { w: 1.1 })
    t.tri(P(11, 0), P(11, 1), P(11, 2), 2)
    for (let k = 0; k < 5; k++) t.strand(30 + k, 0, 1, 10, { w: 0.9 })
    t.glow(12, 0, 0, 1)
  },
  glsl: /* glsl */ `
  vec3 neck(float u) {
    float L = (0.6 + 0.5 * D.y) * mix(1.0, 0.5, SHY);
    return vec3(CUR * 0.4 * u * u, (0.22 + 0.3 * SHY) * u * u + 0.03, 0.35 + L * u * (1.0 - 0.25 * SHY * u));
  }
  vec3 wingC(float s, float c) {
    float side = s < 1.5 ? -1.0 : 1.0;
    float span = (1.2 + 0.6 * D.x) * mix(1.0, 0.6, SHY);
    float glide = 0.3 + 0.7 * smoothstep(-0.2, 0.4, sin(T * 0.5 + PH));
    float A = (0.55 + 0.2 * E.x) * glide * mix(1.0, 0.25, CUR);
    float w = T * (2.4 + 1.2 * E.y) + PH;
    float a1 = A * sin(w) + 0.12 + 0.7 * SHY, a2 = a1 + A * 0.9 * sin(w - 1.1) - 0.5 * SHY;
    float s1 = span * 0.55, s2 = span * 0.45;
    float back = 0.25 + 0.5 * SHY;
    vec3 r0 = vec3(side * 0.04, 0.05, 0.24), r1 = vec3(side * 0.04, 0.05, -0.26);
    vec3 e = vec3(side * s1 * cos(a1), 0.05 + s1 * sin(a1), 0.0);
    vec3 tip = e + vec3(side * s2 * cos(a2), s2 * sin(a2), -back * 1.4);
    if (c < 0.5) return r0;
    if (c < 1.5) return r1;
    if (c < 2.5) return e + vec3(0.0, 0.0, 0.2);
    if (c < 3.5) return e + vec3(0.0, 0.0, -0.3 - back * 0.3);
    return tip;
  }
  vec3 body(float part, float u, float v) {
    if (part < 0.5) {
      gLight = 1.1;
      if (u < 0.5) return vec3(0.0, 0.0, 0.36);
      if (u < 1.5) return vec3(0.0, 0.0, -0.42);
      if (u < 2.5) return vec3(0.0, 0.13, 0.0);
      return vec3(0.0, -0.1, -0.02);
    }
    if (part < 2.5) {
      if (u > 9.5) { // primaries off the trailing edge
        float k = u - 10.0;
        float side = part < 1.5 ? -1.0 : 1.0;
        vec3 a = mix(wingC(part, 3.0), wingC(part, 4.0), (k + 0.6) / 4.2);
        gLight = 0.8 - 0.5 * v;
        return a + v * vec3(side * 0.1, -0.02, -0.2 - 0.15 * E.w);
      }
      return wingC(part, u);
    }
    if (part < 10.5) { gLight = 1.0; return neck(u); }
    if (part < 11.5) {
      vec3 h = neck(1.0); gLight = 1.3; gWhite = 0.5;
      if (u < 0.5) return h + vec3(0.0, 0.03, -0.04);
      if (u < 1.5) return h + vec3(CUR * 0.12, -0.03, 0.24);
      return h + vec3(0.0, -0.06, -0.02);
    }
    if (part < 12.5) { gLight = 0.9 + CUR; gWhite = 0.8; return neck(1.0); }
    float k = part - 30.0;
    float n = 2.0 + pick(E.z, 4.0);
    if (k > n - 0.5) { gLight = 0.0; return vec3(0.0); }
    float ang = (k - (n - 1.0) * 0.5) * 0.16 * (1.0 + 1.4 * CUR);
    float L = 1.2 + 1.3 * D.z;
    gLight = 1.0 - 0.8 * u; gWidth = 1.0 - 0.5 * u;
    return vec3(sin(ang) * u * L, 0.09 * u * sin(u * 6.0 - T * 3.0 + k * 1.7), -0.42 - cos(ang) * u * L);
  }`,
}

// ---------------------------------------------------------------- geometric

const fold: Design = {
  id: 'fold', size: 1, pose: [0.25, 0.45, 0.85],
  build(t: BodyTemplate) {
    for (let layer = 0; layer < 2; layer++) for (let half = 0; half < 2; half++) for (let i = 0; i < 6; i++) {
      const p = i + 8 * half + 16 * layer
      t.tri(P(p, 0), P(p, 1), P(p, 2), layer ? 2.2 : 1.3)
    }
    t.glow(99, 0, 0, 2)
  },
  glsl: /* glsl */ `
  vec3 body(float part, float u, float v) {
    float spin = T * (0.3 + 0.3 * E.z) * mix(1.0, 2.5, SHY) + PH;
    if (part > 98.0) { gLight = 0.5 + 1.2 * CUR + 0.5 * (0.5 - 0.5 * cos(T * (0.7 + 0.8 * E.x) + PH)); gWhite = 0.7; return vec3(0.0); }
    float layer = step(15.5, part); float q = part - 16.0 * layer;
    float hf = step(7.5, q); float i = q - 8.0 * hf;
    float N = 3.0 + pick(D.x, 4.0);
    if (i > N - 0.5) { gLight = 0.0; return vec3(0.0); }
    float sc = layer < 0.5 ? 1.0 : 0.45 + 0.2 * E.y;
    float R = 0.55 * sc;
    float tw = hf * (PI / N) * step(0.5, D.w) + layer * PI / N;
    float a0 = TAU * i / N + tw, a1 = TAU * (i + 1.0) / N + tw;
    vec3 p;
    if (u < 0.5) p = vec3(R * cos(a0), R * sin(a0), 0.0);
    else if (u < 1.5) p = vec3(R * cos(a1), R * sin(a1), 0.0);
    else {
      float Rm = R * cos(PI / N), h = Rm * (1.35 + 0.9 * D.y);
      float closed = acos(clamp(-Rm / h, -1.0, 1.0));
      float s = 0.5 - 0.5 * cos(T * (0.7 + 0.8 * E.x) + PH + layer * 1.3 + hf * 0.4);
      s = smoothstep(0.1, 0.9, s);
      s = mix(mix(s, 1.0, SHY), 0.0, CUR);
      float ph = mix(0.14 + 0.07 * sin(T * 5.0 + i) * CUR, closed, s);
      float am = 0.5 * (a0 + a1);
      p = vec3(cos(am), sin(am), 0.0) * (Rm + h * cos(ph)) + vec3(0.0, 0.0, (hf < 0.5 ? 1.0 : -1.0) * h * sin(ph));
    }
    gLight = layer < 0.5 ? 1.0 : 0.8; gWhite = layer < 0.5 ? 0.25 : 0.5;
    p.xy = rot(spin * (layer < 0.5 ? 1.0 : -1.4)) * p.xy;
    p.yz = rot(0.35 * sin(spin * 0.37)) * p.yz;
    return p;
  }`,
}

const ICO: [number, number, number][] = []
for (let i = 0; i < 12; i++) {
  const g = Math.floor(i / 4), s = i % 4, a = s % 2 < 0.5 ? -1 : 1, b = (s < 1.5 ? -1 : 1) * 1.618034
  ICO.push(g === 0 ? [0, a, b] : g === 1 ? [a, b, 0] : [b, 0, a])
}
const icoEdges: [number, number][] = []
for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) if (Math.abs(Math.hypot(ICO[a][0] - ICO[b][0], ICO[a][1] - ICO[b][1], ICO[a][2] - ICO[b][2]) - 2) < 0.01) icoEdges.push([a, b])
const octEdges: [number, number][] = []
for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) if (Math.floor(a / 2) !== Math.floor(b / 2)) octEdges.push([a, b])

const lattice: Design = {
  id: 'lattice', size: 1.1, pose: [0.3, 0.3, 0.9],
  build(t: BodyTemplate) {
    if (icoEdges.length !== 30) throw new Error('icosahedron edges ' + icoEdges.length)
    for (const [a, b] of icoEdges) t.seg(a + 16 * b, 0, 0, 1, 0, 1)
    for (const [a, b] of octEdges) t.seg(a + 16 * b, 0, 1, 1, 0, 0.9)
    for (let a = 0; a < 12; a++) { t.seg(a, 0, 2, 1, 0, 0.8); t.glow(a, 0, 3, 0.9) }
    t.glow(0, 0, 4, 2.2)
  },
  glsl: /* glsl */ `
  vec3 icoV(float i) {
    float g = floor(i / 4.0), s = mod(i, 4.0);
    float a = mod(s, 2.0) < 0.5 ? -1.0 : 1.0, b = (s < 1.5 ? -1.0 : 1.0) * 1.618034;
    vec3 p = g < 0.5 ? vec3(0.0, a, b) : g < 1.5 ? vec3(a, b, 0.0) : vec3(b, 0.0, a);
    return p / 1.902113;
  }
  vec3 octV(float i) { float ax = floor(i / 2.0); float s = mod(i, 2.0) < 0.5 ? -1.0 : 1.0; return ax < 0.5 ? vec3(s, 0.0, 0.0) : ax < 1.5 ? vec3(0.0, s, 0.0) : vec3(0.0, 0.0, s); }
  vec3 body(float part, float u, float v) {
    float A = mod(part, 16.0), B = floor(part / 16.0);
    float breath = 0.5 + 0.5 * sin(T * (0.8 + 0.6 * E.x) + PH);
    float R = 0.8 * (1.0 + 0.08 * breath) * mix(1.0, 0.68, SHY) * mix(1.0, 1.14, CUR);
    float sp = T * (0.25 + 0.4 * D.x) * mix(1.0, 2.6, SHY) * mix(1.0, 0.45, CUR) + PH;
    vec3 p;
    if (v < 0.5) { p = mix(icoV(A), icoV(B), u) * R; gLight = 0.6 + 0.5 * pow4(sin(T * 1.6 - (A + B) * 0.4)); }
    else if (v < 1.5) {
      p = mix(octV(A), octV(B), u) * R * (0.4 + 0.16 * E.y) * (1.0 + 0.5 * CUR);
      p.xz = rot(-sp * 2.2) * p.xz; p.xy = rot(sp * 1.3) * p.xy;
      gLight = 1.0 + 0.4 * CUR; gWhite = 0.55;
    } else if (v < 2.5) {
      float len = (0.25 + 0.6 * D.y) * (0.5 + 0.5 * sin(T * 1.5 + A * 0.9 + PH));
      len = mix(mix(len, 0.95, SHY), 0.06, CUR);
      if (D.z > 0.6 && mod(A, 2.0) > 0.5) len = 0.0;
      p = icoV(A) * R * (1.0 + u * len); gLight = len > 0.01 ? 1.0 - 0.75 * u : 0.0; gWidth = 1.0 - 0.6 * u;
    } else if (v < 3.5) { p = icoV(A) * R; gLight = 0.45 + 0.9 * pow4(sin(T * 2.0 - A * TAU / 12.0)); gWhite = 0.6; }
    else { gLight = 0.6 + 0.6 * breath + CUR; gWhite = 0.8; return vec3(0.0); }
    p.xz = rot(sp) * p.xz;
    p.yz = rot(sp * 0.61 + D.w * 3.0) * p.yz;
    return p;
  }`,
}

const gyre: Design = {
  id: 'gyre', size: 1.1, pose: [0.25, 0.2, 0.95],
  build(t: BodyTemplate) {
    for (let i = 0; i < 4; i++) {
      t.strand(i, 0, 1, 28, { w: 1.1 })
      if (i < 2) for (let j = 0; j < 16; j++) t.seg(10 + i, j / 16, 0, 0, 1, 0.6)
      t.glow(20 + i, 0, 0, 1.3)
    }
    t.glow(30, 0, 0, 2)
  },
  glsl: /* glsl */ `
  vec3 ringP(float i, float th, float rk) {
    float r = (0.95 - 0.22 * i) * rk;
    vec3 p = vec3(r * cos(th), r * sin(th), 0.0);
    float open = mix(1.0, 0.04, SHY), sp = mix(1.0, 1.9, CUR);
    for (int k = 3; k >= 0; k--) {
      float fk = float(k);
      if (fk <= i + 0.5) {
        float a = (T * (0.5 + 0.25 * fk + 0.4 * E.x) * sp * (mod(fk, 2.0) < 0.5 ? 1.0 : -1.0) + PH + fk * 1.3 + D.y * 6.0) * open;
        if (mod(fk, 2.0) < 0.5) p.yz = rot(a) * p.yz; else p.xz = rot(a) * p.xz;
      }
    }
    return p;
  }
  vec3 body(float part, float u, float v) {
    float K = 2.0 + pick(D.x, 3.0);
    if (part > 29.5) { gLight = 0.8 + CUR; gWhite = 0.8; return vec3(0.0); }
    float i = mod(part, 10.0);
    if (i > K - 0.5) { gLight = 0.0; return vec3(0.0); }
    float run = fract(T * (0.25 + 0.2 * E.y) * mix(1.0, 0.2, SHY) * mix(1.0, 2.0, CUR) * (1.0 + 0.3 * i) + i * 0.37 + PH);
    if (part < 9.5) { gLight = 0.3 + 1.4 * exp(-fract(run - u) * 7.0); return ringP(i, TAU * u, 1.0); }
    if (part < 19.5) {
      float n = 8.0 + 4.0 * pick(D.z, 3.0);
      float j = floor(u * 16.0 + 0.5);
      if (j > n - 0.5) { gLight = 0.0; return vec3(0.0); }
      gLight = 0.6;
      return ringP(i, TAU * j / n, 1.0 + 0.1 * v);
    }
    gLight = 1.2; gWhite = 0.7;
    return ringP(i, TAU * run, 1.0);
  }`,
}

const glider: Design = {
  id: 'glider', size: 1.8, pose: [0.62, 0.5, 0.55],
  build(t: BodyTemplate) {
    t.tri(P(0, 0), P(0, 2), P(0, 1), 1.4); t.tri(P(0, 0), P(0, 1), P(0, 3), 1.4); t.tri(P(0, 0), P(0, 1), P(0, 4), 1.4)
    t.tri(P(0, 2), P(0, 5), P(0, 7), 1.6); t.tri(P(0, 3), P(0, 6), P(0, 8), 1.6)
    for (let k = 0; k < 3; k++) t.strand(10 + k, 0, 1, 12)
    t.glow(20, 0, 0, 1.2)
  },
  glsl: /* glsl */ `
  vec3 gp(float c) {
    float span = 0.7 + 0.5 * D.x, sweep = -0.75 + 0.5 * D.y;
    float rate = 1.6 + 1.0 * E.x;
    float dih = 0.22 + 0.18 * sin(T * rate + PH);
    dih = mix(mix(dih, 1.3, SHY), 0.03 + 0.1 * sin(T * rate * 0.5 + PH), CUR);
    if (c < 0.5) return vec3(0.0, 0.0, 0.95);
    if (c < 1.5) return vec3(0.0, 0.0, -0.45);
    if (c < 4.5 && c > 3.5) return vec3(0.0, -0.2 - 0.15 * D.z, -0.3);
    float s = (c < 2.5 || (c > 4.5 && c < 5.5) || (c > 6.5 && c < 7.5)) ? -1.0 : 1.0;
    vec3 tip = vec3(s * span * cos(dih), span * sin(dih), sweep);
    if (c < 3.5) return tip;
    float wl = 0.3 * step(0.35, E.y) * (0.5 + E.y);
    if (c < 6.5) return tip + vec3(s * 0.06, wl, -0.22);
    return tip + vec3(0.0, 0.0, -0.3 * step(0.35, E.y));
  }
  vec3 body(float part, float u, float v) {
    if (part < 0.5) { gLight = 1.0; return gp(u); }
    if (part > 19.5) { gLight = 1.0 + 0.6 * CUR * sin(T * 4.0); gWhite = 0.7; return gp(0.0); }
    float k = part - 10.0;
    float n = 1.0 + pick(E.z, 3.0);
    if (k > n - 0.5) { gLight = 0.0; return vec3(0.0); }
    vec3 a = gp(k < 0.5 ? 1.0 : k < 1.5 ? 2.0 : 3.0);
    float L = (1.3 + 1.6 * D.w) * mix(1.0, 1.3, SHY);
    float wv = mix(1.0, 0.2, SHY);
    gLight = 1.0 - 0.85 * u; gWidth = 1.0 - 0.5 * u;
    return a + vec3(0.12 * wv * u * sin(u * 7.0 - T * 4.0 + k * 2.0), 0.1 * wv * u * sin(u * 5.0 - T * 3.3 + k), -u * L);
  }`,
}

const TESSEL: { c: [number, number]; v: [number, number][] }[] = []
{
  const h = Math.sqrt(3) / 2
  const pt = (i: number, j: number): [number, number] => [i + j / 2, j * h]
  for (let j = -4; j < 4; j++) for (let i = -6; i < 6; i++) {
    for (const up of [true, false]) {
      const v = up ? [pt(i, j), pt(i + 1, j), pt(i, j + 1)] : [pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)]
      const c: [number, number] = [(v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][1] + v[1][1] + v[2][1]) / 3]
      if (Math.hypot(c[0], c[1]) < 2.55) TESSEL.push({ c, v })
    }
  }
}

const tessel: Design = {
  id: 'tessel', size: 1.3, pose: [0.35, 0.25, 0.9],
  build(t: BodyTemplate) {
    for (const tile of TESSEL) {
      const part = Math.round(tile.c[0] * 6) + 32 + 128 * (Math.round((tile.c[1] * 6) / Math.sqrt(3)) + 32)
      t.tri(P(part, tile.v[0][0], tile.v[0][1]), P(part, tile.v[1][0], tile.v[1][1]), P(part, tile.v[2][0], tile.v[2][1]), 1.8)
    }
  },
  glsl: /* glsl */ `
  vec3 body(float part, float u, float v) {
    float qx = mod(part, 128.0) - 32.0, qy = floor(part / 128.0) - 32.0;
    vec2 c = vec2(qx / 6.0, qy * 0.288675);
    float dist = length(c);
    float hsh = fract(abs(qx) * 0.61803398875 + qy * 0.7548776662 + floor(dist * 1.3) * 0.5698402910 + D.x);
    if (dist > 0.7 && hsh < 0.22 + 0.25 * D.y + 0.12 * (dist - 1.0)) { gLight = 0.0; return vec3(0.0); }
    vec2 p = c + (vec2(u, v) - c) * (0.86 - 0.22 * E.x);
    float mode = D.z;
    float phase = mode < 0.33 ? dist * 1.6 : mode < 0.66 ? c.x * 1.3 + c.y * 0.4 : dist * 1.0 + (dist > 1e-4 ? atan(c.y, c.x) : 0.0);
    float w = T * (1.3 + 1.2 * E.y) * mix(1.0, 1.7, CUR) + PH;
    float lift = max(sin(w - phase), 0.0); lift *= lift;
    lift = mix(mix(lift, 0.0, SHY), 0.5 + 0.5 * lift, CUR);
    float ang = lift * 1.3;
    vec2 rad = dist > 1e-3 ? c / dist : vec2(1.0, 0.0);
    vec2 hp = c - rad * 0.22;
    vec2 rel = p - hp;
    float along = dot(rel, rad);
    vec2 perp = rel - rad * along;
    gLight = 0.4 + 1.0 * lift + 0.3 * hsh; gWhite = 0.1 + 0.5 * lift;
    return vec3(hp + perp + rad * along * cos(ang), along * sin(ang) + 0.02) * 0.4;
  }`,
}

// ---------------------------------------------------------------- mathematical

const knot: Design = {
  id: 'knot', size: 1.2, pose: [0.2, 0.3, 0.93],
  build(t: BodyTemplate) { t.strand(0, 0, 1, KNOT_SEGS, { w: 1.2 }); t.strand(1, 0, 1, KNOT_SEGS, { w: 0.7 }); for (let m = 0; m < 3; m++) t.glow(10 + m, 0, 0, 1.3) },
  glsl: /* glsl */ `
  vec3 knotP(float s, float off) {
    float sel = pick(D.x, 8.0);
    vec2 pq = sel < 0.5 ? vec2(2.0, 3.0) : sel < 1.5 ? vec2(3.0, 2.0) : sel < 2.5 ? vec2(2.0, 5.0) : sel < 3.5 ? vec2(3.0, 4.0) : sel < 4.5 ? vec2(5.0, 2.0) : sel < 5.5 ? vec2(3.0, 5.0) : sel < 6.5 ? vec2(4.0, 3.0) : vec2(2.0, 7.0);
    float th = TAU * s;
    float breathe = 0.5 + 0.5 * sin(T * 0.7 + PH);
    float r2 = (0.2 + 0.2 * D.y) * (0.85 + 0.3 * breathe) * mix(1.0, 0.12, SHY) * mix(1.0, 1.35, CUR);
    float a = pq.x * th, b = pq.y * th + T * 0.35 * (1.0 + CUR) + off;
    float rr = 0.62 + r2 * cos(b);
    vec3 p = vec3(rr * cos(a), rr * sin(a), r2 * sin(b) * (0.7 + 0.6 * D.z));
    p.xy = rot(T * 0.2 + PH) * p.xy;
    p.yz = rot(0.5 * sin(T * 0.23 + PH)) * p.yz;
    return p;
  }
  float runLight(float s) {
    float n = 1.0 + pick(D.w, 3.0), l = 0.0;
    for (int m = 0; m < 3; m++) { float fm = float(m); if (fm < n) l += exp(-fract(T * (0.12 + 0.1 * E.y) * mix(1.0, 0.3, SHY) * mix(1.0, 2.0, CUR) + fm / n + PH - s) * 9.0); }
    return l;
  }
  vec3 body(float part, float u, float v) {
    if (part < 0.5) { gLight = 0.3 + 1.5 * runLight(u); return knotP(u, 0.0); }
    if (part < 1.5) { if (E.x < 0.45) { gLight = 0.0; return vec3(0.0); } gLight = 0.3 + 0.5 * runLight(u); return knotP(u, 0.55); }
    float m = part - 10.0, n = 1.0 + pick(D.w, 3.0);
    if (m > n - 0.5) { gLight = 0.0; return vec3(0.0); }
    gLight = 1.2; gWhite = 0.8;
    return knotP(fract(T * (0.12 + 0.1 * E.y) * mix(1.0, 0.3, SHY) * mix(1.0, 2.0, CUR) + m / n + PH), 0.0);
  }`,
}

const fern: Design = {
  id: 'fern', size: 1.3, pose: [0.25, 0.95, 0.2],
  build(t: BodyTemplate) {
    for (let l = 0; l < 5; l++) for (let j = 0; j < 2 ** l; j++) {
      t.seg(j, 0, l, 1, 0, 1.3 - 0.18 * l)
      if (l >= 3) t.glow(j, 1, l, 0.8)
    }
  },
  glsl: /* glsl */ `
  vec3 body(float part, float u, float l) {
    float j = part;
    float deep = 3.0 + step(0.35, D.w);
    if (l > deep + 0.5) { gLight = 0.0; return vec3(0.0); }
    float spread = (0.35 + 0.45 * D.x) * mix(1.0, 0.22, SHY) * mix(1.0, 1.25, CUR);
    float ratio = 0.66 + 0.14 * D.y;
    float twist = D.z < 0.33 ? 0.0 : D.z < 0.66 ? 1.5708 : 2.39996;
    float curl = (E.x - 0.5) * 0.5 + SHY * 0.85;
    float sway = 0.1 * sin(T * 1.1 + PH);
    vec3 p = vec3(0.0, 0.0, -0.85), d = vec3(0.0, 0.0, 1.0), b = vec3(0.0, 1.0, 0.0), start = p;
    float len = 0.6 * mix(1.0, 0.7, SHY);
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      if (fi > l + 0.5) break;
      if (fi > 0.5) {
        float bit = mod(floor(j / exp2(l - fi)), 2.0);
        float a = (bit * 2.0 - 1.0) * spread + curl + sway * fi + 0.08 * sin(T * 1.7 + fi * 1.3 + j);
        d = d * cos(a) + cross(b, d) * sin(a);
        b = b * cos(twist) + cross(d, b) * sin(twist);
        len *= ratio;
      }
      start = p; p += d * len;
    }
    bool tip = aP.w > 1.5;
    if (tip) {
      if (abs(l - deep) > 0.5) { gLight = 0.0; return vec3(0.0); }
      gLight = 0.5 + 0.7 * pow4(sin(T * 1.4 + j * 0.9 + PH)) + CUR; gWhite = 0.6;
      return p;
    }
    gLight = 0.55 + 0.12 * l + 0.6 * pow4(sin(T * 1.4 - l * 0.9 + PH));
    return mix(start, p, u);
  }`,
}

// ---------------------------------------------------------------- legend, landfall

const seraph: Design = {
  id: 'seraph', size: 3, pose: [0.35, 0.15, 0.92],
  build(t: BodyTemplate) {
    for (let w = 0; w < 6; w++) {
      t.tri(P(w, 0.03, 0), P(w, 0.45, 1), P(w, 1, 0), 1.3); t.tri(P(w, 0.03, 0), P(w, 1, 0), P(w, 0.4, -1), 1.3)
      for (const k of [-0.5, 0, 0.5]) t.strand(w, 0.05, 0.97, 4, { v: 10 + k, w: 0.6 })
    }
    t.strand(10, 0, 1, 28); t.strand(11, 0, 1, 20, { w: 0.7 })
    for (let j = 0; j < 12; j++) t.seg(12, j / 12, 0, 0, 1, 0.6)
    for (let k = 0; k < 4; k++) t.strand(20 + k, 0, 1, 14)
    t.glow(30, 0, 0, 3); t.glow(31, 0, 0, 1.2)
  },
  glsl: /* glsl */ `
  vec3 blade(float w, float u, float v) {
    float pr = floor(w / 2.0), side = mod(w, 2.0) < 0.5 ? -1.0 : 1.0;
    float L = (pr < 0.5 ? 1.5 : pr < 1.5 ? 1.9 : 1.3) * (0.85 + 0.3 * D.x) * mix(1.0, 1.1, CUR);
    float e0 = (pr < 0.5 ? 0.95 : pr < 1.5 ? 0.05 : -0.85) * mix(1.0, 1.15, CUR);
    float beat = (0.35 + 0.15 * E.x) * mix(1.0, 0.4, CUR) * sin(T * (1.1 + 0.6 * E.y) + PH - pr * 1.0 - u * 0.8);
    float e = e0 + beat;
    float chord = (0.16 + 0.1 * D.y) * sin(PI * pow(clamp(u, 1e-4, 1.0), 0.7));
    float sweep = 0.3 + 0.5 * D.z + pr * 0.15;
    float x = L * u * mix(1.0, 0.22, SHY);
    return vec3(side * x * cos(e), x * sin(e) * mix(1.0, 0.5, SHY), v * chord - sweep * u * u + SHY * L * u * 0.75);
  }
  vec3 body(float part, float u, float v) {
    if (part < 5.5) {
      if (v > 5.0) { gLight = 0.7 - 0.3 * u; return blade(part, u, (v - 10.0) * 1.5 * (1.0 - u)); }
      gLight = 1.0; return blade(part, u, v);
    }
    if (part < 12.5) {
      float inner = part > 10.5 && part < 11.5 ? 1.0 : 0.0;
      float r = mix(0.5, 0.3, inner) * (1.0 + 0.3 * CUR - 0.3 * SHY);
      float th = TAU * u + T * mix(0.3, -0.7, inner) + PH;
      if (part > 11.5) { r *= 1.0 + 0.16 * v; gLight = 0.7; } else gLight = 0.7 + 0.6 * pow4(sin(th * 3.0 + T * 2.0));
      vec3 p = vec3(r * cos(th), r * sin(th), 0.0);
      if (inner > 0.5) p.yz = rot(0.9 + 0.3 * sin(T * 0.6)) * p.yz;
      return p + vec3(0.0, 0.0, 0.1);
    }
    if (part < 29.5) {
      float k = part - 20.0;
      float L = 3.0 + 2.0 * D.w;
      float a = k * 1.5708 + 0.785;
      gLight = 1.0 - 0.9 * u; gWidth = 1.0 - 0.6 * u;
      return vec3(cos(a) * (0.12 + 0.25 * u) + 0.2 * u * sin(u * 6.0 - T * 2.4 + k * 1.9), sin(a) * (0.12 + 0.25 * u) + 0.2 * u * sin(u * 5.0 - T * 2.0 + k), -0.2 - u * L);
    }
    if (part < 30.5) { gLight = 1.1 + 0.4 * sin(T * 1.7 + PH) + CUR; gWhite = 0.85; return vec3(0.0, 0.0, 0.1); }
    // On the outer glow's own point (the lab had it 0.04 ahead): up close the two read as one core, never a pair of eyes.
    gLight = 1.0; gWhite = 1.0; return vec3(0.0, 0.0, 0.1);
  }`,
}

const corona: Design = {
  id: 'corona', size: 1.6, pose: [0.25, 0.5, 0.83],
  // The burst at a new block: seconds since one came.
  extra: (s) => s.sinceBlockS,
  build(t: BodyTemplate) {
    for (let k = 0; k < 34; k++) { t.tri(P(k, 0), P(k, 1), P(k, 2), 2); t.tri(P(k, 0), P(k, 3), P(k, 4), 2); t.seg(k, 0, 1, 1, 0, 0.8) }
    t.strand(100, 0, 1, 40, { w: 0.9 }); t.glow(101, 0, 0, 2.4)
  },
  glsl: /* glsl */ `
  vec3 body(float part, float u, float v) {
    float xs = max(X, 0.0);
    float b = exp(-xs * 2.2) * (1.0 - exp(-xs * 30.0));
    if (part > 100.5) { gLight = 0.9 + 1.5 * b; gWhite = 0.6; return vec3(0.0); }
    if (part > 99.5) { float r = 0.15 + 2.2 * (1.0 - exp(-xs * 0.9)); gLight = 1.6 * exp(-xs * 1.6); float th = TAU * u; return vec3(r * cos(th), r * sin(th), 0.0); }
    float k = part;
    float n = 13.0 + pick(D.x, 4.0) * 7.0;
    if (k > n - 0.5) { gLight = 0.0; return vec3(0.0); }
    float rings = 1.0 + pick(D.y, 3.0);
    float ri = mod(k, rings), idx = floor(k / rings), per = ceil(n / rings);
    float dirn = mod(ri, 2.0) < 0.5 ? 1.0 : -1.0;
    float speed = (0.9 + 0.6 * E.x) * mix(1.0, 1.8, SHY) * mix(1.0, 0.5, CUR);
    float R = (0.7 + 0.14 * ri) * mix(1.0, 0.55, SHY) * mix(1.0, 1.25, CUR) * (1.0 + 1.3 * b);
    float th = TAU * (idx / per) + (T * speed + PH) * dirn + ri * 0.5;
    vec3 rad = vec3(cos(th), sin(th), 0.0), tang = vec3(-sin(th), cos(th), 0.0) * dirn;
    vec3 fw = normalize(mix(tang, rad, clamp(b * 3.0, 0.0, 1.0)));
    vec3 side = cross(fw, vec3(0.0, 0.0, 1.0));
    vec3 c = rad * R + vec3(0.0, 0.0, 0.1 * sin(th * 3.0 + T + k));
    float len = 0.2 + 0.1 * E.y;
    vec3 lp;
    gLight = 1.0 + 1.0 * b; gWhite = 0.2 + 0.5 * clamp(b * 2.0, 0.0, 1.0);
    if (v < 0.5) lp = u < 0.5 ? fw * len : u < 1.5 ? -fw * len * 0.7 + side * len * 0.2 : u < 2.5 ? -fw * len * 0.7 - side * len * 0.2 : u < 3.5 ? -fw * len * 0.6 + vec3(0.0, 0.0, len * 0.4) : -fw * len * 0.6;
    else { lp = -fw * (len * 0.6 + u * (0.3 + 0.9 * b)); gLight *= (1.0 - u) * 0.7; }
    vec3 p = c + lp;
    float inc = (ri * 1.05 + D.z) * mix(1.0, 0.12, CUR);
    p.yz = rot(inc) * p.yz;
    p.xy = rot(ri * 2.1) * p.xy;
    return p;
  }`,
}

// ---------------------------------------------------------------- pixel: orderly grids of lights

const grid: Design = {
  id: 'grid', size: 1, pose: [0.6, 0.1, 0.6],
  extra: (s) => lampRung(s.dna[25]),
  build(t: BodyTemplate) { for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) t.glow(c + 16 * r, 0, 0, 1) },
  glsl: /* glsl */ `
  // Whether a lamp is lit in frame f: the CPU worked it out from the genome (lampFrames.ts), exactly, into this
  // instance's eight rows of uGrid.
  float litAt(float col, float row, float f) {
    return texelFetch(uGrid, ivec2(int(col + ${LAMP_W}.0 * row + 0.5), gl_InstanceID * ${LAMP_FRAMES} + int(f + 0.5)), 0).r;
  }
  vec3 body(float part, float u, float v) {
    gMode = 1.0;
    float col = mod(part, 16.0), row = floor(part / 16.0);
    float R = X;
    float n = R < 1.5 ? 5.0 : R < 2.5 ? 7.0 : 9.0;
    float rows = R < 0.5 ? 5.0 : R < 2.5 ? 7.0 : 9.0;
    if (col > n - 0.5 || row > rows - 0.5) { gLight = 0.0; return vec3(0.0); }
    float cx = col - (n - 1.0) * 0.5, cy = row - (rows - 1.0) * 0.5;
    float dist = length(vec2(cx, cy)) / (n * 0.5);
    float frames = R < 0.5 ? 2.0 : R < 1.5 ? 3.0 : R < 2.5 ? 5.0 : 8.0;
    float interval = (R < 0.5 ? 2.2 : R < 1.5 ? 1.1 : R < 2.5 ? 0.45 : 0.16) * (0.8 + 0.4 * E.x) * mix(1.0, 2.5, SHY) * mix(1.0, 0.6, CUR);
    float fade = R < 0.5 ? 0.1 : R < 1.5 ? 0.3 : R < 2.5 ? 0.6 : 1.0;
    float g = T / interval + PH;
    float f0 = mod(floor(g), frames), f1 = mod(f0 + 1.0, frames);
    float m = smoothstep(1.0 - fade, 1.0, fract(g));
    float on = mix(litAt(col, row, f0), litAt(col, row, f1), m);
    // The rarer, the more its lights swell and ebb between frames.
    float flux = R < 1.5 ? 1.0 : 0.72 + 0.28 * sin(T * (R < 2.5 ? 2.0 : 3.2) - dist * (R < 2.5 ? 2.5 : 5.0) + PH);
    float s = (1.9 / n) * mix(1.0, 0.72, SHY) * mix(1.0, 1.12, CUR);
    gLight = on * flux * (R > 2.5 ? 1.25 : 1.0) + 0.07 * CUR;
    gWhite = 0.3 + 0.3 * on * (R > 2.5 ? 1.0 : 0.3);
    gWidth = (n < 5.5 ? 1.25 : n < 7.5 ? 1.0 : 0.85) * mix(1.0, 0.6, SHY);
    if (gLight < 0.012) gLight = 0.0;
    return vec3(cx * s, cy * s, 0.0);
  }`,
}

const life: Design = {
  id: 'life', size: 1.4, pose: [0.85, 0.0, 0.5],
  extra: (s) => lifeShip(s.dna[26]),
  build(t: BodyTemplate) { for (let y = 0; y < LIFE_H; y++) for (let x = 0; x < LIFE_W; x++) t.glow(x + 16 * y, 0, 0, 1) },
  glsl: /* glsl */ `
  float lifeAt(float pat, float ph, float cx, float cy) {
    if (cx < -0.5 || cx > 11.5 || cy < -0.5 || cy > 6.5) return 0.0;
    return texelFetch(uLife, ivec2(int(cx + ${LIFE_W}.0 * ph + 0.5), int(cy + ${LIFE_H}.0 * pat + 0.5)), 0).r;
  }
  vec3 body(float part, float u, float v) {
    gMode = 2.0;
    float cx = mod(part, 16.0), cy = floor(part / 16.0);
    float pat = X;
    vec2 sh = pat > 2.5 ? vec2(1.0, 1.0) : vec2(2.0, 0.0);
    float rate = (3.0 + 3.0 * E.x) * mix(1.0, 2.0, SHY) * mix(1.0, 0.35, CUR);
    float g = T * rate + PH * 4.0;
    float gen = floor(g), fr = fract(g);
    float ph = mod(gen, 4.0);
    // What this light was a generation ago: at the turn of a lap the ship has moved on by its shift, and so has the window.
    float on = lifeAt(pat, ph, cx, cy);
    float was = ph < 0.5 ? lifeAt(pat, 3.0, cx + sh.x, cy + sh.y) : lifeAt(pat, ph - 1.0, cx, cy);
    float fade = mix(0.4, 0.9, CUR);
    float m = smoothstep(0.0, fade, fr);
    float l = mix(was, on, m);
    float born = on * (1.0 - was) * (1.0 - fr);
    float s = 0.27;
    gLight = l * 1.1 + born * 0.9 + 0.05 * CUR; gWhite = 0.25 + 0.6 * born;
    gWidth = mix(1.0, 0.6, SHY) * 1.15;
    // It walks in whole cells: the lap's shift, over four laps, then back (the sprite itself runs its route).
    float lap = mod(floor(gen / 4.0), 4.0) - 1.5;
    vec3 p = vec3((cy - 3.0 + sh.y * lap) * s, 0.0, (cx - 5.5 + sh.x * lap) * s);
    if (gLight < 0.012) gLight = 0.0;
    return p;
  }`,
}

/**
 * Every design, by id, each its own line. Ids are the lab's: glider is the Dart, fern the Branch, grid the Lamp grid,
 * life the Lifeship.
 */
export const BODY_DESIGNS: Readonly<Record<string, BodyDesign>> = {
  jelly,
  moth,
  school,
  eel,
  ray,
  crane,
  seraph,
  corona,
  fold,
  lattice,
  gyre,
  glider,
  tessel,
  knot,
  fern,
  grid,
  life,
}

const templates = new Map<string, BodyTemplate>()
/** A design's template, built once. */
export function bodyTemplate(d: BodyDesign): BodyTemplate {
  let t = templates.get(d.id)
  if (!t) { t = new BodyTemplate(); d.build(t); templates.set(d.id, t) }
  return t
}
