/**
 * voidsiren-cost.entry.ts: the page side of scripts/voidsiren-cost.mjs: what the Voidsiren's drawing costs, raised
 * and lowered, on its own camera at a phone's size and sharpness: one program for all it is made of against one for each
 * (material.ts voidsirenMaterials), whether both come to the same picture, and each stuff by itself. Nothing in the app loads it.
 */
import { AddEquation, BufferAttribute, CustomBlending, Euler, Group, Matrix4, Mesh, OneFactor, PerspectiveCamera, Scene, WebGLRenderer, type BufferGeometry, type ShaderMaterial } from 'three'
import { voidsirenGeometry, voidsirenParts } from '../src/lib/voidsiren/model'
import { bakeSky, newMoving, noiseTexture, voidsirenMaterial, voidsirenMaterials } from '../src/lib/voidsiren/material'
import { POSE_ORDER, aimCamera, type Box } from '../src/lib/voidsiren/pose'

const W = window as unknown as { __out?: unknown; __side?: string }
const q = new URLSearchParams(location.search), rounds = Number(q.get('rounds') ?? 9)
const w = 390, h = 410, box: Box = { width: w, height: h, heldFoot: 101, sizeFoot: 61, stick: { x: 73, y: 217, r: 49 }, column: { x: 192, y: 149 } }

async function run(): Promise<Record<string, number | string>> {
  const gl = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  gl.setPixelRatio(2); gl.setSize(w, h); document.body.appendChild(gl.domElement)
  const ctx = gl.getContext(), one = new Uint8Array(4), moving = newMoving(), sky = bakeSky(gl), noise = noiseTexture(), cam = new PerspectiveCamera(50, w / h, 0.05, 40)
  const parts = voidsirenParts(), body = voidsirenGeometry(parts)
  // The faces as they were before they were put in a run for each stuff.
  const mixed = voidsirenGeometry(parts); mixed.clearGroups(); mixed.setIndex(new BufferAttribute(parts.index, 1))
  const whole = (edit: (s: string) => string = (s) => s): ShaderMaterial => { const m = voidsirenMaterial(moving, sky, noise); m.fragmentShader = edit(m.fragmentShader); return m }
  const of = (shape: BufferGeometry, m: ShaderMaterial | ShaderMaterial[]): { s: Scene; g: Group } => { const s = new Scene(), g = new Group(), x = new Mesh(shape, m); x.frustumCulled = false; g.add(x); s.add(g); return { s, g } }
  const alone = (i: number): BufferGeometry => { const b = voidsirenGeometry(parts), r = b.groups[i]; b.clearGroups(); b.setDrawRange(r.start, r.count); return b }
  const names = ['crystal', 'pearl', 'dark metal', 'the void'], each = voidsirenMaterials(moving, sky, noise)
  const rows: Record<string, { s: Scene; g: Group }> = {
    'one program for all': of(mixed, whole()), 'a program for each stuff': of(body, each),
    'its shape alone, one colour': of(mixed, whole((s) => s.replace('void main() {', 'void main() { gl_FragColor = vec4(vC, 1.0); return;'))),
    ...Object.fromEntries(names.map((n, i) => [`only the ${n.replace('the ', '')}`, of(alone(i), each[i])])),
  }
  const draw = (o: { s: Scene; g: Group }, up: number, yaw: number): void => {
    const p = aimCamera(cam, box, up === 1)
    o.g.position.set(p.x, p.y, p.z); o.g.rotation.set(p.tilt, p.yaw, p.roll, POSE_ORDER)
    moving.uUp.value = up; moving.uGlow.value[5] = up; moving.uTurn.value.setFromMatrix4(new Matrix4().makeRotationFromEuler(new Euler(-0.2, yaw, 0, 'YXZ')))
    gl.render(o.s, cam)
  }
  const wait = (): void => ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, one)
  const all = (): Uint8Array => { const d = new Uint8Array(w * h * 16); ctx.readPixels(0, 0, w * 2, h * 2, ctx.RGBA, ctx.UNSIGNED_BYTE, d); return d }
  const out: Record<string, number | string> = {}
  const count = whole(() => 'void main() { gl_FragColor = vec4(1.0 / 63.75); }')
  count.blending = CustomBlending; count.blendSrc = OneFactor; count.blendDst = OneFactor; count.blendEquation = AddEquation
  for (const [up, how] of [[1, 'raised'], [0, 'lowered']] as const) {
    // Each time a pixel is shaded adds four to it.
    for (const [shape, which] of [[mixed, 'all nearest first'], [body, 'a run for each stuff']] as const) {
      draw(of(shape, count), up, 0)
      let sum = 0, on = 0
      const d = all(); for (let i = 3; i < d.length; i += 4) if (d[i]) { on++; sum += d[i] / 4 }
      out[`${how}: times a covered pixel is shaded, ${which}`] = +(sum / on).toFixed(2); out[`${how}: share of the canvas covered`] = +(on / (w * h * 4)).toFixed(2)
    }
    const t: Record<string, number[]> = {}
    for (const n in rows) { draw(rows[n], up, 0); wait() }
    for (let r = 0; r < rounds; r++) {
      for (const n in rows) { const a = performance.now(); draw(rows[n], up, r * 0.3); wait(); (t[n] ??= []).push(performance.now() - a) }
      await new Promise((go) => setTimeout(go, 0))
    }
    for (const n in t) out[`${how}: ms, ${n}`] = +t[n].sort((a, b) => a - b)[rounds >> 1].toFixed(1)
    let differ = 0, most = 0
    for (const yaw of [0, 0.8, 2.1, 4]) { draw(rows['one program for all'], up, yaw); const a = all(); draw(rows['a program for each stuff'], up, yaw); const b = all(); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { differ++; most = Math.max(most, Math.abs(a[i] - b[i])) } }
    out[`${how}: the two pictures, 4 turns`] = differ ? `${differ} of ${w * h * 64} numbers differ, by ${most} of 255 at most` : 'the same'
  }
  // Both, side by side, to look at.
  const side = document.createElement('canvas'); side.width = w * 4; side.height = h * 4
  const g2 = side.getContext('2d')!; g2.fillStyle = '#05070d'; g2.fillRect(0, 0, side.width, side.height)
  ;(['one program for all', 'a program for each stuff'] as const).forEach((n, i) => [1, 0].forEach((up, j) => { draw(rows[n], up, 0.4); g2.drawImage(gl.domElement, i * w * 2, j * h * 2) }))
  W.__side = side.toDataURL('image/png')
  return out
}
setTimeout(() => run().then((o) => { W.__out = o }, (e: Error) => { W.__out = { error: String(e.stack ?? e) } }), 50)
