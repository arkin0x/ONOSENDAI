/**
 * voidsiren-pixels.entry.ts: the page side of scripts/voidsiren-pixels.mjs: the Voidsiren's own two materials drawn into
 * plain numbers, held and raised, turned every way and with tines lit, and every pixel read back: none may be no number,
 * negative or out of range (one that is draws a black square on some phones). Nothing in the app loads it.
 */
import { Euler, FloatType, Matrix4, Mesh, NearestFilter, PerspectiveCamera, Scene, WebGLRenderTarget, WebGLRenderer, Group } from 'three'
import { voidsirenGeometry, voidsirenParts } from '../src/lib/voidsiren/model'
import { bakeSky, newMoving, noiseTexture, voidsirenMaterials } from '../src/lib/voidsiren/material'
import { POSE_ORDER, aimCamera, type Box } from '../src/lib/voidsiren/pose'

const W = window as unknown as { __out?: unknown }
try {
  const force = new URLSearchParams(location.search).get('force') === '1', w = 390, h = 410
  const gl = new WebGLRenderer(), rt = new WebGLRenderTarget(w, h, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter })
  const moving = newMoving(), stuff = voidsirenMaterials(moving, bakeSky(gl), noiseTexture())
  // Forced in by hand, to know the count sees one: a hundredth of the pixels made no number just before the last line.
  if (force) for (const m of stuff) m.fragmentShader = m.fragmentShader.replace('  gl_FragColor = vec4(col, 1.0);', '  if (mod(gl_FragCoord.x, 10.0) < 1.0 && mod(gl_FragCoord.y, 10.0) < 1.0) col = vec3(sqrt(-1.0 - vF.y * vF.y));\n  gl_FragColor = vec4(col, 1.0);')
  const mesh = new Mesh(voidsirenGeometry(voidsirenParts()), stuff), g = new Group(), scene = new Scene(), cam = new PerspectiveCamera(50, w / h, 0.05, 40)
  mesh.frustumCulled = false
  g.add(mesh); scene.add(g)
  const px = new Float32Array(w * h * 4)
  let bad = 0, drawn = 0, top = 0, views = 0
  // A phone's box with its stick and column, one with neither, and one of a phone on its side: every pose it is held in.
  const wide: Box = { width: w, height: h, heldFoot: 101, raisedFoot: 61 }, phone: Box = { ...wide, stick: { x: 73, y: 217, r: 49 }, column: { x: 192, y: 149 } }, short: Box = { ...phone, stick: { x: 73, y: 217, r: 49 }, column: { x: 192, y: 20 } }, side: Box = { ...wide, over: h * 0.5 }
  for (const box of [wide, phone, short, side]) for (const up of [0, 0.5, 1]) for (let yaw = 0; yaw < 8; yaw++) for (const pitch of [-1.5, -0.5, 0, 0.6, 1.5]) {
    const p = aimCamera(cam, box, up)
    g.position.set(p.x, p.y, p.z); g.rotation.set(p.tilt, p.yaw, p.roll, POSE_ORDER)
    moving.uUp.value = up
    moving.uTurn.value.setFromMatrix4(new Matrix4().makeRotationFromEuler(new Euler(pitch, yaw * Math.PI / 4, 0, 'YXZ')))
    for (let i = 0; i < 19; i++) { moving.uGlow.value[i] = (yaw + i) % 3 === 0 ? 1 : 0; moving.uTouch.value[i] = (i % 5) / 4; moving.uShake.value[i] = moving.uGlow.value[i] * 0.006 }
    moving.uPearl.value.set(yaw % 2, 1, 0)
    gl.setRenderTarget(rt); gl.setClearColor(0, 0); gl.clear(); gl.render(scene, cam)
    gl.readRenderTargetPixels(rt, 0, 0, w, h, px)
    views++
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3]
      if (a === 0) continue
      drawn++
      for (let k = 0; k < 4; k++) { const v = px[i + k]; if (!(v >= 0 && v <= 64)) { bad++; break } if (k < 3 && v > top) top = v }
    }
  }
  W.__out = { views, drawn, bad, brightest: +top.toFixed(2), error: gl.getContext().getError() }
} catch (e) { W.__out = { failed: String((e as Error)?.stack ?? e) } }
