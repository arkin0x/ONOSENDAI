/**
 * spriteLights.ts - how sprites are drawn (DECK-0011 §6 and §10): every light
 * a glowing point with a soft halo, added into a small buffer and laid over
 * the scene, as the nebula's puffs are (scene/nebulaDraw.ts). No meshes, no
 * textures, no shadows: one instanced quad for every light on screen, one
 * draw into the buffer, one composite.
 *
 * The look is the ember (arkinox, 2026-12-19: "I like the ember look with the
 * trails of the firefly if it doesnt hurt perf"): a tight bright core in a
 * wide soft halo, so a swarm reads as a cluster of stars. A light that moves
 * fast leaves a short comet tail; a sprite drawn as one glow is drawn out
 * into a streak along its way.
 *
 * Where the browser cannot draw into a float buffer (composerBufferType: older
 * iPads), there is no buffer: the lights are drawn straight into the frame,
 * over the page's own colour laid under them (an 8-bit frame cannot hold the
 * nebula's bloom-blind alpha; SPRITE_FLOOR does what the nebula's floor does).
 *
 * No React and no store here.
 */

import {
  Color,
  CustomBlending,
  MaxEquation,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  OneFactor,
  PlaneGeometry,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Fog,
  type Mesh,
  type TextureDataType,
  type WebGLRenderer,
} from 'three'
import { BLOOM_BLIND_ALPHA, pageFloor } from '../nebulaDraw'
import { nebulaColour } from '../nebulaPuffs'
import { MARK_ORDER } from '../shardFaces'

/** The three.js layer the lights are on: drawn into the sprite buffer only (the nebula's is 7). */
export const SPRITE_LAYER = 9
/** When the buffer is drawn: after the camera is posed, beside the nebula's (0.97), before the composer at 1. */
export const SPRITE_PRIORITY = 0.98
/** The composite's place: after every opaque thing, with the marks, so the depth they wrote hides a light behind them. */
export const SPRITE_ORDER = MARK_ORDER - 0.2
/** The buffer is the view's size over this on each side. */
export const SPRITE_DIV = 2
/** The budget (§10): sprites and lights drawn at once. */
export const MAX_SPRITES = 48
export const MAX_LIGHTS = 256
/**
 * Room past the budget for what is going out: a sprite the budget has swapped for another fades out as the other
 * fades in, and a sprite changing between a flock and one glow is drawn as both while it does (spriteField FADE_S).
 */
export const FADE_ROOM = 96
/** Instances kept: every light, one glow for each sprite drawn as one, and the room for fades. */
export const MAX_INSTANCES = MAX_LIGHTS + MAX_SPRITES + FADE_ROOM

/** A light's halo: its radius in rho, and the least and most it may be in cells (a homebody's light is never a speck, a legend's never a wash). */
export const HALO = 0.42
export const HALO_MIN = 0.3
export const HALO_MAX = 1.6
/** A sprite drawn as one glow: as wide as its body, within these, in cells; and twice a light's brightness. */
export const GLOW_MIN = 0.8
export const GLOW_MAX = 2.4
export const GLOW_LIGHT = 2

/**
 * The comet tail of a fast light. A light's tail end follows it with this time constant, so it trails by its speed
 * times this; the tail shows only once it trails by TAIL_FROM of the light's radius and is whole at TAIL_FULL, so a
 * flock at rest, or stirring slowly, has none. Never longer than TAIL_MAX radii, and never more than MAX_TAILS of them.
 */
export const TAIL_S = 0.6
export const TAIL_FROM = 0.9
export const TAIL_FULL = 1.8
export const TAIL_MAX = 5
/**
 * The most lights drawn with a tail at once, the nearest and largest first: a tail is up to three and a half times its
 * light's pixels, and with every one of 256 lights in transit that was a measurable share of a frame. A sprite in
 * transit is rare, and a swarm of 21 fits.
 */
export const MAX_TAILS = 24
/** A one-glow sprite's streak: the way it came over at most this long, and never longer than STREAK_MAX radii. */
export const STREAK_S = 0.6
export const STREAK_MAX = 9

/**
 * Up close (arkinox, 2026-12-19: "when you get really close to a sprite, they kinda fade away and disappear instead
 * of feeling like its close to you"). A light grows as you come to it, as anything does, until its halo is
 * SOFT_KNEE_SHARE of the view's size (the root of its width times its height) in radius; nearer than that it keeps
 * growing, but slower (softSize: the SOFT_POWER of how far past the knee it is, to SPREAD_MAX times the knee at
 * most), and what grows is the halo, thinner as it spreads (HALO_THIN), round a core that stays tight (CORE_TIGHT)
 * and brightens (CORE_LIFT, to CORE_LIFT_MAX). So a swarm beside the camera is stars in a wide soft glow, its lights
 * apart, never a wall of flat discs, and never dimmer for being near.
 *
 * Only at the eye itself does a light go out, over PASS_FADE cells of depth: the camera passing through a sprite
 * sees its halo open wide and soft, then it is behind you. (It was a hard cap at the knee and a fade from 0.6 cells
 * out, which read as the sprite shrinking away as you reached it.)
 */
export const SOFT_KNEE_SHARE = 0.018
export const SOFT_POWER = 0.7
export const SPREAD_MAX = 10
export const HALO_THIN = 0.5
export const CORE_TIGHT = 0.6
export const CORE_LIFT = 0.25
export const CORE_LIFT_MAX = 2
export const PASS_FADE: readonly [number, number] = [0.06, 0.3]
/**
 * Far off, a light's core is never narrower than this many pixels of the buffer (its width, as coreAt's): the core
 * is a ninth of its halo across, so a light a few chunks away had a core a fraction of a texel wide, which a buffer
 * of half the view's size mostly missed, and the swarm was not there to see (arkinox, 2026-12-19: "be seen from a
 * few chunks away"). Wider than it would be, never dimmer: a far light is a small clear point.
 */
export const CORE_MIN_PX = 0.75
/** ... and never wider than this share of its halo's radius. */
export const CORE_MOST = 0.5

/** A core's width as a share of its halo's radius, for a halo `radiusPx` pixels of the buffer in radius and a spread (the shaders'). */
export function coreWidth(radiusPx: number, spread = 1): number {
  return Math.min(CORE_MOST, Math.max(coreAt(spread).width, CORE_MIN_PX / Math.max(radiusPx, 1e-3)))
}

/** How a light is sized on screen: `spread` is its radius over the knee's (1 at and below it), `radius` in pixels. */
export function softSize(px: number, kneePx: number): { radius: number; spread: number } {
  const over = Math.max(1, px / kneePx)
  const spread = Math.min(over ** SOFT_POWER, SPREAD_MAX)
  return { radius: (px * spread) / over, spread }
}

/** A light's core for a spread: how much brighter, and its width as a share of the halo's radius (the fragment shader's). */
export function coreAt(spread: number): { lift: number; width: number } {
  const s = Math.max(1, spread)
  return { lift: Math.min(CORE_LIFT_MAX, 1 + CORE_LIFT * (s - 1)), width: Math.sqrt(0.012 * s ** -CORE_TIGHT) }
}

/** A halo's light at its middle for a spread, as a share of an unspread one's. */
export function haloAt(spread: number): number {
  return Math.max(1, spread) ** -HALO_THIN
}

/** How much of a light shows at a depth in cells from the eye: all of it but at the eye itself. */
export function passFade(depth: number): number {
  const t = Math.min(1, Math.max(0, (depth - PASS_FADE[0]) / (PASS_FADE[1] - PASS_FADE[0])))
  return t * t * (3 - 2 * t)
}

/** Under this the composite draws nothing: one step of an 8-bit screen, so the halo has no edge to see (0.003 showed one on a phone over black). */
export const COMPOSITE_FLOOR = 0.0003
/** Only a light's core is marked for the bloom: this alpha, where the composite is at least BLOOM_FROM. */
export const BLOOM_MARK = 0.004
export const BLOOM_FROM = 0.45
/**
 * The most light a texel of the buffer may hold and still be laid over the scene. A texel that is not a number, or
 * past this, is not drawn at all (COMPOSITE_FRAGMENT): one such texel laid over the scene goes through the bloom's
 * three levels and comes out as black squares a hundred pixels wide, cut out of the nebula (arkinox, 2026-12-19:
 * "black squares punched out of the nebulas for just a frame"). 256 lights at their brightest are far under it.
 */
export const LIGHT_MOST = 4096

/**
 * A crowded swarm's halos: each light's halo is this share of a lone light's, so the lights of a swarm of 21 that
 * gather in one place add to a glow round a cluster of stars, not to a flat disc. Its core is never dimmed.
 */
export function haloShare(lights: number): number {
  return 1 / Math.sqrt(Math.max(1, lights / 3))
}

/** Floats per instance: head xyz, tail xyz + light, colour rgb + radius, halo share + kind. */
export const STRIDE_HEAD = 3
export const STRIDE_TAIL = 4
export const STRIDE_LOOK = 4
export const STRIDE_SEED = 2
/** aSeed's second float: a light of a flock, a sprite as one glow, or a sprite drawn as a body (bodyMeshes.ts), its tap point only and never drawn here. */
export const KIND_LIGHT = 0
export const KIND_GLOW = 1
export const KIND_TAP = 2

/** A cool white, linear, for pale sprites; `hue` leans it from cyan-white to violet-white. */
export const PALE_A: readonly [number, number, number] = [0.6, 0.88, 1.0]
export const PALE_B: readonly [number, number, number] = [0.84, 0.82, 1.0]
/** Dimmer than its channels say: white carries three channels of light where a nebula's hue carries about one. */
export const PALE_LIGHT = 0.3
/** How far `hue` moves a blue or red sprite along the nebula's ramp: this much of a tier either way. */
export const HUE_TIERS = 0.45

/** The nebula tier a blue or red sprite's colour is read at: habitat hardness 5 is tier 1 ... 8 is tier 4, the core, moved by `hue` (0 to 255; 128 is none). */
export function spriteTier(hardness: number, hue: number): number {
  return Math.min(4, Math.max(1, hardness - 4 + ((hue - 128) / 128) * HUE_TIERS))
}

/**
 * A sprite's colour, linear (§6): blue (-1) and red (1) take the nebula's own colour at the tier of their habitat
 * hardness (nebulaColour), and `hue` picks a shade within the side, up to HUE_TIERS of a tier either way along the
 * nebula's own ramp. Pale (0) is a cool white, dimmed.
 */
export function spriteColour(side: -1 | 0 | 1, hardness: number, hue: number): [number, number, number] {
  if (side === 0) {
    const h = hue / 255
    return [0, 1, 2].map((i) => (PALE_A[i] + (PALE_B[i] - PALE_A[i]) * h) * PALE_LIGHT) as [number, number, number]
  }
  return nebulaColour(spriteTier(hardness, hue), side)
}

/** A light's halo radius in cells, for a body radius in cells. */
export function haloRadius(rhoCells: number): number {
  return Math.min(HALO_MAX, Math.max(HALO_MIN, rhoCells * HALO))
}

/** A one-glow sprite's radius in cells, for a body radius in cells. */
export function glowRadius(rhoCells: number): number {
  return Math.min(GLOW_MAX, Math.max(GLOW_MIN, rhoCells))
}

export const SPRITE_VERTEX = /* glsl */ `
  attribute vec3 aHead;
  attribute vec4 aTail;
  attribute vec4 aLook;
  attribute vec2 aSeed;
  uniform vec2 uFog;
  uniform float uHalfHeight;
  uniform float uMinPx;
  uniform float uKneePx;
  uniform float uCorePx;
  varying vec2 vCorner;
  varying float vLength;
  varying vec3 vColour;
  varying float vInvDepth;
  varying float vKind;
  varying float vHalo;
  varying float vTight;
  varying float vThin;
  varying float vLift;
  varying float vCore;

  void main() {
    vec4 mv = modelViewMatrix * vec4(aHead, 1.0);
    vec4 mt = modelViewMatrix * vec4(aTail.xyz, 1.0);
    float depth = max(-mv.z, 0.05);
    float radius = aLook.a;
    float light = aTail.w;
    float kind = aSeed.y;

    // Never under a few texels of the buffer: a far light is a point, a little dimmer, not a flicker between texels.
    float px = radius * projectionMatrix[1][1] / depth * uHalfHeight;
    float grow = max(1.0, uMinPx / max(px, 1e-4));
    radius *= grow;
    light /= sqrt(grow);
    // Up close it keeps growing, slower past the knee (softSize): the halo spreads, the core stays tight.
    float over = max(1.0, px / max(uKneePx, 1e-3));
    float spread = min(pow(over, ${SOFT_POWER.toFixed(2)}), ${SPREAD_MAX.toFixed(1)});
    radius *= spread / over;
    // The least a core may be across, as a share of this halo (CORE_MIN_PX), squared for the fragment's bell.
    float shownPx = max(px * grow * spread / over, 1e-3);
    float least = min(uCorePx / shownPx, ${CORE_MOST.toFixed(2)});
    vCore = least * least;
    // Out only at the eye itself, as the camera passes through.
    light *= smoothstep(${PASS_FADE[0].toFixed(2)}, ${PASS_FADE[1].toFixed(2)}, depth);

    // The scene's fog, by straight-line distance: darker, never another colour.
    light *= 1.0 - smoothstep(uFog.x, uFog.y, length(mv.xyz));

    // A tail or a streak: the quad runs from the head back to the tail end on the screen.
    vec2 back = mt.xy - mv.xy;
    float len = length(back);
    float l = min(len / max(radius, 1e-5), kind > 0.5 ? ${STREAK_MAX.toFixed(1)} : ${TAIL_MAX.toFixed(1)});
    vec2 axis = len > 1e-5 ? back / len : vec2(1.0, 0.0);
    vec2 perp = vec2(-axis.y, axis.x);
    float along = position.x < 0.0 ? position.x : position.x + l;
    if (light < 0.004 || mv.z > -0.05 || kind > 1.5) radius = 0.0;
    mv.xy += (axis * along + perp * position.y) * radius;

    vCorner = vec2(along, position.y);
    vLength = l;
    vColour = aLook.rgb * light;
    vInvDepth = 1.0 / depth;
    vKind = kind;
    vHalo = aSeed.x;
    // Up close (softSize): the core tighter in its wider halo and brighter, the halo thinner as it spreads. The same
    // for every texel of a light, so worked out here, once a corner.
    vTight = pow(spread, -${CORE_TIGHT.toFixed(1)});
    vThin = pow(spread, -${HALO_THIN.toFixed(1)});
    vLift = min(${CORE_LIFT_MAX.toFixed(1)}, 1.0 + ${CORE_LIFT.toFixed(2)} * (spread - 1.0));
    gl_Position = projectionMatrix * mv;
  }
`

export const SPRITE_FRAGMENT = /* glsl */ `
  uniform float uDirect;
  uniform float uScale;
  #ifdef SPRITE_FLOOR
  uniform vec3 uFloor;
  uniform vec3 uFloorEdge;
  uniform vec2 uResolution;
  #endif
  varying vec2 vCorner;
  varying float vLength;
  varying vec3 vColour;
  varying float vInvDepth;
  varying float vKind;
  varying float vHalo;
  varying float vTight;
  varying float vThin;
  varying float vLift;
  varying float vCore;

  vec3 toSrgb(vec3 v) { return mix(v * 12.92, 1.055 * pow(max(v, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }
  vec3 toLinear(vec3 v) { return mix(v / 12.92, pow((max(v, vec3(0.0)) + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }

  void main() {
    // From the head, and from the line back to the tail end.
    float dh = length(vCorner);
    float cx = clamp(vCorner.x, 0.0, vLength);
    float dl = length(vec2(vCorner.x - cx, vCorner.y));
    // How far back along the tail, 0 to 1 and never a hair past it: a division need not be exact (a GPU may give
    // x / x a little over 1), and what is left of the tail is raised to a power below, which has no answer under 0.
    float t = clamp(cx / max(vLength, 1e-4), 0.0, 1.0);
    float left = max(1.0 - t, 0.0);
    float edge = max(0.0, 1.0 - dl);
    if (edge <= 0.0) discard;
    float round = max(0.0, 1.0 - dh);
    // Up close, from the vertex shader: the core's tightness, the halo's thinness, the core's lift.
    float tight = vTight;
    float thin = vThin;
    float lift = vLift;

    float core = 0.0;   // lifted toward white
    float body = 0.0;   // the light's own colour
    if (vKind > 0.5) {
      // A sprite as one glow, drawn out along its way.
      float fade = left * left;
      core = exp(-dh * dh / max(0.018 * tight, vCore)) * lift;
      body = exp(-dl * dl / 0.03) * fade * 1.4 * edge * thin + exp(-dh * 5.0) * 0.7 * round * thin;
    } else {
      // Ember: a tight core in a wide soft halo. The halo falls off as a glow does on a screen: steeply from the
      // core, then a long faint tail (a bell curve in linear light shows as a flat disc once the screen's curve is on it).
      core = exp(-dh * dh / max(0.012 * tight, vCore)) * lift;
      body = core * 0.6 + exp(-dh * 4.2) * 0.8 * round * vHalo * thin;
      // A fast light's comet tail: thin, thinning back, and none at all until the light outruns its own halo.
      float gate = smoothstep(${TAIL_FROM.toFixed(2)}, ${TAIL_FULL.toFixed(2)}, vLength);
      body += exp(-dl * dl / (0.012 * tight)) * left * sqrt(left) * 0.5 * gate * edge;
    }

    vec3 lit = (vColour * body + mix(vColour, vec3(max(vColour.r, max(vColour.g, vColour.b))), 0.3) * core) * uScale;
    // Light is never under nothing, and never without limit: whatever a driver makes of the sums above.
    lit = clamp(lit, vec3(0.0), vec3(64.0));
    float m = max(lit.r, max(lit.g, lit.b));
    #ifdef SPRITE_FLOOR
    // An 8-bit frame cannot hold the bloom-blind alpha: a halo's texel leaves it tagged and so opaque (worldBloom
    // OpaqueTagged), and over the empty background that is the halo's faint light in place of the page behind the
    // canvas, a dark disc round every light. So first, under the lights, the page's own colour is laid wherever a
    // light will fall, by the larger of the two (MaxEquation), never added: over the nebula, which has lifted its
    // own texels the same way (nebulaPuffs COMPOSITE_FRAGMENT uFloor), it changes nothing.
    if (m < 1e-5) discard;
    vec3 floorAt = uFloor;
    if (any(notEqual(uFloor, uFloorEdge))) {
      vec2 mid = uResolution * 0.5;
      float f = clamp(length(gl_FragCoord.xy - mid) / max(length(mid), 1.0), 0.0, 1.0);
      floorAt = toLinear(mix(toSrgb(uFloor), toSrgb(uFloorEdge), f));
    }
    gl_FragColor = vec4(floorAt, 0.0);
    #else
    // In the buffer the alpha carries the light's depth (its light over its depth), as the nebula's; drawn straight
    // into the frame it is the nebula's bloom-blind alpha, and the bloom's mark on the core alone.
    gl_FragColor = vec4(lit, uDirect > 0.5
      ? ${BLOOM_BLIND_ALPHA} + ${BLOOM_MARK} * step(${BLOOM_FROM.toFixed(2)}, m)
      : (lit.r + lit.g + lit.b) * vInvDepth);
    #endif
  }
`

const COMPOSITE_VERTEX = /* glsl */ `
  varying vec4 vProj;
  void main() {
    vProj = vec4(projectionMatrix[2][2], projectionMatrix[3][2], projectionMatrix[2][3], projectionMatrix[3][3]);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

export const COMPOSITE_FRAGMENT = /* glsl */ `
  uniform sampler2D uSprites;
  uniform vec2 uResolution;
  uniform float uExposure;
  uniform float uLevel;
  uniform float uOn;
  varying vec4 vProj;
  // Not a number, or without end: read from the bits (every exponent bit set), which no compiler may reason away.
  // A comparison written to fail for such a value can be folded to "always passes" by a compiler that takes it that
  // floats are always numbers (ANGLE over D3D does), and isnan with it.
  bool unsound(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
  void main() {
    if (uOn < 0.5) discard;
    vec4 c = texture2D(uSprites, gl_FragCoord.xy / uResolution);
    float m = max(c.r, max(c.g, c.b));
    // Drawn only where the buffer holds light, and a number: a texel that is not one never reaches the scene or
    // its bloom (LIGHT_MOST). Each channel by its bits, since the larger of a number and none may be the number.
    if (unsound(c.r) || unsound(c.g) || unsound(c.b) || unsound(c.a)) discard;
    if (m < ${COMPOSITE_FLOOR} || m >= ${LIGHT_MOST.toFixed(1)} || c.a <= 0.0 || c.a >= 1e6) discard;
    // The lights' own depth, their light over their depth: what stands in front of them hides them.
    float depth = (c.r + c.g + c.b) / c.a;
    float z = -vProj.x * depth + vProj.y;
    float w = -vProj.z * depth + vProj.w;
    gl_FragDepth = clamp((z / w) * 0.5 + 0.5, 0.0, 1.0);
    // A shoulder on the brightest channel, all three scaled alike: lights that overlap keep their hue, never clip white.
    vec3 shown = c.rgb * ((1.0 - exp(-m * uExposure)) / max(m, 1e-4)) * uLevel;
    // Only a light's core is marked for the bloom. A mark over the whole halo would also mark the nebula under it (the
    // cloud is laid bloom-blind, worldBloom.tsx), and the bloom then lifts the cloud into a flat disc with a hard rim
    // round every light. The halo is the shader's own, so it needs none.
    // The halo still writes the nebula's own bloom-blind alpha, never none: with none at all, a faint texel over the
    // empty background reads as a shard face's tag and leaves opaque, a black patch over the page's sky inside a nebula.
    gl_FragColor = vec4(shown, ${BLOOM_BLIND_ALPHA} + ${BLOOM_MARK} * step(${BLOOM_FROM.toFixed(2)}, m));
  }
`

/** The instanced quad every light is drawn with: MAX_INSTANCES of them, written each frame. */
export function spriteGeometry(): InstancedBufferGeometry {
  const quad = new PlaneGeometry(2, 2)
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', quad.getAttribute('position'))
  g.setIndex(quad.getIndex())
  const attr = (name: string, stride: number): void => {
    const a = new InstancedBufferAttribute(new Float32Array(MAX_INSTANCES * stride), stride)
    a.setUsage(DynamicDrawUsage)
    g.setAttribute(name, a)
  }
  attr('aHead', STRIDE_HEAD)
  attr('aTail', STRIDE_TAIL)
  attr('aLook', STRIDE_LOOK)
  attr('aSeed', STRIDE_SEED)
  g.instanceCount = 0
  return g
}

const additive = { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor } as const

export function spriteMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: SPRITE_VERTEX,
    fragmentShader: SPRITE_FRAGMENT,
    uniforms: {
      uFog: { value: new Vector2(1e9, 2e9) },
      uHalfHeight: { value: 200 },
      uMinPx: { value: 1.6 },
      uKneePx: { value: 30 },
      uCorePx: { value: CORE_MIN_PX },
      uDirect: { value: 0 },
      uScale: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
    transparent: true,
    ...additive,
    // The lights never rest, so their uniforms do not count as the view moving (lib/frameGate).
    userData: { ambient: true },
  })
}

export interface SpriteRig {
  /** No buffer: the lights are drawn straight into the frame. */
  direct: boolean
  /** With no buffer in an 8-bit frame: the page's colour laid under the lights (SPRITE_FRAGMENT SPRITE_FLOOR). Null otherwise. */
  floor: ShaderMaterial | null
  /** The buffer's type: half-float. */
  type: TextureDataType
  target: WebGLRenderTarget | null
  lights: ShaderMaterial
  composite: ShaderMaterial
  size: Vector2
  /** The buffer's width the size uniforms were last set for. */
  sized: number
  clear: Color
  /** The camera the buffer was last drawn from: the composite shows in its view and no other (a portal's camera sees nothing of it). */
  drawnFor: Camera | null
}

/** Whether the lights must be drawn straight into the frame: where the browser cannot draw into a float buffer (scene/composerBudget.ts composerBufferType). */
export function spritesDirect(type: TextureDataType): boolean {
  return type === UnsignedByteType
}

/** `type`: the buffer's (composerBufferType). 8-bit cannot carry the lights' sum or their depth, so there is none then. */
export function newSpriteRig(type: TextureDataType, direct: boolean = spritesDirect(type)): SpriteRig {
  const lights = spriteMaterial()
  if (direct) {
    lights.uniforms.uDirect.value = 1
    // No shoulder to tame lights that overlap, so a little under: an 8-bit frame clips.
    lights.uniforms.uScale.value = 0.8
    // The frame is twice the buffer's size each way.
    lights.uniforms.uCorePx.value = CORE_MIN_PX * SPRITE_DIV
    lights.depthTest = true
  }
  const composite = new ShaderMaterial({
    vertexShader: COMPOSITE_VERTEX,
    fragmentShader: COMPOSITE_FRAGMENT,
    uniforms: {
      uSprites: { value: null },
      uResolution: { value: new Vector2(1, 1) },
      uExposure: { value: 1.0 },
      uLevel: { value: 1.0 },
      uOn: { value: 0 },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    ...additive,
    userData: { ambient: true },
  })
  let floor: ShaderMaterial | null = null
  if (direct && type === UnsignedByteType) {
    floor = spriteMaterial()
    floor.defines = { SPRITE_FLOOR: 1 }
    floor.uniforms.uDirect.value = 1
    floor.uniforms.uScale.value = lights.uniforms.uScale.value
    floor.uniforms.uCorePx.value = lights.uniforms.uCorePx.value
    floor.uniforms.uFloor = { value: pageFloor.mid.clone() }
    floor.uniforms.uFloorEdge = { value: pageFloor.edge.clone() }
    floor.uniforms.uResolution = { value: new Vector2(1, 1) }
    floor.depthTest = true
    floor.blendEquation = MaxEquation
  }
  return { direct, floor, type, target: null, lights, composite, size: new Vector2(), sized: 0, clear: new Color(), drawnFor: null }
}

export function disposeSpriteRig(rig: SpriteRig): void {
  rig.target?.dispose()
  rig.target = null
  rig.lights.dispose()
  rig.floor?.dispose()
  rig.composite.dispose()
  rig.drawnFor = null
}

type Renderer = Pick<WebGLRenderer, 'getDrawingBufferSize' | 'getRenderTarget' | 'setRenderTarget' | 'getClearColor' | 'getClearAlpha' | 'setClearColor' | 'clear' | 'render' | 'autoClear'>

/**
 * One frame: `count` lights added into the sprite buffer from `camera`, or, with no buffer, shown to the main pass.
 * With none to draw, nothing is drawn and the composite is hidden. Leaves the renderer as it found it; makes nothing
 * after the first frame but a buffer of a new size.
 */
export function drawSpriteBuffer(rig: SpriteRig, gl: Renderer, camera: Camera, lights: Mesh, composite: Mesh, count: number, fog: Pick<Fog, 'near' | 'far'> | null, floor?: Mesh | null): void {
  const show = count > 0
  if (lights.material !== rig.lights) lights.material = rig.lights
  if (floor) {
    const on = show && rig.floor !== null
    if (floor.visible !== on) floor.visible = on
    if (rig.floor && floor.material !== rig.floor) floor.material = rig.floor
  }
  if (rig.direct) {
    // Straight into the frame: the main pass draws the lights with everything else, behind what stands in front.
    if (composite.visible) composite.visible = false
    if (lights.layers.mask !== 1) lights.layers.set(0)
    if (lights.visible !== show) lights.visible = show
    if (!show) return
  } else {
    if (lights.layers.mask !== 1 << SPRITE_LAYER) lights.layers.set(SPRITE_LAYER)
    if (composite.material !== rig.composite) composite.material = rig.composite
    if (composite.visible !== show) composite.visible = show
    if (!show) { rig.drawnFor = null; return }
  }
  const lu = rig.lights.uniforms
  const fv = lu.uFog.value as Vector2
  fv.x = fog ? fog.near : 1e9
  fv.y = fog ? Math.max(fog.far, fog.near + 1e-3) : 2e9
  gl.getDrawingBufferSize(rig.size)
  if (rig.direct) {
    const half = rig.size.y / 2
    if (lu.uHalfHeight.value !== half || rig.sized !== rig.size.x) {
      lu.uHalfHeight.value = half
      lu.uKneePx.value = SOFT_KNEE_SHARE * Math.sqrt(rig.size.x * rig.size.y)
      rig.sized = rig.size.x
    }
    if (rig.floor) {
      // The same lights, sized and fogged the same, and the page's colour as the nebula's own floor has it now.
      const f = rig.floor.uniforms
      ;(f.uFog.value as Vector2).copy(fv)
      f.uHalfHeight.value = lu.uHalfHeight.value
      f.uKneePx.value = lu.uKneePx.value
      ;(f.uResolution.value as Vector2).copy(rig.size)
      ;(f.uFloor.value as Color).copy(pageFloor.mid)
      ;(f.uFloorEdge.value as Color).copy(pageFloor.edge)
    }
    return
  }
  const w = Math.max(1, Math.ceil(rig.size.x / SPRITE_DIV))
  const h = Math.max(1, Math.ceil(rig.size.y / SPRITE_DIV))
  if (!rig.target) {
    rig.target = new WebGLRenderTarget(w, h, { type: rig.type, depthBuffer: false, stencilBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter, generateMipmaps: false })
    rig.composite.uniforms.uSprites.value = rig.target.texture
  }
  if (rig.target.width !== w || rig.target.height !== h) rig.target.setSize(w, h)
  if (lu.uHalfHeight.value !== h / 2 || rig.target.width !== rig.sized) {
    lu.uHalfHeight.value = h / 2
    lu.uKneePx.value = SOFT_KNEE_SHARE * Math.sqrt(w * h)
    rig.sized = rig.target.width
  }
  const res = rig.composite.uniforms.uResolution.value as Vector2
  if (res.x !== rig.size.x || res.y !== rig.size.y) res.copy(rig.size)

  const was = gl.getRenderTarget()
  gl.getClearColor(rig.clear)
  const alpha = gl.getClearAlpha()
  const autoClear = gl.autoClear
  try {
    camera.layers.enable(SPRITE_LAYER)
    gl.setRenderTarget(rig.target)
    gl.setClearColor(0x000000, 0)
    gl.autoClear = false
    gl.clear(true, false, false)
    gl.render(lights, camera)
    rig.drawnFor = camera
  } finally {
    camera.layers.disable(SPRITE_LAYER)
    gl.setRenderTarget(was)
    gl.setClearColor(rig.clear, alpha)
    gl.autoClear = autoClear
  }
}
