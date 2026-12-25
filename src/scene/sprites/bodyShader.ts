/**
 * bodyShader.ts - the one shader every designed sprite body shares (ideation/sprite-designs, DESIGNS.md "How a body
 * is made"): lines, facets and glows in one instanced mesh per kind (bodyMeshes.ts).
 *
 * A body is a fixed template (BodyTemplate: what one instance is drawn with) and one GLSL function a design adds,
 * `vec3 body(float part, float u, float v)`, which places a template vertex in the sprite's own frame (x right, y up,
 * z ahead; a body is about 1 across) from its genome, the time and its mood. So everything that moves is in the vertex
 * shader, from one time uniform, and the CPU writes 25 floats a sprite a frame.
 *
 * Look only (DECK-0011 §6): it reads the genome's look bytes D[20..23] and D[25..29], which nothing places a sprite by.
 * Nothing in it can be not-a-number: every length is floored before a divide, no power has a base under nothing, no
 * arc-tangent is taken at the origin, and the light written is clamped to 0..64 (a NaN pixel spread by the bloom is a
 * black square on a phone, reference_black_squares_nan_shader). Only a body's bright core takes the bloom, a 0.22
 * share through the game's own mark (hudGlow.ts bloomPart, an alpha from -3 to -2), the least alpha
 * winning, so a body's own crossing parts never add to it; the rest leaves the alpha behind it as it was. In a frame that cannot hold that mark (an 8-bit one) the alpha is left as it was (BODY_NO_MARK).
 *
 * Ported from the design lab (lab/src/common.ts) with: a show uniform (uOn: the main view only, never a portal's),
 * the Lamp grid's frames read from a texture the CPU fills (lampFrames.ts) instead of a hash in floating point, which
 * two GPUs need not agree on, and the Lifeship's generations from one the CPU ran (lifeShips.ts).
 */

/**
 * The bloom shares: a core's, and the alpha everything else writes under the least-alpha blend: far above any the
 * frame holds (and well inside a half float), so it leaves the mark of whatever is behind it as it was; over empty
 * space that is nothing, blind to the bloom.
 */
export const BODY_BLOOM_SHARE = 0.22
export const BODY_BLIND = 10000

export const BODY_VERT_HEAD = /* glsl */ `
#define PI 3.14159265
#define TAU 6.2831853
attribute vec4 aP;     // part, u, v, kind (0 line, 1 facet, 2 glow)
attribute vec4 aQ;     // line: side, du, dv, width | facet: barycentric, fill | glow: corner xy, -, size
attribute vec3 iPos;
attribute vec4 iFwd;   // heading, bank
attribute vec4 iCol;   // linear colour, light
attribute vec4 iDna;   // genome bytes 20 to 23, 0 to 1
attribute vec4 iDna2;  // genome bytes 25 to 28
attribute vec4 iState; // phase, mood (-1 shy, 1 curious), body radius, one number of the kind's own
uniform float uTime;
uniform float uOn;
uniform vec2 uRes;       // drawing buffer, px
uniform float uPx;       // px a world unit covers at depth 1
uniform float uMinPx;    // a line's least half width
uniform vec2 uFog;
uniform vec3 uCamR;
uniform vec3 uCamU;
uniform vec3 uCamPos;
uniform sampler2D uLife;
uniform sampler2D uGrid;
varying vec4 vE;
varying vec3 vCol;
varying float vKind;
varying float vWhite;
varying vec3 vView;

float T, PH, MOOD, SHY, CUR, X;
vec4 D, E;
float gLight, gWhite, gWidth, gMode;

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec3 sn(vec3 v) { return v / max(length(v), 1e-6); }
float pick(float x, float n) { return floor(clamp(x, 0.0, 0.9999) * n); }
float bitOf(float byte01, float k) { float b = floor(byte01 * 255.0 + 0.5); return mod(floor(b / exp2(k)), 2.0); }
float pow4(float x) { x = max(x, 0.0); x *= x; return x * x; }
`

export const BODY_VERT_MAIN = /* glsl */ `
vec3 place(vec3 lp, float scale) {
  vec3 f = sn(iFwd.xyz);
  if (gMode > 1.5) {
    // Flat toward the eye, turning only about its heading: x across, z ahead.
    vec3 toCam = sn(uCamPos - iPos);
    vec3 r = cross(f, toCam);
    r = length(r) < 1e-3 ? uCamR : normalize(r);
    vec3 n = cross(r, f);
    return iPos + (r * lp.x + n * lp.y + f * lp.z) * scale;
  }
  if (gMode > 0.5) return iPos + (uCamR * lp.x + uCamU * lp.y) * scale;
  vec3 r = cross(vec3(0.0, 1.0, 0.0), f);
  r = length(r) < 1e-3 ? vec3(1.0, 0.0, 0.0) : normalize(r);
  vec3 up = cross(f, r);
  float cb = cos(iFwd.w), sb = sin(iFwd.w);
  vec3 r2 = r * cb + up * sb;
  vec3 u2 = up * cb - r * sb;
  return iPos + (r2 * lp.x + u2 * lp.y + f * lp.z) * scale;
}

void main() {
  D = iDna; E = iDna2; PH = iState.x; MOOD = clamp(iState.y, -1.0, 1.0); X = iState.w;
  float scale = iState.z;
  T = uTime; SHY = max(-MOOD, 0.0); CUR = max(MOOD, 0.0);
  float kind = aP.w;
  gLight = 1.0; gWhite = 0.12; gWidth = 1.0; gMode = 0.0;
  vec3 lp = body(aP.x, aP.y, aP.z);
  float light = gLight, white = gWhite, width = gWidth;
  vec3 wp = place(lp, scale);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vec4 clip = projectionMatrix * mv;
  float depth = max(-mv.z, 0.05);
  vE = aQ;
  if (kind < 0.5) {
    vec3 lq = body(aP.x, aP.y + aQ.y, aP.z + aQ.z);
    vec4 c2 = projectionMatrix * viewMatrix * vec4(place(lq, scale), 1.0);
    vec2 a = clip.xy / max(clip.w, 1e-4), b = c2.xy / max(c2.w, 1e-4);
    vec2 d = (b - a) * uRes;
    float len = length(d);
    d = len > 1e-4 ? d / len : vec2(1.0, 0.0);
    if (aQ.y + aQ.z < 0.0) d = -d;
    // A line seen end on has no direction on the screen: it goes out before its quad can fan round a point.
    float flat3 = length(lq - lp) * scale * uPx / depth;
    light *= smoothstep(0.16, 0.6, len / max(flat3, 1e-4));
    float px = 0.022 * width * aQ.w * scale * uPx / depth;
    float h = clamp(px, uMinPx, uMinPx * 6.0);
    light *= clamp(sqrt(max(px, 0.0) / max(uMinPx, 1e-4)), 0.45, 1.0);
    float halfW = light > 0.0 ? h * 3.0 : 0.0;
    clip.xy += vec2(-d.y, d.x) * aQ.x * halfW / max(uRes, vec2(1.0)) * 2.0 * clip.w;
    vE = vec4(aQ.x, 0.0, 0.0, 0.0);
  } else if (kind > 1.5) {
    float r = 0.11 * aQ.w * width * scale;
    float px = r * uPx / depth;
    float grow = max(1.0, uMinPx * 2.5 / max(px, 1e-4));
    light /= sqrt(grow);
    if (light <= 0.0) r = 0.0;
    mv.xy += aQ.xy * r * grow;
    clip = projectionMatrix * mv;
    // The glow's radius on the screen, device pixels: the fragment keeps its hot point small however near it is.
    vE.z = px * grow;
  }
  light *= 1.0 - 0.45 * SHY + 0.35 * CUR;
  light *= 1.0 - smoothstep(uFog.x, uFog.y, length(mv.xyz));
  light *= smoothstep(0.06, 0.3, depth);
  light *= uOn;
  vCol = iCol.rgb * iCol.a * max(light, 0.0);
  vWhite = clamp(white, 0.0, 1.0);
  vKind = kind;
  vView = mv.xyz;
  // Out of sight entirely when it has no light: nothing for the rasteriser to fill.
  if (!(iCol.a * uOn > 0.0)) clip = vec4(2.0, 2.0, 2.0, 1.0);
  gl_Position = clip;
}
`

/** The alpha a body's under-pass raises the frame's to in a float frame: above nothing (no shard face's tag), under the bloom's 0.0005 (nebulaDraw BLOOM_BLIND_ALPHA). */
export const BODY_UNDER_ALPHA = 0.0002

/** A glow's hot point never wider than this many least line widths (uMinPx, 0.62 CSS px each: about 5.6 CSS px). */
export const HOT_PX = 9
/** Past this many least line widths of radius (about 62 CSS px) a glow's halo thins as it spreads. */
export const HALO_PX = 100

export const BODY_FRAG = /* glsl */ `
#if defined(BODY_UNDER) && defined(BODY_NO_MARK)
uniform vec3 uFloor;
uniform vec3 uFloorEdge;
uniform vec2 uRes;
vec3 toSrgb(vec3 v) { return mix(v * 12.92, 1.055 * pow(max(v, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }
vec3 toLinear(vec3 v) { return mix(v / 12.92, pow((max(v, vec3(0.0)) + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }
#endif
uniform float uMinPx;
varying vec4 vE;
varying vec3 vCol;
varying float vKind;
varying float vWhite;
varying vec3 vView;
void main() {
  float i = 0.0;
  float lift = vWhite;
  if (vKind < 0.5) {
    float a = abs(vE.x) * 3.0;
    i = exp(-a * a * 1.7) + 0.1 * exp(-a * 1.6) * max(0.0, 1.0 - abs(vE.x));
  } else if (vKind < 1.5) {
    vec3 fw = fwidth(vE.xyz);
    vec3 dd = vE.xyz / max(fw, vec3(1e-5));
    float d = min(dd.x, min(dd.y, dd.z));
    float edge = exp(-d * d * 0.55);
    vec3 nx = cross(dFdx(vView), dFdy(vView));
    float nl = length(nx);
    float facing = nl > 1e-12 ? abs(nx.z) / nl : 1.0;
    float glint = facing * facing * facing;
    i = vE.w * (0.035 + 0.16 * glint) + edge * (0.75 + 0.35 * glint);
    lift = mix(lift * 0.4, lift, edge);
  } else {
    float r = length(vE.xy);
    // A glow is a hot point in a soft halo, as the lab drew it at the size a body is mostly seen. Very near (a legend
    // filling the screen) the hot point keeps to a few pixels (HOT_PX) instead of growing into a flat white plate, and
    // the halo past HALO_PX thins as it spreads, so it falls off to the edge instead of clipping white.
    float R = max(vE.z, 1.0);
    float hot = max(22.0, (R * R) / max(${HOT_PX.toFixed(1)} * uMinPx * ${HOT_PX.toFixed(1)} * uMinPx, 1e-4));
    float halo = min(1.0, sqrt(${HALO_PX.toFixed(1)} * uMinPx / R));
    i = exp(-r * r * hot) * 1.6 + exp(-r * 4.2) * 0.55 * max(0.0, 1.0 - r) * halo;
    lift = mix(lift, 1.0, exp(-r * r * hot * ${(40 / 22).toFixed(4)}) * 0.6);
  }
  float top = max(vCol.r, max(vCol.g, vCol.b));
  vec3 lit = mix(vCol, vec3(top), lift) * i;
  // Light is never under nothing and never without limit, whatever a driver makes of the sums above.
  lit = clamp(lit, vec3(0.0), vec3(64.0));
  float m = max(lit.r, max(lit.g, lit.b));
  // A max of a channel that is not a number may hand back the other; the sum of all three never passes this.
  if (!(m > 0.0004) || !(lit.r + lit.g + lit.b < 200.0)) discard;
#if defined(BODY_UNDER) && defined(BODY_NO_MARK)
  // Under the body in an 8-bit frame: the page's own colour (the lights' SPRITE_FLOOR), laid by the larger of the two.
  vec2 mid = uRes * 0.5;
  float f = clamp(length(gl_FragCoord.xy - mid) / max(length(mid), 1.0), 0.0, 1.0);
  gl_FragColor = vec4(toLinear(mix(toSrgb(uFloor), toSrgb(uFloorEdge), f)), 0.0);
#elif defined(BODY_UNDER)
  // Under the body in a float frame: the alpha raised to the bloom-blind mark, never lowered (its colour is untouched).
  gl_FragColor = vec4(0.0, 0.0, 0.0, ${BODY_UNDER_ALPHA});
#elif defined(BODY_NO_MARK)
  gl_FragColor = vec4(lit, 0.0);
#else
  // A core takes a share of the game's bloom (hudGlow.ts bloomPart: an alpha from -3 to -2); the rest leaves the alpha behind it.
  gl_FragColor = vec4(lit, m > 0.5 ? -2.0 - ${BODY_BLOOM_SHARE} * smoothstep(0.5, 1.0, m) : ${BODY_BLIND.toFixed(1)});
#endif
}
`

/** A kind's template: the vertices one instance is drawn with. Built once a kind, in JS. */
export class BodyTemplate {
  P: number[] = []
  Q: number[] = []
  idx: number[] = []
  n = 0
  lines = 0
  facets = 0
  glows = 0
  private v(part: number, u: number, v: number, kind: number, q: [number, number, number, number]): number {
    this.P.push(part, u, v, kind); this.Q.push(...q); return this.n++
  }
  /** A strand of joined segments along u (or along v with `along: 'v'`). */
  strand(part: number, from: number, to: number, segs: number, o: { v?: number; w?: number; along?: 'u' | 'v'; u?: number } = {}): void {
    const d = (to - from) / segs, alongV = o.along === 'v'
    let pa = -1, pb = -1
    for (let i = 0; i <= segs; i++) {
      const t = from + d * i, dd = i === segs ? -d : d
      const u = alongV ? o.u ?? 0 : t, v = alongV ? t : o.v ?? 0
      const a = this.v(part, u, v, 0, [-1, alongV ? 0 : dd, alongV ? dd : 0, o.w ?? 1])
      const b = this.v(part, u, v, 0, [1, alongV ? 0 : dd, alongV ? dd : 0, o.w ?? 1])
      if (i > 0) this.idx.push(pa, pb, a, pb, b, a)
      pa = a; pb = b
    }
    this.lines += segs
  }
  /** One segment from (u, v) to (u + du, v + dv). */
  seg(part: number, u: number, v: number, du: number, dv: number, w = 1): void {
    const a = this.v(part, u, v, 0, [-1, du, dv, w]), b = this.v(part, u, v, 0, [1, du, dv, w])
    const c = this.v(part, u + du, v + dv, 0, [-1, -du, -dv, w]), e = this.v(part, u + du, v + dv, 0, [1, -du, -dv, w])
    this.idx.push(a, b, c, b, e, c); this.lines++
  }
  /** A facet; `hide[i]` leaves the edge opposite corner i unlit. */
  tri(a: [number, number, number], b: [number, number, number], c: [number, number, number], fill = 1, hide: [boolean, boolean, boolean] = [false, false, false]): void {
    const bary = (i: number): [number, number, number, number] => [hide[0] ? 1 : i === 0 ? 1 : 0, hide[1] ? 1 : i === 1 ? 1 : 0, hide[2] ? 1 : i === 2 ? 1 : 0, fill]
    const i0 = this.v(a[0], a[1], a[2], 1, bary(0)), i1 = this.v(b[0], b[1], b[2], 1, bary(1)), i2 = this.v(c[0], c[1], c[2], 1, bary(2))
    this.idx.push(i0, i1, i2); this.facets++
  }
  glow(part: number, u = 0, v = 0, size = 1): void {
    const c = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => this.v(part, u, v, 2, [x, y, 0, size]))
    this.idx.push(c[0], c[1], c[2], c[1], c[3], c[2])
    this.glows++
  }
}
