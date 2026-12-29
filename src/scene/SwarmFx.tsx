/**
 * SwarmFx.tsx - the swarm pod's missiles in the scene (DESIGN-2026-12-16 §2.3
 * and §2.4; the owner's 12-16 smoke trail). Drawn in the TERRAIN field's frame
 * (TerrainLayer fieldMatrix), so a cell is one unit here at any zoom, from the
 * pool store/useSwarm.ts writes at each launch.
 *
 *   - the darts: a bright white body, a Prismite tip that glows, four red
 *     fins, rolling as they fly; one instanced draw;
 *   - the trail: a short thin dark grey ribbon behind each, fading, gone a
 *     quarter second after the hit; it never blooms; one draw;
 *   - the smoke: a soft dark grey ribbon behind it, laid where the
 *     dart was, widening, drifting up and fading over about 0.9 s, wispy
 *     (a little noise along it); it never blooms (shardFaces.ts
 *     NO_BLOOM_BLEND); one draw;
 *   - the sparks: Magmaflow embers shed along the path, falling; one draw;
 *   - the flashes: a launch puff at the shoulder, an impact flash at the hit
 *     with a ring on a desktop (IMPACT_GROW and IMPACT_LONG); one draw;
 *   - the debris: each struck block shattered into a few hot triangles in its
 *     own colour, flying and falling; one draw.
 *
 * The glow (tip, sparks, flashes, debris) adds its light and writes
 * alpha, so the world's bloom takes it (worldBloom.tsx); the dart's body
 * writes the shard faces' tag (alpha 0), so it does not.
 *
 * The perf budget (§2.4): the paths are one small float texture (five texels
 * a missile, the pool's own array, uploaded only when a missile launches);
 * every position, the trails, the smoke and the sparks are worked out in the
 * shaders from that and one clock uniform. Per frame the JS sets a few
 * uniforms and nothing else: no allocation, no history, no geometry written
 * (the debris is written once per impact, a range of a fixed buffer). The
 * materials are compiled the first time the pod's slot is chosen, so the
 * first barrage never waits on a shader. Self-protection: if frames run over
 * 20 ms for a second while firing, the smoke, the sparks and the debris are
 * halved until the barrage ends. Nothing draws while nothing flies.
 *
 * Reduced motion: the paths are already straight (swarmFlight.ts); here, no
 * sparks, no roll, a dimmer flash with no ring, the debris a third.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DataTexture, DoubleSide, FloatType, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  Matrix4, Mesh, NearestFilter, NoBlending, OneFactor, PlaneGeometry, RGBAFormat, ShaderMaterial, Vector3, Vector4, WebGLRenderTarget,
} from 'three'
import { terrainSession, useTerrain, podInHand } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { POOL_DESKTOP, POOL_PHONE, setPoolSize, swarmClock, swarmImpacts, swarmPool, useSwarm } from '../store/useSwarm'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { glowProfile } from './glowBudget'
import { NO_BLOOM_BLEND } from './shardFaces'
import { MAX_SCALE, drawnAnchor, drawnScale, fieldMatrix } from './TerrainLayer'
import { blockKind } from '../lib/terrain/blocks'
import { linearRgb } from '../lib/blueprint/shatter'
import { DASH_WAIT_S, PATH_FLOATS, WOBBLE_WAVES } from '../lib/swarm/swarmFlight'
import { DART_BODY, DART_FIN, DART_NOSE, DART_NOSE_BASE, DART_NOSE_R, DART_TIP, PRISMITE_TIP_GLSL, dartTriangles } from '../lib/swarm/dartShape'
import { BLAST_REACH, BLAST_SHAPE } from '../lib/swarm/swarmRules'
import { swarmGranted } from '../lib/swarm/swarmGrant'
import type { ViewAxes } from '../lib/space'
import { useShip } from '../store/useShip'
import { useFollowView } from '../store/followView'
import { shipDrive } from '../lib/ships/drive'
import { BRAWLER } from '../lib/ships/shipDef'
import { BRAWLER_SCALE, launcherAngles, launcherMount, type LauncherPlace } from '../lib/ships/brawler/model'
import { SEAT_LEAVE, brawlerSeat } from '../lib/ships/brawler/launch'
import { tubeMissileShape, type TubeMissileShape } from '../lib/ships/brawler/tubeMissiles'
import { TUBES } from '../lib/ships/brawler/tubeRack'
import { COCKPIT_ORDER } from '../lib/ships/look/cockpit'

/** How far from its tube, in the ship's units, a seat's missile is drawn in the cockpit's pass (bodyNear). */
const NEAR_SHIP_UNITS = 8

const GLOW_ADD = {
  blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
} as const

/** Seconds: the hot trail's length in time, the smoke's, a spark's life, the debris's. */
const TRAIL_S = 0.16
/** The smoke lasts half again as long as it did, and far fainter (owner, 2026-12-16 after his preview test). */
const SMOKE_S = 1.35
const SPARK_S = 0.4
/**
 * The explosion at each hit, bigger and longer than the 12-16 look (owner, 2026-12-17): its size and its time against
 * it. After his test of 6ff6703e, "a teensy bit faster": 0.85 of that time (1.275, still longer than 12-16's).
 */
export const IMPACT_GROW = 1.4
export const IMPACT_LONG = 1.5 * 0.85
/**
 * The impact flash against the strike's size (since 2026-12-18 the blocks it cleared, flashShare below; at first the d6 roll, owner, 2026-12-17: "I want the hot core of the explosion to be larger.
 * scale it with the d6 roll too!"), each against the 12-16 sizes times IMPACT_GROW: the white-hot core 1.6 times at a 1
 * growing to 2.4 at a 6; the orange flash round it 1.15 to 1.4. The flash is never taller than FLASH_CAP_1 of the
 * screen at a 1, FLASH_CAP_6 at a 6 (between, by the roll). After his test of f2574d09 ("the explosions still look
 * small when im very close"), 45% to 60%: up close an explosion keeps its size in the world, and only a hit closer
 * than NEAR_FULL cells (within a cell or so of your eye) shrinks and fades. Its white-hot core stays a disc inside it.
 */
export const CORE_AT_1 = 1.6
export const CORE_AT_6 = 2.4
export const FLASH_AT_1 = 1.15
export const FLASH_AT_6 = 1.4
export const FLASH_CAP_1 = 0.45
export const FLASH_CAP_6 = 0.6
/**
 * The impact flash against the blocks its strike cleared (owner, 2026-12-18): at its peak its fireball covers the
 * blast it dug, the 7 by 7 by 7 star (FLASH_FULL_RADIUS, 3.5 cells) when all 31 went, down to a puff about a block
 * across (FLASH_MIN_RADIUS) when none did. In between its radius goes as the cube root of the share cleared (its
 * volume as the blocks), so a surface hit's 24 of 31 is 0.92 of the full size. The fireball's edge is about two thirds
 * of its quad (its halo fades to nothing at the quad's edge): the quad is FLASH_QUAD times the radius. The core and
 * the flash round it, and the screen cap, go from their 1 to their 6 along the same cube root. Its timing is as ever.
 */
export const FLASH_FULL_RADIUS = BLAST_REACH + 0.5
export const FLASH_MIN_RADIUS = 0.5
export const FLASH_QUAD = 1.5
/** The share of the full flash for `cleared` blocks, 0 to 1: the cube root of cleared over the blast's 31. */
export function flashShare(cleared: number): number {
  return Math.cbrt(Math.min(1, Math.max(0, cleared / BLAST_SHAPE.length)))
}
/** The impact flash's radius at its peak, cells, for `cleared` blocks. */
export function flashRadius(cleared: number): number {
  return Math.max(FLASH_MIN_RADIUS, FLASH_FULL_RADIUS * flashShare(cleared))
}
/** Cells from the eye: nearer than NEAR_FADE an impact flash is gone, from NEAR_FULL on it is whole (was 2 and 6). */
export const NEAR_FADE = 0.75
export const NEAR_FULL = 2
/** The fireball's band between the white core and the orange edge (owner, after f2574d09: "a teensy bit more orange"). */
export const FIREBALL_MID = '#ff8a2a'

/** The impact flash's life, and the debris's, s. */
const IMPACT_FLASH_S = 0.32 * IMPACT_LONG
const DEBRIS_S = 0.9 * IMPACT_LONG
/** How long after its hit a flight still draws something (the smoke clearing). */
const AFTER_S = SMOKE_S + 0.05
/** Ribbon segments. */
const SEGMENTS = 18

/** What a device draws (glowBudget.ts's profile): a phone less. */
export interface SwarmBudget { pool: number; sparks: number; debris: number; perBlock: number; ring: boolean }
export function swarmBudget(profile: 'desktop' | 'phone' = glowProfile()): SwarmBudget {
  return profile === 'desktop'
    ? { pool: POOL_DESKTOP, sparks: 6, debris: 1080, perBlock: 3, ring: true }
    : { pool: POOL_PHONE, sparks: 3, debris: 432, perBlock: 2, ring: false }
}

/** The frame time over which, held for a second while firing, the swarm halves itself, ms. */
export const PROTECT_MS = 20

/** What one frame of the swarm costs in JS, for the preview's numbers (window.__swarmPerf on a preview). */
export const swarmPerf = { frames: 0, jsMs: 0, maxMs: 0, protecting: false, programs: 0, reset(): void { this.frames = 0; this.jsMs = 0; this.maxMs = 0 } }

/* ---- the shaders ---- */

const PATH_GLSL = /* glsl */ `
  uniform sampler2D uPaths;
  uniform float uNow;
  uniform float uThin;
  struct Path { vec4 a; vec4 b; vec4 c; vec4 d; vec4 e; vec4 f; vec4 g; vec4 h; };
  Path pathOf(int i) {
    Path p;
    p.a = texelFetch(uPaths, ivec2(0, i), 0);
    p.b = texelFetch(uPaths, ivec2(1, i), 0);
    p.c = texelFetch(uPaths, ivec2(2, i), 0);
    p.d = texelFetch(uPaths, ivec2(3, i), 0);
    p.e = texelFetch(uPaths, ivec2(4, i), 0);
    p.f = texelFetch(uPaths, ivec2(5, i), 0);
    p.g = texelFetch(uPaths, ivec2(6, i), 0);
    p.h = texelFetch(uPaths, ivec2(7, i), 0);
    return p;
  }
  // The curve at u, with the late correction (lib/swarm/swarmFlight.ts pathPoint) and the wobble that grows mid-flight.
  vec3 pathPos(Path p, float u) {
    float v = 1.0 - u;
    vec3 q = v * v * v * p.a.xyz + 3.0 * v * v * u * p.b.xyz + 3.0 * v * u * u * p.c.xyz + u * u * u * p.d.xyz;
    q += smoothstep(0.45, 0.65, u) * (1.0 - smoothstep(0.8, 1.0, u)) * p.e.xyz;
    vec3 ax = normalize(p.d.xyz - p.a.xyz + vec3(1e-4));
    vec3 o1 = normalize(cross(ax, abs(ax.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 o2 = cross(ax, o1);
    // One plane per missile (its seed's angle round the axis): a snake, never a corkscrew (owner, 2026-12-16).
    float env = sin(3.14159 * u) * (1.0 + p.g.y * smoothstep(0.15, 0.6, u)) * (1.0 - smoothstep(0.82, 1.0, u));
    float th = p.c.w * 6.2832;
    q += p.e.w * env * sin(u * ${WOBBLE_WAVES.toFixed(1)} + p.c.w * 40.0) * (cos(th) * o1 + sin(th) * o2);
    return q;
  }
  float uAt(Path p, float t) { return pow(clamp(t / max(p.b.w, 1e-3), 0.0, 1.0), max(p.g.x, 0.1)); }
  // The flight's end: the curve's (t_f) once it has struck there (p.f.w < 0), past it the dash's (a missile flying on,
  // lib/swarm/swarmFlight.ts setDash), and until the app has said which, DASH_WAIT_S on (swarmFlight.ts posAt).
  float endOf(Path p) { return p.b.w + (p.f.w > 0.0 ? p.f.w : p.f.w < 0.0 ? 0.0 : ${DASH_WAIT_S.toFixed(3)}); }
  // Where the missile is t s after launch: on the curve, then on along the way it arrives, never a jump (owner,
  // 2026-12-29: "some of the missiles seem to jump"): at the speed it arrives with, gaining speed through a dash so it
  // ends where it strikes. From a moving seat it keeps the ship's motion as it leaves, given up by the curve's end
  // (lib/swarm/swarmFlight.ts carryTime, posAt: the same sums).
  vec3 posAt(Path p, float t) {
    if (t <= p.b.w) { float u = uAt(p, t), v = 1.0 - u; return pathPos(p, u) + p.h.xyz * (max(t, 0.0) * v * v); }
    vec3 d = p.d.xyz - p.c.xyz;
    float len = length(d), tau = t - p.b.w;
    float v = 3.0 * len * max(p.g.x, 0.1) / max(p.b.w, 1e-3);
    if (p.f.w > 0.0) {
      vec3 to = p.f.xyz - p.d.xyz;
      float D = length(to), x = min(tau, p.f.w), k = x / p.f.w;
      return p.d.xyz + to / max(D, 1e-6) * (v * x + max(0.0, D - v * p.f.w) * k * k);
    }
    return p.d.xyz + d / max(len, 1e-6) * (v * tau);
  }
  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  // How far a seat's missile has come out along its tube, ship units: its own way, not the ship's (launch.ts SEAT_LEAVE).
  float seatTravel(Path p, float t) { return length(pathPos(p, uAt(p, t)) - p.a.xyz) / ${BRAWLER_SCALE.toFixed(4)}; }
`

const OFF = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0);'

const BODY_VERTEX = /* glsl */ `
  ${PATH_GLSL}
  attribute float aSlot;
  attribute float aPart;
  uniform float uRoll;
  uniform float uSeatOn;
#ifdef NEAR_PASS
  uniform float uNearScale;
  uniform float uNearReach;
  uniform mat4 uSeatRig;
  uniform vec3 uSeatMount;
  uniform vec4 uSeatAngles;
  // The launcher a seat's missile left, as it pointed when it left (its swing out: lib/ships/brawler/splay.ts, the
  // path's p.g.w), the right's frame or the left's mirror: model.ts launcherMatrix, the same sums.
  mat4 seatPlace(bool right, float e) {
    float toe = mix(uSeatAngles.x, uSeatAngles.z, e), tilt = mix(uSeatAngles.y, uSeatAngles.w, e);
    float cy = cos(toe), sy = sin(toe), cx = cos(tilt), sx = sin(tilt);
    mat3 r = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy) * mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
    mat4 m = mat4(vec4(r[0], 0.0), vec4(r[1], 0.0), vec4(r[2], 0.0), vec4(uSeatMount, 1.0));
    if (!right) { m[0].x = -m[0].x; m[1].x = -m[1].x; m[2].x = -m[2].x; m[3].x = -m[3].x; }
    return m;
  }
  uniform vec4 uSeatTips[${TUBES}];
  uniform vec4 uSeatShape;
#endif
  varying float vPart;
  varying vec3 vN;
  varying vec3 vView;
  void main() {
    Path p = pathOf(int(aSlot));
    float t = uNow - p.a.w, tf = p.b.w;
    if (tf <= 0.0 || t < 0.0 || t >= endOf(p)) { ${OFF} return; }
    float u = uAt(p, t);
    bool dash = t > tf;
    vec3 at = posAt(p, t);
    // Out of the pack behind your shoulder: unseen for its first cell, grown in over the next, so it never fills the view.
    // From a ship's launcher (p.g.z, swarmFlight.ts planFlight's lead) it is whole from the tube's mouth (owner,
    // 2026-12-28: "the missiles don't look like they are coming from the actual swarm pod launchers").
    float out0 = p.g.z > 0.5 ? 1.0 : smoothstep(1.0, 2.2, distance(at, p.a.xyz));
    if (out0 <= 0.0) { ${OFF} return; }
    // A missile leaving a seat's tube: the seat's pass draws it until it is handed over (launch.ts SEAT_LEAVE).
    bool seat = uSeatOn > 0.5 && p.h.w > 0.5;
    float trav = seat ? seatTravel(p, t) : 1e9;
#ifdef NEAR_PASS
    // The seat's pass (bodyNear): only a ship launcher's missile, over its first uNearReach, and a seat's from its tube.
    if (uNearScale <= 0.0 || p.g.z < 0.5 || (distance(at, p.a.xyz) > uNearReach && trav >= ${SEAT_LEAVE.to.toFixed(2)})) { ${OFF} return; }
#else
    if (trav < ${SEAT_LEAVE.to.toFixed(2)}) { ${OFF} return; }
#endif
    vec3 fwd = normalize((dash ? p.d.xyz - p.c.xyz : pathPos(p, min(1.0, u + 0.01)) - pathPos(p, max(0.0, u - 0.01))) + vec3(0.0, 0.0, 1e-5));
    vec3 side = normalize(cross(fwd, abs(fwd.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 up = cross(side, fwd);
    float r = uRoll * (p.c.w * 6.2832 + t * 9.0 * p.d.w);
    float c = cos(r), s = sin(r);
    vec2 xy = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
    vec2 nxy = vec2(c * normal.x - s * normal.y, s * normal.x + c * normal.y);
    vec3 w = at + (side * xy.x + up * xy.y + fwd * position.z) * out0;
    vN = normalize(normalMatrix * (side * nxy.x + up * nxy.y + fwd * normal.z));
    vec4 mv = modelViewMatrix * vec4(w, 1.0);
#ifdef NEAR_PASS
    // Into the cockpit's own units round the eye: the same place on the screen, its depth the cockpit's.
    mv.xyz *= uNearScale;
    if (trav < ${SEAT_LEAVE.to.toFixed(2)}) {
      // Leaving its tube (launch.ts seatLeavePoint, the same sums): the very missile that sat there, drawn through the
      // cockpit's own matrix and the launcher's, sliding out along the tube and growing to a dart, then handed over to
      // its place in the world.
      vec4 tip = uSeatTips[int(clamp(p.h.w - 0.5, 0.0, ${(TUBES - 1).toFixed(1)}))];
      float g = smoothstep(0.0, ${SEAT_LEAVE.grow.toFixed(2)}, trav);
      vec3 sc = mix(vec3(uSeatShape.x / ${DART_NOSE_R.toFixed(4)}, uSeatShape.x / ${DART_NOSE_R.toFixed(4)}, uSeatShape.y / ${(DART_NOSE - DART_NOSE_BASE).toFixed(4)}), vec3(${(1 / BRAWLER_SCALE).toFixed(5)}), g);
      float ra = tip.w + uRoll * t * 9.0 * p.d.w, ca = cos(ra), sa = sin(ra);
      vec3 dp = vec3(ca * position.x - sa * position.y, sa * position.x + ca * position.y, position.z - ${DART_NOSE.toFixed(4)});
      vec3 dn = vec3(ca * normal.x - sa * normal.y, sa * normal.x + ca * normal.y, normal.z);
      // Its base cut at the tube's rake while it is the tube's missile (uSeatShape.zw), none once it is a dart.
      float h = 1.0 - g;
      vec3 lp = vec3(sc.x * dp.x, -sc.y * dp.y, 0.0);
      lp.z = -sc.z * dp.z + h * (uSeatShape.z * lp.x + uSeatShape.w * lp.y);
      mat4 m = uSeatRig * seatPlace(p.d.w > 0.0, clamp(p.g.w, 0.0, 1.0));
      vec4 ea = m * vec4(tip.xyz + lp - vec3(0.0, 0.0, trav), 1.0);
      vec3 na = mat3(m) * vec3(dn.x / sc.x + h * uSeatShape.z * dn.z / sc.z, -dn.y / sc.y + h * uSeatShape.w * dn.z / sc.z, -dn.z / sc.z);
      float b = smoothstep(${SEAT_LEAVE.from.toFixed(2)}, ${SEAT_LEAVE.to.toFixed(2)}, trav);
      // Its middle follows its flight from the first frame (owner, 2026-12-29: no jump): the tube's own middle (eaC)
      // plus how far the flight has strayed from the tube's straight line (mvC - mvS), that offset given up as it is
      // handed over; its shape the tube missile's, turning into the dart's (launch.ts seatDrawn's sums, seatTrace.ts).
      vec3 eaC = (m * vec4(tip.xyz + vec3(0.0, 0.0, sc.z * ${DART_NOSE.toFixed(4)} - trav), 1.0)).xyz;
      vec3 mvC = (modelViewMatrix * vec4(at, 1.0)).xyz * uNearScale;
      vec3 mvS = (modelViewMatrix * vec4(p.a.xyz + normalize(p.b.xyz - p.a.xyz + vec3(1e-6)) * (trav * ${BRAWLER_SCALE.toFixed(4)}), 1.0)).xyz * uNearScale;
      mv = vec4(mix(ea.xyz - eaC, mv.xyz - mvC, b) + mvC + (eaC - mvS) * (1.0 - b), 1.0);
      vN = normalize(mix(na / max(length(na), 1e-6), vN, b) + vec3(0.0, 0.0, 1e-6));
    }
#endif
    vView = normalize(-mv.xyz);
    vPart = aPart;
    gl_Position = projectionMatrix * mv;
  }
`

const BODY_FRAGMENT = /* glsl */ `
  ${PRISMITE_TIP_GLSL}
  uniform vec3 uBody;
  uniform vec3 uFin;
  uniform vec3 uTip;
  varying float vPart;
  varying vec3 vN;
  varying vec3 vView;
  void main() {
    vec3 n = normalize(vN);
    float lit = 0.35 + 0.65 * max(0.0, dot(n, normalize(vec3(0.3, 0.8, 0.5))));
    float rim = pow(1.0 - max(0.0, dot(n, vView)), 2.0);
    if (vPart > 0.75) {
      // The Prismite tip: its own light, so the bloom takes it.
      vec3 c = prismiteTip(uTip, rim);
      gl_FragColor = vec4(c, 1.0);
    } else {
      // A bright white body and red fins (owner, 2026-12-17: the grey body blended in), lit softly and darkened a
      // little at the edge, so the dart's outline reads on bright ground as on dark: the shard faces' tag, so it
      // never blooms.
      vec3 base = vPart > 0.25 ? uFin : uBody;
      vec3 c = base * (0.62 + 0.38 * lit) * (1.0 - 0.35 * rim);
      gl_FragColor = vec4(c, 0.0);
    }
  }
`

/** A ribbon: the hot trail (uSmoke 0) or the smoke (uSmoke 1). */
const RIBBON_VERTEX = /* glsl */ `
  ${PATH_GLSL}
  attribute float aSlot;
  attribute float aS;
  attribute float aSide;
  uniform float uLen;
  uniform float uWidth;
  uniform float uSmoke;
  varying float vS;
  varying float vAge;
  varying float vSide;
  varying float vSeed;
  varying float vNear;
  void main() {
    Path p = pathOf(int(aSlot));
    float t = uNow - p.a.w, tf = p.b.w;
    float te = endOf(p);
    if (tf <= 0.0 || t < 0.0 || t - te > uLen) { ${OFF} return; }
    // Self-protection thins the smoke to every other missile.
    if (uSmoke > 0.5 && uThin > 0.5 && mod(aSlot, 2.0) > 0.5) { ${OFF} return; }
    float head = min(t, te);
    float tau = clamp(t - aS * uLen, 0.0, head);
    float age = t - tau;
    vec3 q = posAt(p, tau);
    vec3 q0 = posAt(p, max(0.0, tau - 0.03));
    vec3 q1 = posAt(p, min(head, tau + 0.03));
    float cell = length(modelViewMatrix[0].xyz);
    float width = uWidth;
    if (uSmoke > 0.5) {
      // Laid where the dart was, rising a little and spreading as it ages, with a slow sideways drift of its own.
      float a = age / uLen;
      q.y += 0.35 * a * a;
      q += vec3(sin(p.c.w * 31.0 + tau * 3.0), 0.0, cos(p.c.w * 17.0 + tau * 2.3)) * 0.25 * a;
      width *= 0.3 + 1.7 * sqrt(a);
    } else {
      width *= pow(1.0 - aS, 0.6);
    }
    vec4 a = modelViewMatrix * vec4(q, 1.0);
    vec3 d = (modelViewMatrix * vec4(q1 - q0 + vec3(0.0, 0.0, 1e-5), 0.0)).xyz;
    vec3 sideV = normalize(cross(normalize(d), normalize(a.xyz)));
    a.xyz += sideV * aSide * width * cell;
    // Nothing right at the shoulder, where it would fill the view: it fades in over the first few cells out.
    vNear = p.g.z > 0.5 ? smoothstep(0.1, 0.8, distance(q, p.a.xyz)) : smoothstep(1.2, 4.0, distance(q, p.a.xyz));
    vS = aS;
    vAge = age / uLen;
    vSide = aSide;
    vSeed = p.c.w;
    gl_Position = projectionMatrix * a;
  }
`

const TRAIL_FRAGMENT = /* glsl */ `
  varying float vS;
  varying float vSide;
  varying float vNear;
  void main() {
    float across = exp(-vSide * vSide * 4.0);
    float k = pow(1.0 - vS, 1.4) * across * vNear;
    if (k < 0.002) discard;
    // A thin dark grey exhaust laid over what is behind, fading out: it never hides the white dart it follows (owner,
    // 2026-12-17: "the trail is dark gray, so it no longer obscures the missile").
    gl_FragColor = vec4(vec3(0.13, 0.135, 0.15), min(1.0, k * 0.7));
  }
`

const SMOKE_FRAGMENT = /* glsl */ `
  uniform float uLevel;
  varying float vS;
  varying float vAge;
  varying float vSide;
  varying float vSeed;
  varying float vNear;
  float vnoise(float x) { float i = floor(x), f = fract(x); float a = fract(sin(i * 91.7 + vSeed * 311.0) * 43758.5), b = fract(sin((i + 1.0) * 91.7 + vSeed * 311.0) * 43758.5); return mix(a, b, f * f * (3.0 - 2.0 * f)); }
  void main() {
    // Soft across (no edge), and wisps: thicker and thinner along it, breaking up as it ages.
    float across = exp(-vSide * vSide * (3.0 - 1.5 * vAge));
    float n = vnoise(vS * 9.0) * 0.6 + vnoise(vS * 23.0 + vSide * 2.0) * 0.4;
    float wisp = smoothstep(0.15 + 0.35 * vAge, 0.85, n + 0.35 * (1.0 - vAge));
    float a = uLevel * 0.1 * pow(1.0 - clamp(vAge, 0.0, 1.0), 1.5) * across * wisp * smoothstep(0.0, 0.05, vS) * vNear;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vec3(0.24, 0.245, 0.26), a);
  }
`

const SPARK_VERTEX = /* glsl */ `
  ${PATH_GLSL}
  attribute float aId;
  uniform float uPer;
  uniform float uPx;
  varying float vA;
  void main() {
    float slot = floor(aId / uPer);
    float k = aId - slot * uPer;
    if (uThin > 0.5 && mod(k, 2.0) > 0.5) { ${OFF} return; }
    Path p = pathOf(int(slot));
    float t = uNow - p.a.w, tf = p.b.w;
    float born = (k + 0.5) / uPer * tf;
    float age = t - born;
    if (tf <= 0.0 || age < 0.0 || age > ${SPARK_S.toFixed(2)}) { ${OFF} return; }
    vec3 q = pathPos(p, uAt(p, born));
    float h = hash(aId + p.c.w * 97.0);
    vec3 dir = normalize(vec3(hash(aId * 1.7 + 3.1) - 0.5, hash(aId * 2.3 + 1.7) - 0.3, hash(aId * 3.1 + 5.3) - 0.5));
    q += dir * age * (1.0 + 1.5 * h);
    q.y -= 3.0 * age * age;
    vec4 mv = modelViewMatrix * vec4(q, 1.0);
    float life = age / ${SPARK_S.toFixed(2)};
    vA = 1.0 - life;
    gl_PointSize = clamp((0.09 + 0.06 * h) * uPx * length(modelViewMatrix[0].xyz) / max(0.001, -mv.z) * (1.0 - 0.5 * life), 1.0, 10.0);
    gl_Position = projectionMatrix * mv;
  }
`

const SPARK_FRAGMENT = /* glsl */ `
  varying float vA;
  void main() {
    vec2 d = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(d, d);
    if (r2 > 1.0) discard;
    float k = vA * (1.0 - r2);
    // Magmaflow: orange cooling from a yellow core.
    vec3 c = mix(vec3(1.0, 0.25, 0.0), vec3(1.0, 0.8, 0.25), vA * vA) * 2.2;
    gl_FragColor = vec4(c * k, min(1.0, k));
  }
`

/** The launch puffs and impact flashes: a camera-facing quad at P0 or P3. */
const FLASH_VERTEX = /* glsl */ `
  ${PATH_GLSL}
  attribute float aSlot;
  attribute float aKind;
  attribute float aCleared;
  uniform float uCalm;
  varying vec2 vUv;
  varying float vT;
  varying float vKind;
  varying float vClose;
  varying float vCoreK;
  void main() {
    Path p = pathOf(int(aSlot));
    float t = uNow - p.a.w, tf = p.b.w;
    float since = aKind > 0.5 ? t - endOf(p) : t;
    float dur = aKind > 0.5 ? ${IMPACT_FLASH_S.toFixed(2)} : 0.14;
    if (tf <= 0.0 || since < 0.0 || since > dur) { ${OFF} return; }
    // The puff a little out of the pack (never on your shoulder, in your face); the flash at the hit.
    // From a ship's launcher (p.g.z) the puff is at the tube's mouth.
    vec3 at = aKind > 0.5 ? p.f.xyz : p.a.xyz + normalize(p.b.xyz - p.a.xyz + vec3(1e-4)) * (p.g.z > 0.5 ? 0.15 : 1.6);
    // The impact flash and its white core grow with the blocks its strike cleared (flashShare, flashRadius).
    float r6 = pow(clamp(aCleared / ${BLAST_SHAPE.length.toFixed(1)}, 0.0, 1.0), 1.0 / 3.0);
    float rad = max(${FLASH_MIN_RADIUS.toFixed(2)}, ${FLASH_FULL_RADIUS.toFixed(2)} * r6);
    float outer = mix(${FLASH_AT_1.toFixed(2)}, ${FLASH_AT_6.toFixed(2)}, r6);
    float hot = mix(${CORE_AT_1.toFixed(2)}, ${CORE_AT_6.toFixed(2)}, r6);
    // The core's falloff in the quad: its radius is the quad's over sqrt(k), so k = 24 (outer / hot)^2 makes it hot times the 12-16 core.
    vCoreK = aKind > 0.5 ? 24.0 * (outer / hot) * (outer / hot) : 24.0;
    // Grown over its life as ever (0.4 to 0.9 of its peak, by the square root of the time), to rad at its end.
    float size = aKind > 0.5 ? mix(0.4, 0.9, sqrt(since / dur)) / 0.9 * rad * ${FLASH_QUAD.toFixed(2)} : 0.25 + 0.2 * since / dur;
    size *= uCalm > 0.5 ? 0.7 : 1.0;
    vUv = position.xy;
    vT = since / dur;
    vKind = aKind;
    float cell = length(modelViewMatrix[0].xyz);
    vec4 mv = modelViewMatrix * vec4(at, 1.0);
    // Drawn a little toward the eye, so the block it hits does not cut it.
    float far = length(mv.xyz);
    // A hit right beside you never fills the view: within a few cells it shrinks and fades out.
    vClose = smoothstep(${NEAR_FADE.toFixed(2)}, ${NEAR_FULL.toFixed(2)}, far / max(cell, 1e-4));
    size *= 0.5 + 0.5 * vClose;
    mv.xyz *= 1.0 - min(1.0 * cell, far * 0.5) / max(far, 1e-4);
    // Never taller than 45% of the screen for a puff, 60% for a full blast, however close (DESIGN §2.4; owner, 2026-12-17).
    float cap = aKind > 0.5 ? mix(${FLASH_CAP_1.toFixed(2)}, ${FLASH_CAP_6.toFixed(2)}, r6) : ${FLASH_CAP_1.toFixed(2)};
    float most = cap * max(-mv.z, 1e-3) / projectionMatrix[1][1];
    mv.xy += position.xy * min(size * cell, most);
    gl_Position = projectionMatrix * mv;
  }
`

const FLASH_FRAGMENT = /* glsl */ `
  uniform float uRing;
  uniform vec3 uMid;
  uniform float uCalm;
  varying vec2 vUv;
  varying float vT;
  varying float vKind;
  varying float vClose;
  varying float vCoreK;
  void main() {
    float r2 = dot(vUv, vUv);
    if (r2 > 1.0) discard;
    float fade = pow(1.0 - vT, 1.6);
    float core = exp(-r2 * vCoreK);
    float halo = exp(-r2 * 6.0) * 0.45;
    vec3 c;
    if (vKind > 0.5) {
      // The impact: a white-hot disc, the band round it orange (FIREBALL_MID) rather than yellow-white, in an orange
      // halo, and on a desktop a thin ring spreading. The disc is the core sharpened; what it gives up is the band.
      float hot = core * core * (3.0 - 2.0 * core);
      c = (vec3(1.0, 0.96, 0.9) * hot * 2.2 + uMid * max(0.0, core - hot) * 2.6 + vec3(1.0, 0.42, 0.08) * halo * 1.1) * fade;
      float d = sqrt(r2);
      float x = (d - mix(0.2, 0.95, vT)) / 0.04;
      c += vec3(1.0, 0.85, 0.7) * exp(-x * x) * uRing * (1.0 - vT) * 0.6;
    } else {
      // The launch puff: a short white-violet bloom at the shoulder.
      c = (vec3(1.0, 0.95, 1.0) * core * 0.6 + vec3(0.55, 0.3, 1.0) * halo * 0.3) * fade;
    }
    c *= (uCalm > 0.5 ? 0.45 : 1.0) * vClose;
    float a = min(1.0, max(c.r, max(c.g, c.b)));
    if (a < 0.002) discard;
    gl_FragColor = vec4(c, a);
  }
`

const DEBRIS_VERTEX = /* glsl */ `
  uniform float uNow;
  attribute vec4 aStart;
  attribute vec4 aMotion;
  attribute vec4 aSpin;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vP;
  vec3 turn(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
  void main() {
    float age = uNow - aStart.w;
    if (age < 0.0 || age > ${DEBRIS_S.toFixed(2)}) { ${OFF} return; }
    float p = age / ${DEBRIS_S.toFixed(2)};
    // The 12-16 flight, slowed by IMPACT_LONG and spread by IMPACT_GROW: the same shape, bigger and longer.
    float a = age / ${IMPACT_LONG.toFixed(2)};
    vec3 local = turn(position * aSpin.w * (1.0 - 0.6 * p), normalize(aSpin.xyz), a * 11.0 + aStart.x);
    vec3 at = aStart.xyz + (aMotion.xyz * aMotion.w * (1.0 - exp(-3.0 * a)) / 3.0 - vec3(0.0, 2.4 * a * a, 0.0)) * ${IMPACT_GROW.toFixed(2)};
    vColor = aColor;
    vP = p;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(at + local, 1.0);
  }
`

const DEBRIS_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vP;
  void main() {
    // Hot at the break, cooling to the block's own colour, then gone.
    vec3 hot = vec3(1.0, 0.62, 0.25) * 1.3;
    vec3 c = mix(hot, vColor * 0.9 + 0.01, smoothstep(0.02, 0.22, vP));
    float a = 1.0 - smoothstep(0.65, 1.0, vP);
    gl_FragColor = vec4(c * a, a);
  }
`

/* ---- the geometry, made once ---- */

/** The dart (lib/swarm/dartShape.ts, the same shape the Missile card draws) as a geometry: `aPart` 1 on the tip, 0.5 on the fins. */
export function dartGeometry(): BufferGeometry {
  const { pos, nor, part } = dartTriangles()
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('aPart', new BufferAttribute(new Float32Array(part), 1))
  return g
}

/** A ribbon: SEGMENTS + 1 pairs of corners, `aS` 0 at the head to 1 at the tail, `aSide` -1 or 1. */
function ribbonGeometry(): BufferGeometry {
  const n = SEGMENTS + 1
  const s = new Float32Array(n * 2), side = new Float32Array(n * 2), position = new Float32Array(n * 6)
  for (let i = 0; i < n; i++) { s[i * 2] = s[i * 2 + 1] = i / SEGMENTS; side[i * 2] = -1; side[i * 2 + 1] = 1 }
  const index: number[] = []
  for (let i = 0; i < SEGMENTS; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.setAttribute('aS', new BufferAttribute(s, 1))
  g.setAttribute('aSide', new BufferAttribute(side, 1))
  g.setIndex(index)
  return g
}

function instanced(base: BufferGeometry, count: number, attrs: Record<string, { size: number; data: Float32Array }>): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry()
  for (const [k, v] of Object.entries(base.attributes)) g.setAttribute(k, v)
  if (base.index) g.setIndex(base.index)
  for (const [k, v] of Object.entries(attrs)) g.setAttribute(k, new InstancedBufferAttribute(v.data, v.size))
  g.instanceCount = count
  return g
}

const slots = (n: number, repeat = 1): Float32Array => Float32Array.from({ length: n * repeat }, (_, i) => Math.floor(i / repeat))

interface Fx {
  tex: DataTexture
  body: ShaderMaterial; bodyNear: ShaderMaterial; trail: ShaderMaterial; smoke: ShaderMaterial; spark: ShaderMaterial; flash: ShaderMaterial; debris: ShaderMaterial
  bodyG: InstancedBufferGeometry; trailG: InstancedBufferGeometry; flashG: InstancedBufferGeometry; sparkG: BufferGeometry; debrisG: InstancedBufferGeometry
  debrisNext: number
}

function makeFx(budget: SwarmBudget): Fx {
  const tex = new DataTexture(swarmPool.paths, PATH_FLOATS / 4, POOL_DESKTOP, RGBAFormat, FloatType)
  tex.minFilter = tex.magFilter = NearestFilter
  tex.needsUpdate = true
  const path = (): Record<string, { value: unknown }> => ({ uPaths: { value: tex }, uNow: { value: 0 }, uThin: { value: 0 } })
  const glow = { transparent: true, depthWrite: false, toneMapped: false, ...GLOW_ADD }
  const body = new ShaderMaterial({ vertexShader: BODY_VERTEX, fragmentShader: BODY_FRAGMENT, uniforms: { ...path(), uRoll: { value: 1 }, uSeatOn: { value: 0 }, uBody: { value: linearRgb(DART_BODY) }, uFin: { value: linearRgb(DART_FIN) }, uTip: { value: linearRgb(DART_TIP) } }, toneMapped: false })
  const trail = new ShaderMaterial({ vertexShader: RIBBON_VERTEX, fragmentShader: TRAIL_FRAGMENT, uniforms: { ...path(), uLen: { value: TRAIL_S }, uWidth: { value: 0.03 }, uSmoke: { value: 0 } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, toneMapped: false, ...NO_BLOOM_BLEND })
  const smoke = new ShaderMaterial({ vertexShader: RIBBON_VERTEX, fragmentShader: SMOKE_FRAGMENT, uniforms: { ...path(), uLen: { value: SMOKE_S }, uWidth: { value: 0.1 }, uSmoke: { value: 1 }, uLevel: { value: 1 } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...NO_BLOOM_BLEND })
  const spark = new ShaderMaterial({ vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT, uniforms: { ...path(), uPer: { value: budget.sparks }, uPx: { value: 600 } }, ...glow })
  const flash = new ShaderMaterial({ vertexShader: FLASH_VERTEX, fragmentShader: FLASH_FRAGMENT, uniforms: { ...path(), uRing: { value: budget.ring ? 1 : 0 }, uCalm: { value: 0 }, uMid: { value: linearRgb(FIREBALL_MID) } }, side: DoubleSide, ...glow })
  const debris = new ShaderMaterial({ vertexShader: DEBRIS_VERTEX, fragmentShader: DEBRIS_FRAGMENT, uniforms: { uNow: { value: 0 } }, side: DoubleSide, ...glow })
  // From the seat the cockpit is drawn over the world in its own units round the eye (lib/ships/look/cockpit.ts, the
  // depth cleared before it), so a missile leaving a drawn tube's mouth was hidden behind the launcher it left (owner,
  // 2026-12-28: "missiles still are behind the swarm pod from the cockpit perspective"). The same bodies drawn again
  // after the cockpit, near the launchers only, their depth in the cockpit's units: in front of a tube, over it; inside
  // it, hidden. uNearScale 0 (out of the seat) draws nothing.
  // A seat's missile leaving its tube is drawn by this pass alone, through the cockpit's matrix (owner, 2026-12-28:
  // "missiles are still behind the swarm pod tubes during launch from cockpit view"); both sides, as the left
  // launcher is the right one's mirror.
  const bodyNear = new ShaderMaterial({
    // With the cockpit's own things, which are drawn after everything solid (three.js draws its see-through list last,
    // and every cockpit material is in it): solid, but in that list, so its order puts it after its launcher.
    vertexShader: BODY_VERTEX, fragmentShader: BODY_FRAGMENT, defines: { NEAR_PASS: 1 }, side: DoubleSide, toneMapped: false, transparent: true, forceSinglePass: true, blending: NoBlending,
    uniforms: {
      ...body.uniforms, uNearScale: { value: 0 }, uNearReach: { value: 0 }, uSeatRig: { value: new Matrix4() }, uSeatMount: { value: new Vector3() }, uSeatAngles: { value: new Vector4() },
      uSeatTips: { value: Array.from({ length: TUBES }, () => new Vector4()) }, uSeatShape: { value: new Vector4(0.1, 0.4, 0, 0) },
    },
  })
  // Shared uniform objects: the clock and the paths set once a frame for all of them.
  for (const m of [trail, smoke, spark, flash]) for (const k of ['uPaths', 'uNow', 'uThin']) m.uniforms[k] = body.uniforms[k]

  const n = budget.pool
  const bodyG = instanced(dartGeometry(), n, { aSlot: { size: 1, data: slots(n) } })
  const trailG = instanced(ribbonGeometry(), n, { aSlot: { size: 1, data: slots(n) } })
  const quad = new PlaneGeometry(2, 2)
  const flashG = instanced(quad, n * 2, { aSlot: { size: 1, data: slots(n, 2) }, aKind: { size: 1, data: Float32Array.from({ length: n * 2 }, (_, i) => i % 2) }, aCleared: { size: 1, data: new Float32Array(n * 2) } })
  const sparkG = new BufferGeometry()
  const ids = Float32Array.from({ length: n * budget.sparks }, (_, i) => i)
  sparkG.setAttribute('position', new BufferAttribute(new Float32Array(ids.length * 3), 3))
  sparkG.setAttribute('aId', new BufferAttribute(ids, 1))
  const triangle = new BufferGeometry()
  const r = 1 / Math.sqrt(3)
  triangle.setAttribute('position', new BufferAttribute(Float32Array.from([0, 1, 2].flatMap((i) => { const a = Math.PI / 2 + (i * 2 * Math.PI) / 3; return [r * Math.cos(a), r * Math.sin(a), 0] })), 3))
  const D = budget.debris
  const debrisG = instanced(triangle, D, {
    aStart: { size: 4, data: new Float32Array(D * 4).fill(-1e6) }, aMotion: { size: 4, data: new Float32Array(D * 4) },
    aSpin: { size: 4, data: new Float32Array(D * 4) }, aColor: { size: 3, data: new Float32Array(D * 3) },
  })
  return { tex, body, bodyNear, trail, smoke, spark, flash, debris, bodyG, trailG, flashG, sparkG, debrisG, debrisNext: 0 }
}

/** Write a strike's broken blocks into the debris ring: a few triangles a block, each its own way (so a bigger roll, more blocks, more debris). */
function writeDebris(fx: Fx, blocks: ReadonlyArray<{ at: readonly number[]; id: number }>, t: number, per: number): void {
  const g = fx.debrisG
  const start = g.getAttribute('aStart') as InstancedBufferAttribute, motion = g.getAttribute('aMotion') as InstancedBufferAttribute
  const spin = g.getAttribute('aSpin') as InstancedBufferAttribute, color = g.getAttribute('aColor') as InstancedBufferAttribute
  const S = start.array as Float32Array, M = motion.array as Float32Array, P = spin.array as Float32Array, C = color.array as Float32Array
  const D = g.instanceCount
  const first = fx.debrisNext
  let wrote = 0
  for (const b of blocks) {
    const kind = blockKind(b.id)
    const [cr, cg, cb] = linearRgb(kind?.color ?? '#808080')
    for (let k = 0; k < per; k++) {
      const i = fx.debrisNext
      fx.debrisNext = (i + 1) % D
      wrote++
      S[i * 4] = b.at[0] + 0.2 + Math.random() * 0.6; S[i * 4 + 1] = b.at[1] + 0.2 + Math.random() * 0.6; S[i * 4 + 2] = b.at[2] + 0.2 + Math.random() * 0.6
      S[i * 4 + 3] = t + Math.random() * 0.03
      const x = Math.random() * 2 - 1, y = Math.random() * 1.4 - 0.2, z = Math.random() * 2 - 1, l = Math.hypot(x, y, z) || 1
      M[i * 4] = x / l; M[i * 4 + 1] = y / l; M[i * 4 + 2] = z / l; M[i * 4 + 3] = 3 + Math.random() * 5
      P[i * 4] = Math.random() - 0.5; P[i * 4 + 1] = Math.random() - 0.5; P[i * 4 + 2] = Math.random() - 0.5; P[i * 4 + 3] = (0.07 + Math.random() * 0.1) * IMPACT_GROW
      C[i * 3] = cr; C[i * 3 + 1] = cg; C[i * 3 + 2] = cb
    }
  }
  if (!wrote) return
  // Only the range written goes up (two when it wrapped round).
  for (const [attr, size] of [[start, 4], [motion, 4], [spin, 4], [color, 3]] as const) {
    attr.clearUpdateRanges()
    if (first + wrote <= D) attr.addUpdateRange(first * size, wrote * size)
    else { attr.addUpdateRange(first * size, (D - first) * size); attr.addUpdateRange(0, (first + wrote - D) * size) }
    attr.needsUpdate = true
  }
}

export function SwarmFx({ axes }: { axes: ViewAxes }): JSX.Element {
  const reduced = useReducedMotion()
  const budget = useMemo(() => swarmBudget(), [])
  const fx = useMemo(() => { setPoolSize(budget.pool); return makeFx(budget) }, [budget])
  const frame = useRef<Group>(null)
  const near = useRef<Mesh>(null)
  const { gl, camera } = useThree()
  const seen = useRef({ paths: -1, impacts: 0, until: -Infinity, compiled: false, slow: 0, lastAt: 0, anchor: null as unknown, scale: NaN, origin: null as unknown, place: undefined as LauncherPlace | null | undefined, shape: null as TubeMissileShape | null })
  const m = useRef(new Matrix4())

  // Compile every material the first time the pod's slot is chosen, so the first barrage never waits on a shader.
  useEffect(() => {
    const compile = (): void => {
      const f = frame.current
      if (seen.current.compiled || !f) return
      seen.current.compiled = true
      const was = f.visible
      f.visible = true
      // Twice: for the canvas, and with a render target bound, as the world's composer draws the scene (its programs
      // differ: no tone mapping, linear output), so the first launch compiles nothing either way (review of #1301, M2).
      const prev = gl.getRenderTarget()
      const rt = new WebGLRenderTarget(1, 1)
      try {
        gl.compile(f, camera)
        gl.setRenderTarget(rt)
        gl.compile(f, camera)
      } catch { /* compiled on first draw instead */ } finally {
        gl.setRenderTarget(prev)
        rt.dispose()
        f.visible = was
      }
    }
    if (podInHand()) compile()
    return useTerrain.subscribe((t, prev) => { if (t.inventory !== prev.inventory && podInHand(t.inventory)) compile() })
  }, [gl, camera])

  // The numbers, for the preview's measurements only (the grant is never on in production).
  useEffect(() => { if (swarmGranted()) exposeSwarmPerf() }, [])

  useEffect(() => () => {
    fx.tex.dispose()
    for (const mat of [fx.body, fx.bodyNear, fx.trail, fx.smoke, fx.spark, fx.flash, fx.debris]) mat.dispose()
    for (const g of [fx.bodyG, fx.trailG, fx.flashG, fx.sparkG, fx.debrisG]) g.dispose()
  }, [fx])

  // Drawn mirrored (the game's axes are: cell Z outward), the launch frame's R is the screen's left
  // (lib/ships/brawler/launch.ts hand): known from the axes alone, before anything flies.
  const hand = useMemo((): 1 | -1 => {
    const cols = [new Vector3(), new Vector3(), new Vector3()]
    ;[axes.right, axes.up, axes.out].forEach((a, i) => cols[a.axis === 'x' ? 0 : a.axis === 'y' ? 1 : 2].setComponent(i, a.dir))
    return new Matrix4().makeBasis(cols[0], cols[1], cols[2]).determinant() < 0 ? -1 : 1
  }, [axes])
  useFrame(() => {
    brawlerSeat.hand = hand
    const t0 = performance.now()
    const f = frame.current
    if (!f) return
    const sn = seen.current
    const now = swarmClock(t0)
    // A launch: the texture goes up again, and how long anything is drawn for.
    if (swarmPool.version !== sn.paths) {
      sn.paths = swarmPool.version
      fx.tex.needsUpdate = true
      // Each slot's blocks cleared on its impact flash (the odd instances): a few floats, no draw call.
      const ra = fx.flashG.getAttribute('aCleared') as InstancedBufferAttribute
      const RA = ra.array as Float32Array
      for (let i = 0; i < budget.pool; i++) RA[i * 2 + 1] = swarmPool.cleared[i]
      ra.needsUpdate = true
      for (let i = 0; i < swarmPool.size; i++) {
        const end = swarmPool.paths[i * PATH_FLOATS + 3] + swarmPool.paths[i * PATH_FLOATS + 7] + Math.max(DASH_WAIT_S, swarmPool.paths[i * PATH_FLOATS + 23]) + AFTER_S
        if (end > sn.until) sn.until = end
      }
    }
    // An impact: its debris written once.
    if (swarmImpacts.version !== sn.impacts) {
      sn.impacts = swarmImpacts.version
      const per = Math.max(1, Math.round(budget.perBlock * (reduced ? 0.34 : 1) * (swarmPerf.protecting ? 0.5 : 1)))
      for (const i of swarmImpacts.list) if (i.t > now - 0.1 && i.blocks.length) writeDebris(fx, i.blocks, i.t, per)
      swarmImpacts.list.length = 0
      if (now + DEBRIS_S > sn.until) sn.until = now + DEBRIS_S
    }
    const s = terrainSession
    const zoom = drawnScale()
    const on = now < sn.until && !!s && s.plane === useCyberspace.getState().plane && zoom <= MAX_SCALE
    f.visible = on
    if (!on || !s) { sn.slow = 0; return }
    // The field's frame, made again only when what it hangs on moved.
    const anchor = drawnAnchor()
    if (anchor !== sn.anchor || zoom !== sn.scale || s.world.origin !== sn.origin) {
      sn.anchor = anchor; sn.scale = zoom; sn.origin = s.world.origin
      fieldMatrix(s, axes, zoom, m.current)
      f.matrix.copy(m.current)
      f.matrixWorldNeedsUpdate = true
    }
    const u = fx.body.uniforms
    u.uNow.value = now
    fx.debris.uniforms.uNow.value = now
    u.uRoll.value = reduced ? 0 : 1
    // The seat's near pass: in a seat that launches, while its cockpit is drawn (not from behind the ship).
    const nu = fx.bodyNear.uniforms
    const seat = useShip.getState().seated
    const k = seat && seat.id === BRAWLER.id && !shipDrive.outsideAim && !useFollowView.getState().outside ? BRAWLER_SCALE * f.matrix.getMaxScaleOnAxis() : 0
    nu.uNearScale.value = k > 0 ? 1 / k : 0
    nu.uNearReach.value = NEAR_SHIP_UNITS * BRAWLER_SCALE
    // A seat's leaving missile, through the cockpit's own matrix (the very object it draws with) and the launchers' places.
    const shape = k > 0 && brawlerSeat.rig ? tubeMissileShape() : null
    u.uSeatOn.value = shape ? 1 : 0
    if (near.current) near.current.renderOrder = brawlerSeat.order ?? COCKPIT_ORDER + 1000
    if (shape && brawlerSeat.rig) {
      nu.uSeatRig.value = brawlerSeat.rig
      if (sn.place !== brawlerSeat.place) {
        sn.place = brawlerSeat.place
        ;(nu.uSeatMount.value as Vector3).set(...launcherMount(brawlerSeat.place))
        const rest = launcherAngles(brawlerSeat.place, 0), out = launcherAngles(brawlerSeat.place, 1), r = Math.PI / 180
        ;(nu.uSeatAngles.value as Vector4).set(rest[0] * r, rest[1] * r, out[0] * r, out[1] * r)
      }
      if (sn.shape !== shape) {
        sn.shape = shape
        const tips = nu.uSeatTips.value as Vector4[]
        for (let i = 0; i < TUBES; i++) tips[i].set(shape.tips[4 * i], shape.tips[4 * i + 1], shape.tips[4 * i + 2], shape.tips[4 * i + 3])
        ;(nu.uSeatShape.value as Vector4).set(shape.radius, shape.length, shape.rake[0], shape.rake[1])
      }
    }
    fx.flash.uniforms.uCalm.value = reduced ? 1 : 0
    fx.flash.uniforms.uRing.value = budget.ring && !reduced ? 1 : 0
    fx.spark.uniforms.uPx.value = gl.domElement.height * 0.9
    // Self-protection: a second of slow frames while firing halves the smoke, the sparks and the debris until it ends.
    const dt = sn.lastAt ? t0 - sn.lastAt : 16
    sn.lastAt = t0
    const firing = useSwarm.getState().phase === 'firing'
    sn.slow = firing && dt > PROTECT_MS ? sn.slow + dt : firing ? Math.max(0, sn.slow - dt) : 0
    if (sn.slow > 1000) swarmPerf.protecting = true
    if (!firing && swarmPerf.protecting && now > sn.until - AFTER_S) swarmPerf.protecting = false
    u.uThin.value = swarmPerf.protecting ? 1 : 0
    const ms = performance.now() - t0
    swarmPerf.programs = gl.info?.programs?.length ?? 0
    // A dev server's probes name the programs (never in a production build).
    if (import.meta.env.DEV) (swarmPerf as { renderer?: unknown }).renderer = gl
    swarmPerf.frames++
    swarmPerf.jsMs += ms
    if (ms > swarmPerf.maxMs) swarmPerf.maxMs = ms
  })

  return (
    <group ref={frame} matrixAutoUpdate={false} visible={false} name="swarm-fx">
      <mesh geometry={fx.trailG} material={fx.smoke} frustumCulled={false} renderOrder={3} />
      <mesh geometry={fx.bodyG} material={fx.body} frustumCulled={false} />
      <mesh ref={near} geometry={fx.bodyG} material={fx.bodyNear} frustumCulled={false} renderOrder={COCKPIT_ORDER + 1000} />
      <mesh geometry={fx.trailG} material={fx.trail} frustumCulled={false} renderOrder={4} />
      {!reduced && <points geometry={fx.sparkG} material={fx.spark} frustumCulled={false} renderOrder={5} />}
      <mesh geometry={fx.flashG} material={fx.flash} frustumCulled={false} renderOrder={6} />
      <mesh geometry={fx.debrisG} material={fx.debris} frustumCulled={false} renderOrder={5} />
    </group>
  )
}

// For the preview's numbers (scripts and the owner's console): only where the grant can be on.
export function exposeSwarmPerf(): void {
  if (typeof window !== 'undefined') (window as unknown as { __swarmPerf?: typeof swarmPerf }).__swarmPerf = swarmPerf
}

