/**
 * ship-graphics-cost.mjs: the graphics work of one frame on a phone held upright (390x844 at density 3), on foot and in
 * the Skiff: draw calls, triangles, pixels shaded (overdraw) and GPU memory, split by what draws them.
 *
 * HOW THE PIXELS ARE COUNTED. In one real frame every draw is repeated into a buffer of this script's own, of the same
 * size, with the same depth and stencil and the same vertex shader, and a fragment shader that adds one: its sum is the
 * pixels that draw shades. The draw itself is then repeated there too, so the depth is what the next one meets. All
 * passes are counted: the scene, the nebulas' small buffer, the bloom. (A pixel on a triangle's edge is shaded once a
 * triangle here as on a phone; a phone also shades whole 2x2 quads along edges, which is not counted.)
 *
 * This machine draws in SOFTWARE. Pixels, draws, triangles and bytes are exact; `ms` is this machine's time for the
 * draw, good only for saying which shader is dearer than which.
 *
 * The view's resolution is held where a phone starts (scene/renderBudget.ts), since software frames would lower it.
 * LOCAL only: a throwaway identity, every other host refused, every socket answered here.
 *
 *   node scripts/ship-graphics-cost.mjs http://localhost:5400/ <out dir>      ONLY=ground,over,nebula  SKIFF=full|simple
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5400/'
const OUT = process.argv[3] ?? 'ship-graphics-cost'
const ONLY = (process.env.ONLY ?? 'ground').split(',')
const SKIFF = process.env.SKIFF ?? 'full'
mkdirSync(OUT, { recursive: true })
const all = []
let bad = 0

/** In the page before anything else: every context's memory, every program's vertex shader, every draw. */
function hooks() {
  const P = WebGL2RenderingContext.prototype
  const ctxs = new Map()
  const of = (gl) => { let c = ctxs.get(gl); if (!c) { c = { unit: 0, tex: new Map(), rb: null, bound: new Map(), bytes: new Map(), buf: new Map(), arr: new Map() }; ctxs.set(gl, c) } return c }
  const B = { 0x8058: 4, 0x8C43: 4, 0x881A: 8, 0x8814: 16, 0x822D: 2, 0x822E: 4, 0x8229: 1, 0x822B: 2, 0x822F: 4, 0x8230: 8, 0x8C3A: 4, 0x8C3D: 4, 0x8051: 3, 0x8C41: 3, 0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x1908: 4, 0x1907: 3, 0x1903: 1, 0x1909: 1, 0x190A: 2, 0x1902: 4, 0x84F9: 4, 0x8D48: 1, 0x8059: 4, 0x8236: 4, 0x8232: 1, 0x8D7C: 4, 0x8D8E: 4 }
  const px = (f, type) => (f === 0x1908 && type === 0x140B ? 8 : f === 0x1908 && type === 0x1406 ? 16 : B[f] ?? (window.__unknownFormat = f, 4))
  const wrap = (name, f) => { const real = P[name]; if (typeof real !== 'function') return; P[name] = function (...a) { const r = real.apply(this, a); if (window.__count?.busy) return r; try { f.call(this, of(this), a, r) } catch (e) { window.__hookError = String(e) } return r } }
  const face = (t) => (t >= 0x8515 && t <= 0x851A ? 0x8513 : t)
  const cur = (c, t) => c.bound.get(`${c.unit}:${face(t)}`)
  wrap('activeTexture', (c, [u]) => { c.unit = u })
  wrap('bindTexture', (c, [t, x]) => { c.bound.set(`${c.unit}:${t}`, x) })
  const put = (c, t, level, f, w, h, d, type) => { const x = cur(c, t); if (!x) return; const e = c.bytes.get(x) ?? { what: 'texture', parts: new Map() }; e.parts.set(`${t}:${level}`, w * h * d * px(f, type)); if (level === 0) e.size = `${w}x${h}${d > 1 ? `x${d}` : ''}${face(t) === 0x8513 ? ' cube' : ''} 0x${f.toString(16)}`; c.bytes.set(x, e) }
  wrap('texStorage2D', (c, [t, n, f, w, h]) => { const x = cur(c, t); if (!x) return; let s = 0; for (let i = 0; i < n; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i) * px(f); const k = t === 0x8513 ? 6 : 1; c.bytes.set(x, { what: 'texture', parts: new Map([['all', s * k]]), size: `${w}x${h}${k > 1 ? ' cube' : ''} 0x${f.toString(16)}${n > 1 ? ` mips ${n}` : ''}` }) })
  wrap('texStorage3D', (c, [t, n, f, w, h, d]) => { const x = cur(c, t); if (!x) return; let s = 0; for (let i = 0; i < n; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i) * d * px(f); c.bytes.set(x, { what: 'texture', parts: new Map([['all', s]]), size: `${w}x${h}x${d} 0x${f.toString(16)}` }) })
  wrap('texImage2D', (c, a) => { const [t, l, f] = a; if (a.length >= 9) put(c, t, l, f, a[3], a[4], 1, a[7]); else { const s = a[5]; put(c, t, l, f, s?.videoWidth || s?.width || 1, s?.videoHeight || s?.height || 1, 1, a[4]) } })
  wrap('texImage3D', (c, a) => put(c, a[0], a[1], a[2], a[3], a[4], a[5], a[8]))
  wrap('deleteTexture', (c, [x]) => { c.bytes.delete(x) })
  wrap('bindRenderbuffer', (c, [, r]) => { c.rb = r })
  wrap('renderbufferStorage', (c, [, f, w, h]) => { if (c.rb) c.bytes.set(c.rb, { what: 'renderbuffer', parts: new Map([['all', w * h * px(f)]]), size: `${w}x${h} 0x${f.toString(16)}` }) })
  wrap('renderbufferStorageMultisample', (c, [, n, f, w, h]) => { if (c.rb) c.bytes.set(c.rb, { what: 'renderbuffer', parts: new Map([['all', Math.max(1, n) * w * h * px(f)]]), size: `${w}x${h} 0x${f.toString(16)} samples ${n}` }) })
  wrap('deleteRenderbuffer', (c, [r]) => { c.bytes.delete(r) })
  wrap('bindBuffer', (c, [t, b]) => { c.arr.set(t, b) })
  wrap('bindVertexArray', (c) => { c.arr.delete(0x8893) })
  wrap('bufferData', function (c, [t, d]) { const b = c.arr.get(t) ?? this.getParameter(t === 0x8893 ? 0x8895 : 0x8894); if (b) c.buf.set(b, typeof d === 'number' ? d : d?.byteLength ?? 0) })
  wrap('deleteBuffer', (c, [b]) => { c.buf.delete(b) })
  const src = new WeakMap(), vs = new WeakMap(), fs = new WeakMap()
  wrap('shaderSource', (c, [s, text]) => { src.set(s, text) })
  wrap('attachShader', function (c, [p, s]) { (this.getShaderParameter(s, 0x8B4F) === 0x8B31 ? vs : fs).set(p, src.get(s)) })
  window.__mem = () => [...ctxs].map(([gl, c]) => {
    let textures = 0, targets = 0, buffers = 0
    const list = []
    for (const e of c.bytes.values()) { let s = 0; for (const n of e.parts.values()) s += n; if (e.what === 'texture') textures += s; else targets += s; list.push([s, `${e.what} ${e.size}`]) }
    for (const n of c.buf.values()) buffers += n
    return { canvas: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`, main: gl.canvas === window.__gl?.domElement, lost: gl.isContextLost(), textures, renderbuffers: targets, buffers, list: list.sort((a, b) => b[0] - a[0]).slice(0, 40) }
  })

  const D = {}
  for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) D[n] = P[n]
  const real = {}
  for (const n of ['clear', 'clearDepth', 'bindFramebuffer', 'readPixels']) real[n] = P[n]
  const twins = new WeakMap()
  const twin = (gl, p) => {
    let t = twins.get(p)
    if (t !== undefined) return t
    const mk = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s }
    const q = gl.createProgram()
    const v3 = /^\s*#version 300 es/.test(vs.get(p) ?? '')
    gl.attachShader(q, mk(gl.VERTEX_SHADER, vs.get(p)))
    gl.attachShader(q, mk(gl.FRAGMENT_SHADER, v3 ? '#version 300 es\nprecision highp float; layout(location = 0) out vec4 c; void main() { c = vec4(1.0); }' : 'precision highp float; void main() { gl_FragColor = vec4(1.0); }'))
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i < n; i++) { const a = gl.getActiveAttrib(p, i); const l = gl.getAttribLocation(p, a.name); if (l >= 0) gl.bindAttribLocation(q, l, a.name) }
    gl.linkProgram(q)
    if (!gl.getProgramParameter(q, gl.LINK_STATUS)) { window.__twinError = gl.getProgramInfoLog(q); twins.set(p, null); return null }
    const u = []
    for (let i = 0, n = gl.getProgramParameter(q, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const a = gl.getActiveUniform(q, i)
      for (let k = 0; k < a.size; k++) { const name = a.size > 1 ? a.name.replace(/\[0\]$/, `[${k}]`) : a.name; u.push([gl.getUniformLocation(p, name), gl.getUniformLocation(q, name), a.type]) }
    }
    t = { q, u }
    twins.set(p, t)
    return t
  }
  const SET = { 0x1406: 'uniform1fv', 0x8B50: 'uniform2fv', 0x8B51: 'uniform3fv', 0x8B52: 'uniform4fv', 0x1404: 'uniform1iv', 0x8B56: 'uniform1iv', 0x8B53: 'uniform2iv', 0x8B54: 'uniform3iv', 0x8B55: 'uniform4iv', 0x1405: 'uniform1uiv' }
  const copy = (gl, p, t) => {
    for (const [from, to, type] of t.u) {
      if (!from || !to) continue
      const v = gl.getUniform(p, from)
      if (type === 0x8B5A) gl.uniformMatrix2fv(to, false, v); else if (type === 0x8B5B) gl.uniformMatrix3fv(to, false, v); else if (type === 0x8B5C) gl.uniformMatrix4fv(to, false, v)
      else { const f = SET[type] ?? 'uniform1iv'; gl[f](to, v.length === undefined ? [Number(v)] : v) }
    }
  }
  const fbos = new Map()
  const counting = (gl, w, h, depth) => {
    const k = `${w}x${h}${depth}`
    let f = fbos.get(k)
    if (f) return f
    const tex = gl.createTexture(), was = gl.getParameter(gl.TEXTURE_BINDING_2D), wasRb = gl.getParameter(gl.RENDERBUFFER_BINDING), wasF = gl.getParameter(gl.FRAMEBUFFER_BINDING)
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); gl.bindTexture(gl.TEXTURE_2D, was)
    f = { fb: gl.createFramebuffer(), w, h, data: new Float32Array(w * h * 4), sum: new Float32Array(w * h) }
    real.bindFramebuffer.call(gl, gl.FRAMEBUFFER, f.fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    if (depth) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, r); gl.bindRenderbuffer(gl.RENDERBUFFER, wasRb) }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) window.__twinError = 'counting buffer incomplete'
    real.bindFramebuffer.call(gl, gl.FRAMEBUFFER, wasF)
    fbos.set(k, f)
    return f
  }
  const S = { on: false, draws: [], others: new Map(), now: null, busy: false }
  window.__count = S
  const target = (gl) => {
    const r = window.__gl.getRenderTarget()
    // The main view's own buffer is the one with depth; a target with none is a full-screen pass or the nebulas'.
    return r ? { w: r.width, h: r.height, depth: !!r.depthBuffer, name: `${r.width}x${r.height}${r.samples ? ` x${r.samples}` : ''}` } : { w: gl.drawingBufferWidth, h: gl.drawingBufferHeight, depth: false, name: 'canvas' }
  }
  P.clear = function (mask) {
    const r = real.clear.call(this, mask)
    if (S.on && !S.busy && this.canvas === window.__gl?.domElement) {
      const t = target(this)
      if (t.depth) {
        S.busy = true
        const f = counting(this, t.w, t.h, true), was = this.getParameter(this.DRAW_FRAMEBUFFER_BINDING), wasR = this.getParameter(this.READ_FRAMEBUFFER_BINDING)
        real.bindFramebuffer.call(this, this.FRAMEBUFFER, f.fb)
        if (mask & 0x4000) f.sum.fill(0)
        if (mask & 0x500) real.clear.call(this, mask & 0x500)
        real.bindFramebuffer.call(this, this.DRAW_FRAMEBUFFER, was); real.bindFramebuffer.call(this, this.READ_FRAMEBUFFER, wasR)
        S.busy = false
        S.draws.push({ clear: mask, target: t.name })
      }
    }
    return r
  }
  const one = new Float32Array(4)
  const measure = (gl, draw, args, verts, inst) => {
    const t = target(gl), f = counting(gl, t.w, t.h, t.depth)
    const p = gl.getParameter(gl.CURRENT_PROGRAM), tw = twin(gl, p)
    const o = S.now ?? {}
    const row = { target: t.name, w: t.w, h: t.h, ...o, instances: inst, tris: args[0] === 4 ? (verts / 3) * inst : args[0] === 5 || args[0] === 6 ? (verts - 2) * inst : 0, mode: args[0] }
    const text = fs.get(p) ?? ''
    row.fsLen = text.length
    if (!tw) { row.error = true; S.draws.push(row); return }
    const g = (e) => gl.getParameter(e)
    const was = { d: g(gl.DRAW_FRAMEBUFFER_BINDING), r: g(gl.READ_FRAMEBUFFER_BINDING), blend: gl.isEnabled(gl.BLEND), eq: [g(gl.BLEND_EQUATION_RGB), g(gl.BLEND_EQUATION_ALPHA)], fn: [g(gl.BLEND_SRC_RGB), g(gl.BLEND_DST_RGB), g(gl.BLEND_SRC_ALPHA), g(gl.BLEND_DST_ALPHA)], cm: g(gl.COLOR_WRITEMASK), dm: g(gl.DEPTH_WRITEMASK), sm: g(gl.STENCIL_WRITEMASK), smb: g(gl.STENCIL_BACK_WRITEMASK), sc: gl.isEnabled(gl.SCISSOR_TEST), a2c: gl.isEnabled(gl.SAMPLE_ALPHA_TO_COVERAGE), pack: g(gl.PIXEL_PACK_BUFFER_BINDING) }
    row.blend = was.blend; row.depthWrite = was.dm; row.depthTest = gl.isEnabled(gl.DEPTH_TEST)
    real.bindFramebuffer.call(gl, gl.FRAMEBUFFER, f.fb)
    if (was.pack) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    gl.colorMask(true, true, true, true); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE)
    if (was.sc) gl.disable(gl.SCISSOR_TEST)
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
    if (was.sc) gl.enable(gl.SCISSOR_TEST)
    gl.depthMask(false); gl.stencilMask(0)
    gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE)
    copyInto: { gl.useProgram(tw.q); copy(gl, p, tw) }
    draw.apply(gl, args)
    real.readPixels.call(gl, 0, 0, t.w, t.h, gl.RGBA, gl.FLOAT, f.data)
    let px = 0, cover = 0, most = 0, under = 0
    for (let i = 0, k = 0; i < f.data.length; i += 4, k++) { const v = f.data[i]; if (v > 0) { px += v; cover++; under += f.sum[k]; if (v > most) most = v; f.sum[k] += v } }
    row.px = px; row.cover = cover; row.most = most; row.under = under
    // The draw itself, twice: the first leaves its depth and warms its shader, the second is timed.
    gl.useProgram(p)
    if (was.blend) { gl.blendEquationSeparate(...was.eq); gl.blendFuncSeparate(...was.fn) } else gl.disable(gl.BLEND)
    gl.depthMask(was.dm); gl.stencilMaskSeparate(gl.FRONT, was.sm); gl.stencilMaskSeparate(gl.BACK, was.smb)
    if (row.tris > 0) {
      draw.apply(gl, args); real.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.FLOAT, one)
      const t0 = performance.now()
      draw.apply(gl, args); real.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.FLOAT, one)
      row.ms = performance.now() - t0
    } else draw.apply(gl, args)
    // As it was, blend functions too (three keeps its own note of them).
    gl.blendEquationSeparate(...was.eq); gl.blendFuncSeparate(...was.fn)
    if (was.blend) gl.enable(gl.BLEND); else gl.disable(gl.BLEND)
    gl.colorMask(...was.cm); if (was.a2c) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE)
    if (was.pack) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, was.pack)
    real.bindFramebuffer.call(gl, gl.DRAW_FRAMEBUFFER, was.d); real.bindFramebuffer.call(gl, gl.READ_FRAMEBUFFER, was.r)
    S.draws.push(row)
    // The frame's last pass is the one to the canvas: one whole frame, and no more.
    if (t.name === 'canvas') { S.frames++; S.on = false }
  }
  for (const n of Object.keys(D)) P[n] = function (...a) {
    if (S.on && !S.busy) {
      const inst = n === 'drawArraysInstanced' ? a[3] : n === 'drawElementsInstanced' ? a[4] : 1
      const verts = n.startsWith('drawArrays') ? a[2] : a[1]
      if (this.canvas === window.__gl?.domElement) { S.busy = true; try { measure(this, D[n], a, verts, inst) } catch (e) { window.__hookError = String(e?.stack ?? e) } finally { S.busy = false } }
      else { const k = `${this.canvas?.className || this.canvas?.parentElement?.className || 'canvas'} ${this.drawingBufferWidth}x${this.drawingBufferHeight}`; const o = S.others.get(k) ?? { draws: 0, tris: 0 }; o.draws++; if (a[0] === 4) o.tris += (verts / 3) * inst; S.others.set(k, o) }
    }
    return D[n].apply(this, a)
  }
  window.__oneFrame = async () => {
    const r = window.__gl
    if (!r.__wrapped) {
      r.__wrapped = true
      const direct = r.renderBufferDirect
      r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
        const path = []; for (let p = object; p; p = p.parent) if (p.name) path.push(p.name)
        S.now = { path: path.slice(0, 3).join(' < '), type: object.type, material: `${material?.type ?? '?'}${material?.name ? `:${material.name}` : ''}`, order: object.renderOrder, transparent: !!material?.transparent, level: object.userData?.nebulaLevel }
        try { return direct.call(r, camera, scene, geometry, material, object, group) } finally { S.now = null }
      }
    }
    const raf = () => new Promise((done) => requestAnimationFrame(done))
    for (let tries = 0; tries < 12; tries++) {
      S.draws = []; S.others.clear()
      window.dispatchEvent(new Event('pointermove'))
      S.on = true; S.frames = 0; await raf(); await raf(); S.on = false
      if (S.draws.some((d) => d.px !== undefined && d.w > 500)) break
    }
    const main = [...fbos.entries()].filter(([, f]) => f.w > 500).sort((a, b) => b[1].w * b[1].h - a[1].w * a[1].h)
    return { draws: S.draws, frames: S.frames, others: [...S.others], buffers: main.map(([k]) => k), canvas: [r.domElement.width, r.domElement.height], ratio: r.getPixelRatio(), errors: [window.__twinError, window.__hookError, window.__unknownFormat].filter(Boolean) }
  }
}

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, true, '']))
    })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  await page.addInitScript(hooks)
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  // The resolution stays where a phone starts: the governor hears nothing, from its first frame.
  await page.route(/\/src\/scene\/renderBudget\.ts/, async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: `${await res.text()}\n;DprGovernor.prototype.frame = () => null;` }) })
  await page.goto(`${URL}?ship=1&skiff=${SKIFF}`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  return { ctx, page }
}

const go = async (page, noFall) => {
  await page.evaluate(async (noFall) => { (await import('/src/store/padMode.ts')).enterTerrainMode(noFall ? { noFall: true } : undefined) }, noFall)
  for (let i = 0; i < 60 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  if (noFall) await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false))
}

/** Surveyed ground: 'open' as a lone surveyor's (a third of the chunks out to 14, all within 2), 'town' every chunk out to 10. `down`: how many chunks below you. */
const lay = (page, town, down = 1) => page.evaluate(async ([town, down]) => {
  const t = await import('/src/store/useTerrain.ts')
  const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane), R = town ? 10 : 14
  let n = 0
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const near = Math.abs(dx) <= 2 && Math.abs(dz) <= 2
    if (!town && !near && ((dx + 17) * 73 + (dz + 19) * 151) % 97 % 3 !== 0) continue
    const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n * BigInt(down), z: c.z + 32n * BigInt(dz), plane: cs.plane })
    s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 }); n++
  }
  s.version++
  await t.syncTerrain()
  return n
}, [town, down])

const stats = (page) => page.evaluate(async () => {
  const [f, b, t] = await Promise.all([import('/src/terrain/farTerrain.ts'), import('/src/store/farBuild.ts'), import('/src/store/useTerrain.ts')])
  return { reach: f.farReach(), copies: f.farStats.chunks, quads: f.farStats.quads, missing: f.farStats.missing, waiting: b.farBuildStats.waiting, building: t.terrainSession?.building.size ?? 0 }
})
async function settle(page) {
  let s
  for (let i = 0; i < 100; i++) { await page.waitForTimeout(2000); s = await stats(page); if (i > 3 && s.building === 0 && (s.reach === 0 || (s.waiting === 0 && s.missing === 0))) return s }
  console.log(`NOT settled ${JSON.stringify(s)}`); return s
}
/** Back to where the scene is measured from: the ship flies off between two pictures, and a walk this page cannot prove
 * puts you back at the spawn. The ground marked again if GO began anew there. */
const keep = (page) => page.evaluate(async () => { const s = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); window.__home = { p: { ...s.position }, plane: s.plane } })
async function home(page, laid) {
  await page.evaluate(async () => {
    (await import('/src/store/useShip.ts')).allStop()
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace, { p, plane } = window.__home
    cs.setState({ position: { ...p }, cursor: { ...p }, anchor: { ...p }, scaleExp: 0, plane, anchorPlane: plane, headPlane: plane })
  })
  await page.waitForTimeout(4000)
  if (await page.evaluate(async () => !((await import('/src/store/useTerrain.ts')).terrainSession?.surveyedKeys.size > 9))) await laid()
  await settle(page)
}
const awayBy = (page) => page.evaluate(async () => { const { cursor: a } = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), b = window.__home.p; return Number([a.x - b.x, a.y - b.y, a.z - b.z].reduce((m, d) => { const v = d < 0n ? -d : d; return v > m ? v : m }, 0n)) })
const setPos = (page, dy) => page.evaluate(async (dy) => { const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace; const p = { ...cs.getState().position }; p.y += BigInt(dy); cs.setState({ position: p, cursor: { ...p }, anchor: { ...p } }) }, dy)
const look = (page, pitch, yaw) => page.evaluate(async ([pitch, yaw]) => { const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.pitch = pitch; ti.yaw = yaw }, [pitch, yaw])
const ship = (page, what, ...args) => page.evaluate(async ([what, args]) => { (await import('/src/store/useShip.ts'))[what](...args) }, [what, args])
const far = (page, n) => page.evaluate(async (n) => (await import('/src/terrain/farTerrain.ts')).setFarReach(n), n)
const view = async (page) => { await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView()); await page.waitForTimeout(4000) }

/** Into the Skiff, and how long the page stood still for it. */
const seat = (page) => page.evaluate(async () => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain
  const { pressSlot } = await import('/src/terrain/Hotbar.tsx')
  const { useShip } = await import('/src/store/useShip.ts')
  const i = t.getState().inventory.hotbar.indexOf(1100)
  if (i < 0) return { seated: 'no ship on the bar' }
  const gaps = async (ms) => { const out = []; let last = performance.now(); const t0 = last; while (last - t0 < ms) { await new Promise((r) => requestAnimationFrame(r)); const n = performance.now(); out.push(n - last); last = n } return out.sort((a, b) => b - a).slice(0, 4).map(Math.round) }
  const before = await gaps(6000)
  pressSlot(i)
  const during = await gaps(9000)
  const after = await gaps(6000)
  return { seated: useShip.getState().seated?.id ?? 'not seated', before, during, after }
})

const MB = (n) => Math.round((n / 1048576) * 10) / 10
async function scene(page, name) {
  await page.waitForTimeout(1500)
  const r = await page.evaluate(() => window.__oneFrame())
  const s = await stats(page)
  const st = await page.evaluate(async () => { const f = await import('/src/store/followView.ts'); const sh = (await import('/src/store/useShip.ts')).useShip.getState(); let sk = null; try { sk = (await import('/src/lib/ships/skiff/check.ts')).skiffState } catch {} ; return { seated: sh.seated?.id ?? null, step: sh.step, outside: f.useFollowView.getState().outside, skiff: sk && { cockpit: sk.cockpit, outside: sk.outside } } })
  const mem = await page.evaluate(() => window.__mem())
  await page.screenshot({ path: `${OUT}/${SKIFF}-${name}.png`, timeout: 120000 }).catch((e) => console.log(`no picture of ${name}: ${e.message.split('\n')[0]}`))
  const draws = r.draws.filter((d) => d.clear === undefined)
  const [W, H] = r.canvas, screen = W * H
  const sum = (a, k) => a.reduce((x, d) => x + (d[k] ?? 0), 0)
  const inScene = draws.filter((d) => d.w === W && d.h === H && d.target !== 'canvas' && /x\d+ x\d/.test(d.target))
  const rest = draws.filter((d) => !inScene.includes(d))
  const group = (list, key) => { const m = new Map(); for (const d of list) { const k = key(d); const g = m.get(k) ?? { draws: 0, tris: 0, px: 0, ms: 0, most: 0 }; g.draws++; g.tris += d.tris; g.px += d.px ?? 0; g.ms += d.ms ?? 0; g.most = Math.max(g.most, d.most ?? 0); g.cover = (g.cover ?? 0) + (d.cover ?? 0); g.under = (g.under ?? 0) + (d.under ?? 0); m.set(k, g) } return [...m].sort((a, b) => b[1].px - a[1].px) }
  const tidy = (d) => `${(d.path || '(unnamed)').replace(/terrain-chunk-[^ ]*?(-clear)?(?= |$)/g, 'terrain-chunk$1')} | ${d.type} ${d.material} order ${d.order ?? '-'}${d.blend ? ' blended' : ''}`
  console.log(`\n=== ${name} (${SKIFF}) canvas ${W}x${H} ratio ${r.ratio} ${JSON.stringify(st)} ${JSON.stringify(s)}`)
  const off = await awayBy(page)
  console.log(`  ${off} blocks from where it began`)
  if (off > 80) { bad++; console.log('PROBLEM it is somewhere else') }
  if (r.errors.length) { bad++; console.log(`PROBLEM ${r.errors.join(' / ')}`) }
  if (r.frames !== 1) { bad++; console.log(`PROBLEM ${r.frames} frames counted`) }
  if (r.ratio !== 1.5) { bad++; console.log('PROBLEM the ratio moved') }
  if (!inScene.length) { bad++; console.log('PROBLEM no scene draws seen') }
  console.log(`TOTAL ${draws.length} draws, ${Math.round(sum(draws, 'tris'))} triangles, ${(sum(draws, 'px') / screen).toFixed(2)} screens shaded | scene ${inScene.length} draws, ${Math.round(sum(inScene, 'tris'))} tris, ${(sum(inScene, 'px') / screen).toFixed(2)} screens | other passes ${rest.length} draws, ${(sum(rest, 'px') / screen).toFixed(2)} screens | software ${sum(draws, 'ms').toFixed(0)} ms`)
  for (const [k, g] of group(inScene, tidy).slice(0, 24)) console.log(`  ${(g.px / screen).toFixed(3).padStart(7)} screens ${String(g.draws).padStart(4)} draws ${String(Math.round(g.tris)).padStart(8)} tris ${g.ms.toFixed(1).padStart(7)} ms  deepest ${g.most} covers ${(g.cover / screen).toFixed(3)} over ${(g.under / screen).toFixed(3)} already shaded  ${k}`)
  for (const [k, g] of group(rest, (d) => `pass ${d.target} ${d.material}${d.path ? ` ${d.path}` : ''}`)) console.log(`  ${(g.px / screen).toFixed(3).padStart(7)} screens ${String(g.draws).padStart(4)} draws ${String(Math.round(g.tris)).padStart(8)} tris ${g.ms.toFixed(1).padStart(7)} ms  deepest ${g.most} covers ${(g.cover / screen).toFixed(3)} over ${(g.under / screen).toFixed(3)} already shaded  ${k}`)
  for (const [k, o] of r.others) console.log(`  other canvas ${k}: ${o.draws} draws ${Math.round(o.tris)} tris `)
  for (const m of mem) console.log(`  memory ${m.main ? 'MAIN VIEW' : 'other'} ${m.canvas}${m.lost ? ' lost' : ''}: textures ${MB(m.textures)} MB, renderbuffers ${MB(m.renderbuffers)} MB, geometry ${MB(m.buffers)} MB`)
  const main = mem.find((m) => m.main)
  if (main) for (const [n, what] of main.list.slice(0, 14)) console.log(`      ${MB(n)} MB ${what}`)
  all.push({ name, skiff: SKIFF, canvas: r.canvas, st, s, draws: r.draws, others: r.others, mem })
  writeFileSync(`${OUT}/cost-${SKIFF}-${ONLY.join('-')}.json`, JSON.stringify(all))
}

const place = (page, where) => page.evaluate(async (where) => {
  const { coordPlace } = await import('/src/lib/coordRoute.ts')
  const { BLOCK_101_ROOT } = await import('/src/demo/script.ts')
  const { terrainNibble } = await import('/src/lib/nebulaField.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
  const { position, plane } = coordPlace(BLOCK_101_ROOT)
  let p = { x: position.x, y: (position.y & ~31n) + 6n, z: position.z }
  if (where === 'nebula') {
    // As ship-nebula-flight.mjs finds it: the strongest cloud near block 101, from 250 blocks short of its middle.
    const b0 = [position.x >> 9n, position.y >> 9n, position.z >> 9n], nib = (x, y, z, b) => terrainNibble(x, y, z, plane, b), D = 250n
    let best = null
    for (let r = 0; r <= 60 && !best; r++) for (let dy = -2; dy <= 2 && !best; dy++) for (let dz = -r; dz <= r && !best; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
      const x = (b0[0] + BigInt(dx)) << 9n, y = (b0[1] + BigInt(dy)) << 9n, z = (b0[2] + BigInt(dz)) << 9n
      if (x < 0n || y < 0n || z < 1024n) continue
      const a = nib(x, y, z, 11)
      if ((a !== 4 && a !== 0) || nib(x, y, z, 9) !== a) continue
      best = { x: x + 256n, y: y + 256n, z: z + 256n - D }; break
    }
    if (!best) return 'no cloud found'
    p = best
  }
  cs.setState({ position: p, cursor: { ...p }, anchor: { ...p }, scaleExp: 0, plane, anchorPlane: plane, headPlane: plane })
  return 'placed'
}, where)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const where of ONLY) {
    const { ctx, page } = await open(browser)
    console.log(`\n##### ${where}: ${await place(page, where)}`)
    await go(page, where !== 'ground')
    if (where === 'over') { await setPos(page, 40); await page.waitForTimeout(3000) }
    const laid = () => lay(page, where === 'over', where === 'over' ? 2 : 1)
    console.log(`laid ${await laid()} chunks`)
    const facing = async () => {
      if (where === 'nebula') await page.evaluate(async () => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0.02, z: 1 }))
      else await look(page, where === 'over' ? -0.25 : -0.12, 0.6)
    }
    await facing(); await page.waitForTimeout(2000); await keep(page)
    if (where === 'ground') { await far(page, 0); await settle(page); await scene(page, `${where}-walk-far0`); await far(page, 8) }
    await settle(page)
    await scene(page, `${where}-walk`)
    const s = await seat(page)
    console.log(`SEAT ${JSON.stringify(s)}`)
    if (!/skiff/i.test(s.seated)) { bad++; console.log('PROBLEM not in the Skiff') }
    if (where === 'ground') console.log(`BAKE ${JSON.stringify(await page.evaluate(async () => { const m = await import('/src/lib/ships/skiff/sky.ts'); const out = []; for (let k = 0; k < 2; k++) for (const [size, blur] of m.SKY_LEVELS) { const t = performance.now(); m.bakeSkyFaces(size, blur); out.push([size, Math.round(performance.now() - t)]) } return out }))} ms by side of a face, twice`)
    const fly = async (name, burn) => {
      await home(page, laid); await facing()
      await ship(page, 'setThrottle', 2); if (burn) await ship(page, 'holdBurn', true)
      await scene(page, `${where}-${name}`)
      if (burn) await ship(page, 'holdBurn', false)
    }
    await fly('seat-cruise', false)
    await home(page, laid); await view(page)
    await fly('behind-cruise', false)
    if (where === 'ground') await fly('behind-burn', true)
    await ctx.close()
  }
} finally { await browser.close() }
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
