/**
 * compilerGlow.ts - the held Compiler's light (terrain/HeldCompiler.tsx): the
 * ember rings, the head's edges and striking faces, the halo, the flash, the
 * sparks and the streak. Each is light added to the picture.
 *
 * Its own canvas lies over the page, so what the glow writes is composited by
 * the browser, not by three. Every pixel it writes is a valid premultiplied
 * colour: its alpha is at least its brightest channel (`light` below). It
 * used to write no alpha at all, colour over alpha 0, which WebGL leaves
 * undefined for a premultiplied canvas. Whether such a pixel shows depends on
 * how the browser happens to composite the canvas that frame: one path adds
 * it to the page, another (any that reads the canvas strictly as
 * premultiplied, as Chromium does under a CSS filter) drops it. Dropped, the
 * sparks and the glow showed only where the hammer's own body had alpha under
 * them, and vanished everywhere else (owner, 2026-12-11: "the sparks seem to
 * disappear as soon as they don't occlude the compiler").
 *
 * The cost: the page draws each pixel as the glow's colour plus the world
 * behind it times one less the glow's brightest channel, so wherever there is
 * glow the world behind is dimmed by that much, in every channel. Over the dark
 * world that reads as light added. Over a bright block a coloured glow's weak
 * channels come out darker than the block was: the flash's orange fringe tints
 * white blocks salmon (scripts/compiler-smash-wall-shots.mjs), and over a pale
 * cyan one it would pull the green and blue down toward a brownish grey. Only a neutral (white) glow never
 * darkens anything. Light truly added to the page needs a box of its own
 * with mix-blend-mode: plus-lighter; one canvas composited as usual cannot.
 * The two biggest, the halo and the flash, are such boxes wherever the page
 * knows plus-lighter (terrain/compilerFlare.ts), and are drawn here only
 * where it does not; the rest is small and thin enough to stay here.
 */

import { AddEquation, CustomBlending, DoubleSide, OneFactor, ShaderMaterial } from 'three'

/** Light added to the picture: colour and alpha both summed, so overlapping light stays a valid premultiplied colour. */
export const ADD = { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor } as const

/**
 * The one way the glow writes a pixel: the colour, with an alpha of its brightest channel. Never below it, or the
 * browser's compositor may drop the light where nothing opaque lies under it.
 */
export const LIGHT_GLSL = /* glsl */ `
  vec4 light(vec3 c) {
    c = max(c, vec3(0.0));
    return vec4(c, min(1.0, max(c.r, max(c.g, c.b))));
  }
`

export const BAR_VERTEX = /* glsl */ `
  void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
export const BAR_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLevel;
  void main() { gl_FragColor = light(uColor * uLevel); }
`
export const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
/** A round glow with a white-hot core; uStar adds the four thin rays of a flash. */
export const HALO_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLevel;
  uniform float uStar;
  varying vec2 vUv;
  void main() {
    float r2 = dot(vUv, vUv);
    if (r2 > 1.0) discard;
    float edge = 1.0 - r2;
    float core = exp(-r2 * 34.0);
    float rays = (exp(-abs(vUv.y) * 60.0) * exp(-abs(vUv.x) * 2.6) + exp(-abs(vUv.x) * 60.0) * exp(-abs(vUv.y) * 3.4)) * uStar;
    float s = (exp(-r2 * 7.0) * 0.55 + core * 1.1 + rays) * edge * uLevel;
    gl_FragColor = light(mix(uColor, vec3(1.0, 0.97, 0.9), min(1.0, core + rays)) * s);
  }
`
export const SPARK_VERTEX = /* glsl */ `
  attribute float aFade;
  attribute float aSize;
  uniform float uPx;
  varying float vFade;
  void main() {
    vFade = aFade;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aFade > 0.0 ? max(1.5, aSize * (0.45 + 0.55 * aFade) * uPx / max(0.05, -mv.z)) : 0.0;
    gl_Position = projectionMatrix * mv;
  }
`
export const SPARK_FRAGMENT = /* glsl */ `
  varying float vFade;
  void main() {
    vec2 d = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(d, d);
    if (r2 > 1.0 || vFade <= 0.0) discard;
    // White-hot when new, orange, then a dull red as it dies.
    vec3 c = mix(vec3(0.9, 0.12, 0.02), vec3(1.0, 0.55, 0.12), smoothstep(0.0, 0.5, vFade));
    c = mix(c, vec3(1.0, 0.96, 0.85), smoothstep(0.55, 1.0, vFade));
    float s = (exp(-r2 * 5.0) * 0.6 + exp(-r2 * 40.0)) * (1.0 - r2) * min(1.0, vFade * 3.0);
    gl_FragColor = light(c * s * 1.6);
  }
`
export const TRAIL_VERTEX = /* glsl */ `
  attribute float aFade;
  varying float vFade;
  varying float vSide;
  void main() { vFade = aFade; vSide = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
export const TRAIL_FRAGMENT = /* glsl */ `
  uniform float uLevel;
  varying float vFade;
  varying float vSide;
  void main() {
    // White-hot down the middle, orange at the edges.
    float mid = 1.0 - abs(vSide * 2.0 - 1.0);
    vec3 c = mix(vec3(1.0, 0.4, 0.06), vec3(1.0, 0.95, 0.85), smoothstep(0.35, 1.0, mid));
    gl_FragColor = light(c * smoothstep(0.0, 0.5, mid) * vFade * vFade * uLevel);
  }
`

/** A material of the glow: light added (ADD), written through `light`, never into the depth buffer. */
export function addMaterial(vertexShader: string, fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({ vertexShader, fragmentShader: LIGHT_GLSL + fragmentShader, uniforms, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide, ...ADD })
}
