/**
 * check.ts - the Skiff's safety net, and what a phone can tell us about itself.
 *
 * The net: a material of the ship whose shader the chip would not build is found the frame after it was first drawn
 * (`shaderTrouble`), and the caller puts a plainer one in its place, down to a flat dark metal that any chip draws. The
 * ship is never left unseen because of a shader.
 *
 * The report: `?skiff=check` in the address, on a preview or a local server only, puts a small panel on the page with
 * the chip's name, its precision, the formats it has, whether it answers "not a number" where a desktop does not, any
 * shader trouble, and which look is on. It is read off the screen; nothing is sent anywhere.
 */

import { Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget, type Material, type WebGLRenderer } from 'three'

interface Diagnostics { runnable: boolean; programLog?: string; vertexShader?: { log?: string }; fragmentShader?: { log?: string } }

/** What went wrong building `material`'s shader, or null: nothing did, or it has not been drawn yet. */
export function shaderTrouble(renderer: WebGLRenderer, material: Material): string | null {
  try {
    const held = renderer.properties.get(material) as { currentProgram?: { diagnostics?: Diagnostics } } | undefined
    const d = held?.currentProgram?.diagnostics
    if (!d || d.runnable !== false) return null
    return [d.programLog, d.vertexShader?.log, d.fragmentShader?.log].filter((s) => !!s && s.trim() !== '').join(' | ').slice(0, 400) || 'the shader did not link'
  } catch { return null }
}

/** The last resort: flat dark metal with no shader of ours, which is always there to see. */
export function plainMetal(glass = false): MeshBasicMaterial {
  return glass
    ? new MeshBasicMaterial({ color: 0x05070b, transparent: true, opacity: 0.7, depthWrite: false })
    : new MeshBasicMaterial({ color: 0x1c2028 })
}

/** What the ship is drawn with now, and anything that went wrong, for the report. */
export const skiffState: { outside: string; cockpit: string; trouble: string[] } = { outside: '', cockpit: '', trouble: [] }
export function noteTrouble(where: string, what: string): void {
  const line = `${where}: ${what}`
  if (!skiffState.trouble.includes(line)) { skiffState.trouble.push(line); console.warn(`[skiff] ${line}`) }
}

function env(): string {
  try { const v = (import.meta.env as Record<string, unknown>).VITE_VERCEL_ENV; return typeof v === 'string' ? v : '' } catch { return '' }
}
function local(): boolean {
  try { return (import.meta.env as Record<string, unknown>).DEV === true } catch { return false }
}

/** `?skiff=check`, and only where it may be shown: a preview or a local server, never the live site. */
export function checkAsked(search: string, vercel: string = env(), dev: boolean = local()): boolean {
  let want: string | null = null
  try { want = new URLSearchParams(search).get('skiff') } catch { return false }
  return want === 'check' && (vercel === 'preview' || dev)
}

const PROBE_VERT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }'
// Three things a desktop lets pass and a phone may not, each asked with numbers the compiler cannot see: red, a power
// of a number a hair under zero; green, a direction of no length; blue, a smoothstep with its edges the wrong way round.
const PROBE_FRAG = `
uniform float uUnder; uniform vec3 uNone;
bool unsound(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
void main() {
  float a = pow(uUnder, 5.0);
  vec3 b = normalize(uNone);
  float c = smoothstep(0.03 + uNone.x, 0.008, 0.02);
  gl_FragColor = vec4(unsound(a) ? 1.0 : 0.0, (unsound(b.x) || unsound(b.y) || unsound(b.z)) ? 1.0 : 0.0, unsound(c) ? 1.0 : 0.0, 1.0);
}`

/** Asks the chip the three questions. Called between frames. */
function probe(renderer: WebGLRenderer): string {
  const target = new WebGLRenderTarget(1, 1), geo = new PlaneGeometry(2, 2)
  const mat = new ShaderMaterial({ vertexShader: PROBE_VERT, fragmentShader: PROBE_FRAG, uniforms: { uUnder: { value: -1e-7 }, uNone: { value: [0, 0, 0] } }, depthTest: false, depthWrite: false })
  const scene = new Scene(); scene.add(new Mesh(geo, mat))
  const was = renderer.getRenderTarget()
  try {
    renderer.setRenderTarget(target); renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1))
    const px = new Uint8Array(4); renderer.readRenderTargetPixels(target, 0, 0, 1, 1, px)
    const bad = (v: number): string => (v > 127 ? 'NOT A NUMBER' : 'a number')
    return `power of under zero: ${bad(px[0])}\ndirection of nothing: ${bad(px[1])}\nsmoothstep backwards: ${bad(px[2])}`
  } catch (e) { return `probe failed: ${String(e).slice(0, 120)}` } finally { renderer.setRenderTarget(was); target.dispose(); geo.dispose(); mat.dispose() }
}

/** The lines of the report. */
export function checkLines(renderer: WebGLRenderer): string[] {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const out: string[] = []
  const say = (k: string, v: unknown): void => { out.push(`${k}: ${String(v)}`) }
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    say('chip', dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
    say('maker', dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR))
    say('gl', `${String(gl.getParameter(gl.VERSION))} / ${String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION))}`)
    const fmt = (t: number): string => { const f = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, t); return f ? `${f.precision} bits, 2^${f.rangeMax}` : 'none' }
    say('fragment highp', fmt(gl.HIGH_FLOAT)); say('fragment mediump', fmt(gl.MEDIUM_FLOAT))
    say('three uses', renderer.capabilities.precision)
    for (const e of ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear', 'EXT_float_blend']) say(e, gl.getExtension(e) ? 'yes' : 'no')
    say('varyings', gl.getParameter(gl.MAX_VARYING_VECTORS)); say('fragment uniforms', gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS))
    say('textures', gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)); say('cube side', gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE))
    say('pixel ratio', `${renderer.getPixelRatio()} (screen ${typeof window !== 'undefined' ? window.devicePixelRatio : '?'})`)
    try { const n = navigator as unknown as { deviceMemory?: number; hardwareConcurrency?: number }; say('memory / cores', `${n.deviceMemory ?? '?'} GB / ${n.hardwareConcurrency ?? '?'}`) } catch { /* no navigator */ }
  } catch (e) { say('could not read', String(e).slice(0, 120)) }
  return out
}

let panel: HTMLElement | null = null, probed = '', asked: boolean | null = null, due = 0

/**
 * Called from the ship's own frame. Shows and refreshes the report when it was asked for; nothing otherwise (one
 * comparison a frame).
 */
export function skiffCheck(renderer: WebGLRenderer): void {
  if (asked === null) { try { asked = checkAsked(window.location.search) } catch { asked = false } }
  if (!asked) return
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now < due) return
  due = now + 1000
  // Between frames: the probe draws to its own one-pixel target.
  setTimeout(() => {
    try {
      if (!probed) probed = probe(renderer)
      if (!panel) {
        panel = document.createElement('pre')
        panel.setAttribute('data-skiff-check', '')
        panel.style.cssText = 'position:fixed;left:8px;right:8px;top:30%;z-index:99999;margin:0;padding:10px;background:rgba(0,0,0,0.86);color:#fff;font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;pointer-events:none;border:1px solid #ffb03c'
        document.body.appendChild(panel)
      }
      panel.textContent = [
        ...checkLines(renderer), probed,
        `outside look: ${skiffState.outside || 'not drawn yet'}`, `cockpit look: ${skiffState.cockpit || 'not drawn yet'}`,
        `shader trouble: ${skiffState.trouble.length ? skiffState.trouble.join('\n  ') : 'none'}`,
      ].join('\n')
    } catch { /* the report must never break a frame */ }
  }, 0)
}
