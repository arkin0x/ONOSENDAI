/**
 * lightShader.ts: the picture of the light behind the Voidsiren (VoidsirenLight.tsx): one quad over the whole screen.
 *
 * The world sinks into a slow violet swirl; each note is a ripple in its pad's colour, not a ring but a turning lobed
 * front (few wide lobes for a low note, more and finer for a high one) with a fainter echo inside; where its crest
 * catches the light the colours part into a thin rainbow. Colours come out multiplied by their cover, for a page that
 * lays the canvas over the world.
 *
 * Safe for phones: no pow, no sqrt of a difference, no normalize, no texture; the only divisions are by widths that are
 * never under 0.04 and a size never under 0.25, atan never sees (0, 0), and the loop is the eight ripples and no more.
 */

export const LIGHT_VERTEX = /* glsl */ `
attribute vec2 aAt;
varying vec2 vUv;
void main() { vUv = aAt * 0.5 + 0.5; gl_Position = vec4(aAt, 0.0, 1.0); }
`

export const LIGHT_FRAGMENT = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform vec2 uScale;   // the screen in the picture's own measure: as wide times as high is 1
uniform vec2 uMid;     // the instrument's middle, in that measure
uniform vec3 uCalm;    // where the light leaves room for what stands there (x, y), and how much
uniform float uDeep;   // how far the world has sunk back
uniform float uSpin;   // the whole's slow turning, an angle kept small
uniform float uGain;   // less from each when many sound together, so a strum is no brighter than a chord
uniform float uStill;  // 1 with "reduce motion": soft colour, no turning
uniform vec4 uNote[8]; // where it was born (x, y), its age in seconds, how bright it is now
uniform vec4 uHue[8];  // its colour, and where it stands from low (0) to high (1)
uniform vec3 uLife[8]; // how far through its life it is (0 to 1), a turn of its own, and how large it is

float angle(vec2 d) { return atan(d.y, abs(d.x) < 1e-4 ? (d.x < 0.0 ? -1e-4 : 1e-4) : d.x); }
vec3 rainbow(float t) { return clamp(vec3(abs(t * 6.0 - 3.0) - 1.0, 2.0 - abs(t * 6.0 - 2.0), 2.0 - abs(t * 6.0 - 4.0)), 0.0, 1.0); }

void main() {
  vec2 p = (vUv - 0.5) * uScale, q = p - uMid;
  float rq = length(q), aq = angle(q);
  float s1 = sin(2.0 * aq + 5.0 * rq - 2.0 * uSpin + 1.6 * sin(3.0 * aq - 3.0 * rq + uSpin));
  float s2 = sin(aq - 9.0 * rq + 3.0 * uSpin + 2.0 * s1);
  vec3 deep = vec3(0.026, 0.007, 0.062) + vec3(0.05, 0.012, 0.105) * (0.5 + 0.5 * s1) + vec3(0.018, 0.0, 0.055) * (0.5 + 0.5 * s2);
  deep *= 1.0 - 0.4 * smoothstep(0.25, 1.3, rq);

  vec3 light = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float b = uNote[i].w;
    if (b <= 0.002) continue;
    vec2 d = p - uNote[i].xy;
    float r = length(d) / max(uLife[i].z, 0.25), a = angle(d), pitch = uHue[i].w, age = uNote[i].z, t = uLife[i].x;
    float lobes = floor(2.5 + 4.0 * pitch), turn = uSpin * (1.2 + pitch) + uLife[i].y;
    float wob = (0.17 - 0.07 * pitch) * sin(lobes * a + turn + 3.0 * r) + 0.06 * sin((lobes + 3.0) * a - 1.7 * turn - 6.0 * r);
    float rr = r * (1.0 + wob * (1.0 - uStill));
    float reach = mix(0.95, 0.5, pitch);
    float front = mix(reach * (1.0 - exp(-age * mix(0.9, 2.2, pitch))) + 0.03, reach * 0.45, uStill);
    float wide = mix(mix(0.105, 0.045, pitch) * (0.6 + 0.8 * t), 0.4, uStill);
    float x = (rr - front) / wide, x2 = (rr - front * 0.58) / (wide * 0.7), x3 = (rr - front * 0.27) / (wide * 0.55);
    float body = exp(-x * x) + 0.42 * exp(-x2 * x2) + 0.2 * exp(-x3 * x3) + 0.05 * (1.0 - smoothstep(0.0, front + wide, rr));
    float c = 0.5 + 0.5 * sin(a - 0.8 * turn + 1.3 * sin(2.0 * a + turn));
    float glint = c * c * c * (1.0 - 0.75 * uStill);
    vec3 prism = rainbow(clamp(0.5 + 0.36 * x, 0.0, 1.0) * 0.83) * (exp(-1.3 * x * x) + 0.35 * exp(-1.6 * x2 * x2));
    light += b * uGain * (uHue[i].rgb * body * (0.3 + 0.25 * c) + prism * glint * 1.05);
  }
  light = 0.92 * (1.0 - exp(-1.15 * light));
  vec2 e = (p - uCalm.xy) * vec2(6.4, 4.6);
  float open = 1.0 - uCalm.z * exp(-dot(e, e));
  light *= open;
  float cover = uDeep * 0.88 * open, top = max(light.r, max(light.g, light.b));
  gl_FragColor = vec4(deep * cover + light, clamp(cover + (1.0 - cover) * top * 0.6, 0.0, 1.0));
}
`
