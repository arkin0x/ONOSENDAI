/**
 * voidsiren-cost.entry.ts: the page side of scripts/voidsiren-cost.mjs: what the raised Voidsiren's drawing costs, part
 * by part, in its own material on its own camera at a phone's size and sharpness. Each row draws the same picture with
 * one thing taken out. Nothing in the app loads it.
 */
import { CustomBlending, AddEquation, Euler, Group, Matrix4, Mesh, OneFactor, PerspectiveCamera, Scene, WebGLRenderer, type ShaderMaterial } from 'three'
import { voidsirenGeometry, voidsirenParts } from '../src/lib/voidsiren/model'
import { bakeSky, newMoving, noiseTexture, voidsirenMaterial } from '../src/lib/voidsiren/material'
import { POSE_ORDER, aimCamera, type Box } from '../src/lib/voidsiren/pose'

const W = window as unknown as { __out?: unknown; __said?: unknown }
const q = new URLSearchParams(location.search), rounds = Number(q.get('rounds') ?? 9)
const w = 390, h = 410, box: Box = { width: w, height: h, heldFoot: 101, raisedFoot: 61, stick: { x: 73, y: 217, r: 49 }, column: { x: 192, y: 149 } }

async function run(): Promise<Record<string, number | string>> {
  const gl = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  gl.setPixelRatio(2); gl.setSize(w, h); document.body.appendChild(gl.domElement)
  const ctx = gl.getContext(), one = new Uint8Array(4), moving = newMoving(), sky = bakeSky(gl), noise = noiseTexture(), body = voidsirenGeometry(voidsirenParts()), cam = new PerspectiveCamera(50, w / h, 0.05, 40)
  const made = (edit: (s: string) => string = (s) => s): ShaderMaterial => { const m = voidsirenMaterial(moving, sky, noise); m.fragmentShader = edit(m.fragmentShader); return m }
  const plain = (kind: number) => (s: string): string => s.replace('  vec3 col;\n', `  vec3 col; if (kind == ${kind}.0) { gl_FragColor = vec4(vC, 1.0); return; }\n`)
  const steady = (m: ShaderMaterial): ShaderMaterial => { m.vertexShader = m.vertexShader.replace('void main()', 'invariant gl_Position;\nvoid main()'); return m }
  const depth = (): ShaderMaterial => { const m = steady(made(() => 'void main() { gl_FragColor = vec4(1.0); }')); m.colorWrite = false; return m }
  const of = (...ms: ShaderMaterial[]): { s: Scene; g: Group } => { const s = new Scene(), g = new Group(); ms.forEach((m, i) => { const x = new Mesh(body, m); x.frustumCulled = false; x.renderOrder = i; g.add(x) }); s.add(g); return { s, g } }
  const rows: Record<string, { s: Scene; g: Group }> = {
    'as it is': of(made()), 'shape alone, one colour': of(made((s) => s.replace('void main() {', 'void main() { gl_FragColor = vec4(vC, 1.0); return;'))),
    'pearl in one colour': of(made(plain(1))), 'crystal in one colour': of(made(plain(2))), 'dark metal in one colour': of(made(plain(0))), 'the void in one colour': of(made(plain(3))),
    'its depth drawn first': of(depth(), steady(made())),
  }
  const draw = (o: { s: Scene; g: Group }, yaw: number): void => {
    const p = aimCamera(cam, box, 1)
    o.g.position.set(p.x, p.y, p.z); o.g.rotation.set(p.tilt, p.yaw, p.roll, POSE_ORDER)
    moving.uUp.value = 1; moving.uGlow.value[5] = 1; moving.uTurn.value.setFromMatrix4(new Matrix4().makeRotationFromEuler(new Euler(-0.2, yaw, 0, 'YXZ')))
    gl.render(o.s, cam)
  }
  const wait = (): void => ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, one)
  const all = (): Uint8Array => { const d = new Uint8Array(w * h * 16); ctx.readPixels(0, 0, w * 2, h * 2, ctx.RGBA, ctx.UNSIGNED_BYTE, d); return d }
  const out: Record<string, number | string> = {}
  // Each time a pixel is shaded adds four to it.
  const count = made(() => 'void main() { gl_FragColor = vec4(1.0 / 63.75); }')
  count.blending = CustomBlending; count.blendSrc = OneFactor; count.blendDst = OneFactor; count.blendEquation = AddEquation
  draw(of(count), 0)
  let sum = 0, on = 0
  const d = all(); for (let i = 3; i < d.length; i += 4) if (d[i]) { on++; sum += d[i] / 4 }
  out['times a covered pixel is shaded'] = +(sum / on).toFixed(2); out['share of the canvas covered'] = +(on / (w * h * 4)).toFixed(2)
  // What the picture's pixels are made of, by kind, one flat colour each.
  draw(of(made((s) => s.replace('  vec3 col;\n', '  gl_FragColor = vec4(kind == 1.0 ? 1.0 : 0.0, kind == 2.0 ? 1.0 : 0.0, kind == 3.0 ? 1.0 : 0.0, 1.0); return; vec3 col;\n'))), 0)
  const k = all(), by = [0, 0, 0]; for (let i = 0; i < k.length; i += 4) for (let c = 0; c < 3; c++) if (k[i + c] > 127) by[c]++
  out['of that: pearl'] = +(by[0] / on).toFixed(2); out['of that: crystal'] = +(by[1] / on).toFixed(2); out['of that: the void'] = +(by[2] / on).toFixed(2)
  const t: Record<string, number[]> = {}
  for (const n in rows) { draw(rows[n], 0); wait() }
  for (let r = 0; r < rounds; r++) {
    for (const n in rows) { const a = performance.now(); draw(rows[n], r * 0.3); wait(); (t[n] ??= []).push(performance.now() - a) }
    W.__said = r; await new Promise((go) => setTimeout(go, 0))
  }
  for (const n in t) out[`ms: ${n}`] = +t[n].sort((a, b) => a - b)[rounds >> 1].toFixed(1)
  let differ = 0, most = 0
  for (const yaw of [0, 0.8, 2.1, 4]) { draw(rows['as it is'], yaw); const a = all(); draw(rows['its depth drawn first'], yaw); const b = all(); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { differ++; most = Math.max(most, Math.abs(a[i] - b[i])) } }
  out['its depth drawn first, against as it is'] = differ ? `${differ} numbers differ, by ${most} of 255 at most` : 'the same picture'
  return out
}
setTimeout(() => run().then((o) => { W.__out = o }, (e: Error) => { W.__out = { error: String(e.stack ?? e) } }), 50)
