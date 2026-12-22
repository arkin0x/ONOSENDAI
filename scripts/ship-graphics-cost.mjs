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
 *   node scripts/ship-graphics-cost.mjs http://localhost:5400/ <out dir>      ONLY=ground,over,nebula  SKIFF=full|simple  SHIP=skiff|sailfin
 *   ONCE=0: the hull drawn as it was before look/hullOnce.ts, its depth not laid down first (that draw is still made, and leaves nothing)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5400/'
const OUT = process.argv[3] ?? 'ship-graphics-cost'
const ONLY = (process.env.ONLY ?? 'ground').split(',')
const SKIFF = process.env.SKIFF ?? 'full'
const SHIP = process.env.SHIP ?? 'skiff'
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

async function open(browser, given = null) {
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
  const sk = given ?? generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  // The resolution stays where a phone starts: the governor hears nothing, from its first frame.
  await page.route(/\/src\/scene\/renderBudget\.ts/, async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: `${await res.text()}\n;DprGovernor.prototype.frame = () => null;` }) })
  if (process.env.ONCE === '0') await page.route(/\/src\/lib\/ships\/look\/hullOnce\.ts/, async (route) => { const res = await route.fetch(), was = await res.text(), body = was.replace('colorWrite: false', 'colorWrite: false, depthWrite: false'); if (body === was) { bad++; console.log('PROBLEM the depth draw was not found') } await route.fulfill({ response: res, body }) })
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
/** Where the camera, your eye and the ship seen from outside are, render space: a count of an empty picture says nothing. */
const poses = (page) => page.evaluate(async () => {
  const c = window.__camera, { followCam: f } = await import('/src/scene/followCam.ts'), r = (v) => [v.x, v.y, v.z].map((n) => Math.round(n * 10) / 10)
  let ship = null
  window.__scene.traverse((o) => { if (o.name === 'ship-outside') { o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements; ship = { at: r({ x: e[12], y: e[13], z: e[14] }), children: o.children.map((k) => k.visible) } } })
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), l = (await import('/src/lib/ships/flight.ts')).shipFlight
  return { camera: r(c.position), faces: r({ x: -c.matrixWorld.elements[8], y: -c.matrixWorld.elements[9], z: -c.matrixWorld.elements[10] }), applied: f.applied, eye: r(f.eye), distance: f.distance, ship, speed: l.speed, atHead: cs.atHead(), walking: cs.walking }
})
const ship = (page, what, ...args) => page.evaluate(async ([what, args]) => { (await import('/src/store/useShip.ts'))[what](...args) }, [what, args])
const far = (page, n) => page.evaluate(async (n) => (await import('/src/terrain/farTerrain.ts')).setFarReach(n), n)
const view = async (page) => { await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView()); await page.waitForTimeout(4000) }

/** Behind the ship, but in a tight place, where the camera slides into the seat (owner, 2026-12-21): up into the open, where the picture from behind can be taken. */
const outOfTight = async (page) => {
  const out = () => page.evaluate(async () => (await import('/src/scene/followCam.ts')).followCam.applied)
  for (let i = 0; i < 5 && !(await out()); i++) {
    console.log('no room behind the ship here: up into the open')
    await page.evaluate(async () => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0.1, y: 1, z: 0.1 })); await page.waitForTimeout(1500)
    await ship(page, 'setThrottle', 2); await page.waitForTimeout(6000); await ship(page, 'allStop'); await page.waitForTimeout(4000)
  }
}

/** Into the ship, and how long the page stood still for it. */
const seat = (page) => page.evaluate(async (id) => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain
  const { pressSlot } = await import('/src/terrain/Hotbar.tsx')
  const { useShip } = await import('/src/store/useShip.ts')
  const { shipKind } = await import('/src/lib/ships/shipDef.ts')
  const i = t.getState().inventory.hotbar.indexOf(shipKind(id).itemId)
  if (i < 0) return { seated: 'no ship on the bar' }
  const gaps = async (ms) => { const out = []; let last = performance.now(); const t0 = last; while (last - t0 < ms) { await new Promise((r) => requestAnimationFrame(r)); const n = performance.now(); out.push(n - last); last = n } return out.sort((a, b) => b - a).slice(0, 4).map(Math.round) }
  const before = await gaps(6000)
  pressSlot(i)
  const during = await gaps(9000)
  const after = await gaps(6000)
  return { seated: useShip.getState().seated?.id ?? 'not seated', before, during, after }
}, SHIP)

const MB = (n) => Math.round((n / 1048576) * 10) / 10
async function scene(page, name) {
  await page.waitForTimeout(1500)
  const r = await page.evaluate(() => window.__oneFrame())
  const s = await stats(page)
  const st = await page.evaluate(async () => { const f = await import('/src/store/followView.ts'); const sh = (await import('/src/store/useShip.ts')).useShip.getState(); let sk = null; try { sk = (await import('/src/lib/ships/skiff/check.ts')).skiffState } catch {} ; return { seated: sh.seated?.id ?? null, step: sh.step, outside: f.useFollowView.getState().outside, skiff: sk && { cockpit: sk.cockpit, outside: sk.outside } } })
  const mem = await page.evaluate(() => window.__mem())
  await page.screenshot({ path: `${OUT}/${SHIP}-${SKIFF}-${name}.png`, timeout: 120000 }).catch((e) => console.log(`no picture of ${name}: ${e.message.split('\n')[0]}`))
  const draws = r.draws.filter((d) => d.clear === undefined)
  const [W, H] = r.canvas, screen = W * H
  const sum = (a, k) => a.reduce((x, d) => x + (d[k] ?? 0), 0)
  const inScene = draws.filter((d) => d.target !== 'canvas' && d.w > 450 && /x\d+ x\d/.test(d.target))
  const rest = draws.filter((d) => !inScene.includes(d))
  const group = (list, key) => { const m = new Map(); for (const d of list) { const k = key(d); const g = m.get(k) ?? { draws: 0, tris: 0, px: 0, ms: 0, most: 0 }; g.draws++; g.tris += d.tris; g.px += d.px ?? 0; g.ms += d.ms ?? 0; g.most = Math.max(g.most, d.most ?? 0); g.cover = (g.cover ?? 0) + (d.cover ?? 0); g.under = (g.under ?? 0) + (d.under ?? 0); m.set(k, g) } return [...m].sort((a, b) => b[1].px - a[1].px) }
  const tidy = (d) => `${(d.path || '(unnamed)').replace(/terrain-chunk-[^ ]*?(-clear)?(?= |$)/g, 'terrain-chunk$1')} | ${d.type} ${d.material} order ${d.order ?? '-'}${d.blend ? ' blended' : ''}`
  console.log(`\n=== ${name} (${SKIFF}) canvas ${W}x${H} ratio ${r.ratio} ${JSON.stringify(st)} ${JSON.stringify(s)}`)
  console.log(`  ${JSON.stringify(await poses(page))}`)
  if (await page.evaluate(() => window.__camera.position.length() > 1e5)) { bad++; console.log('PROBLEM the camera is far from you') }
  if (/behind/.test(name) && !inScene.some((d) => /ship-outside/.test(d.path) && d.cover > 500)) { bad++; console.log('PROBLEM the ship is not in the picture') }
  if (r.errors.length) { bad++; console.log(`PROBLEM ${r.errors.join(' / ')}`) }
  if (r.frames !== 1) { bad++; console.log(`PROBLEM ${r.frames} frames counted`) }
  // 1.25 where many chunks are up is the app's own (scene/renderBudget.ts SOFT_DPR).
  if (r.ratio !== 1.5 && r.ratio !== 1.25) { bad++; console.log('PROBLEM the ratio moved') }
  if (!inScene.length) { bad++; console.log('PROBLEM no scene draws seen') }
  console.log(`TOTAL ${draws.length} draws, ${Math.round(sum(draws, 'tris'))} triangles, ${(sum(draws, 'px') / screen).toFixed(2)} screens shaded | scene ${inScene.length} draws, ${Math.round(sum(inScene, 'tris'))} tris, ${(sum(inScene, 'px') / screen).toFixed(2)} screens | other passes ${rest.length} draws, ${(sum(rest, 'px') / screen).toFixed(2)} screens | software ${sum(draws, 'ms').toFixed(0)} ms`)
  for (const [k, g] of group(inScene, tidy).slice(0, 24)) console.log(`  ${(g.px / screen).toFixed(3).padStart(7)} screens ${String(g.draws).padStart(4)} draws ${String(Math.round(g.tris)).padStart(8)} tris ${g.ms.toFixed(1).padStart(7)} ms  deepest ${g.most} covers ${(g.cover / screen).toFixed(3)} over ${(g.under / screen).toFixed(3)} already shaded  ${k}`)
  for (const [k, g] of group(rest, (d) => `pass ${d.target} ${d.material}${d.path ? ` ${d.path}` : ''}`)) console.log(`  ${(g.px / screen).toFixed(3).padStart(7)} screens ${String(g.draws).padStart(4)} draws ${String(Math.round(g.tris)).padStart(8)} tris ${g.ms.toFixed(1).padStart(7)} ms  deepest ${g.most} covers ${(g.cover / screen).toFixed(3)} over ${(g.under / screen).toFixed(3)} already shaded  ${k}`)
  for (const [k, o] of r.others) console.log(`  other canvas ${k}: ${o.draws} draws ${Math.round(o.tris)} tris `)
  for (const m of mem) console.log(`  memory ${m.main ? 'MAIN VIEW' : 'other'} ${m.canvas}${m.lost ? ' lost' : ''}: textures ${MB(m.textures)} MB, renderbuffers ${MB(m.renderbuffers)} MB, geometry ${MB(m.buffers)} MB`)
  const main = mem.find((m) => m.main)
  if (main) for (const [n, what] of main.list.slice(0, 14)) console.log(`      ${MB(n)} MB ${what}`)
  all.push({ name, skiff: SKIFF, canvas: r.canvas, st, s, draws: r.draws, others: r.others, mem })
  writeFileSync(`${OUT}/cost-${SHIP}-${SKIFF}-${ONLY.join('-')}.json`, JSON.stringify(all))
}

/**
 * Nobody is moved by hand: where a page's chain does not say it stands, the first step it proves takes it back, and the
 * camera with it. So each place is measured where a throwaway key spawns, and for the nebula a key is looked for whose
 * spawn has a strong cloud ahead (+Z), as ship-nebula-flight.mjs tells one: both of its coarse nibbles at one end.
 */
async function nebulaKey(page) {
  for (let batch = 0; batch < 400; batch++) {
    const keys = Array.from({ length: 200 }, () => generateSecretKey())
    const at = await page.evaluate(async (pks) => {
      const [{ terrainNibble: nib }, core] = await Promise.all([import('/src/lib/nebulaField.ts'), import('/src/lib/coordFast.ts')])
      return pks.findIndex((pk) => {
        const p = core.xyzOfHex(pk), { plane } = p, z = p.z + 200n, a = nib(p.x, p.y, z, plane, 11)
        return (a === 4 || a === 0) && nib(p.x, p.y, z, plane, 9) === a && nib(p.x, p.y, p.z, plane, 11) === 2
      })
    }, keys.map((k) => getPublicKey(k)))
    if (at >= 0) return keys[at]
  }
  return null
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const where of ONLY) {
    let { ctx, page } = await open(browser)
    console.log(`\n##### ${where}`)
    if (where === 'nebula') {
      const key = await nebulaKey(page)
      await ctx.close()
      if (!key) { bad++; console.log('PROBLEM no key spawns facing a cloud'); continue }
      ;({ ctx, page } = await open(browser, key))
    }
    await go(page, where !== 'ground')
    const laid = () => lay(page, where === 'over', where === 'over' ? 2 : 1)
    console.log(`laid ${await laid()} chunks`)
    const facing = async () => {
      await page.evaluate(async ([x, y, z]) => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x, y, z }), where === 'nebula' ? [0, 0.02, 1] : [0.56, where === 'over' ? -0.25 : -0.12, 0.83])
    }
    // On foot, the fall to the ground just marked.
    await facing(); await page.waitForTimeout(where === 'ground' ? 20000 : 2000)
    if (where === 'ground') { await far(page, 0); await settle(page); await scene(page, `${where}-walk-far0`); await far(page, 8) }
    await settle(page)
    await scene(page, `${where}-walk`)
    const s = await seat(page)
    console.log(`SEAT ${JSON.stringify(s)}`)
    if (s.seated !== SHIP) { bad++; console.log(`PROBLEM not in the ${SHIP}`) }
    if (where === 'ground') console.log(`BAKE ${JSON.stringify(await page.evaluate(async () => { const m = await import('/src/lib/ships/skiff/sky.ts'); const out = []; for (let k = 0; k < 2; k++) for (const [size, blur] of m.SKY_LEVELS) { const t = performance.now(); m.bakeSkyFaces(size, blur); out.push([size, Math.round(performance.now() - t)]) } return out }))} ms by side of a face, twice`)
    const fly = async (name, burn) => {
      // Never put back by hand: the ship stops where it is, and the ground is marked there.
      await ship(page, 'allStop'); await page.waitForTimeout(2500); await laid(); await settle(page); if (/behind/.test(name)) await outOfTight(page); await facing(); await page.waitForTimeout(1500)
      await ship(page, 'setThrottle', 2); if (burn) await ship(page, 'holdBurn', true)
      await scene(page, `${where}-${name}`)
      if (burn) await ship(page, 'holdBurn', false)
    }
    await fly('seat-cruise', false)
    await ship(page, 'allStop'); await page.waitForTimeout(1500); await view(page)
    await fly('behind-cruise', false)
    if (where === 'ground') await fly('behind-burn', true)
    await ctx.close()
  }
} finally { await browser.close() }
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
