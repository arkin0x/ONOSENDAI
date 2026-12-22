/**
 * streakWidth.mjs - how wide the streaks into a well are on the screen right now (src/scene/WellCurrent.tsx), counted in
 * the pixels they fill: each one drawn alone and solid, and measured square across its length. And the widths as they
 * were until 2026-12-22, for a before and after of the very same moment.
 */
const NOW = /min\((clamp\(uWide, uPx \* away \* 0\.75, uPx \* away \* 1\.5\)), uPx \* 1\.5 \* -c\.z \* length\(side\.xy\)\)/

/** The shader as it was (true) or is (false), from the next frame drawn. */
export const wearStreaks = (page, before) => page.evaluate(([before, re]) => {
  const m = window.__scene.getObjectByName('well-current').material
  window.__streaksNow ??= m.vertexShader
  const old = window.__streaksNow.replace(new RegExp(re), '$1')
  if (old === window.__streaksNow) throw new Error('the width is not where this looks for it')
  m.vertexShader = before ? old : window.__streaksNow
  m.needsUpdate = true
}, [before, NOW.source])

/** How many streaks were measured, the widest, and how many are over three pixels (counted whole pixels leave half a one of doubt). */
export const streakWidths = (page) => page.evaluate(async () => {
  const { WebGLRenderTarget } = await import('/@id/three')
  const gl = window.__gl, cam = window.__camera, mesh = window.__scene.getObjectByName('well-current')
  if (!mesh?.visible) return { n: 0, widest: 0, over: 0 }
  const W = innerWidth, H = innerHeight, geo = mesh.geometry, n = geo.instanceCount
  const Target = window.__streakTarget ??= new WebGLRenderTarget(W, H)
  const was = { shader: mesh.material.fragmentShader, target: gl.getRenderTarget(), mask: cam.layers.mask, mine: mesh.layers.mask, bg: window.__scene.background, auto: gl.autoClear, shadow: gl.shadowMap.autoUpdate }
  const kept = ['aHead', 'aTail', 'aAlpha'].map((k) => [geo.attributes[k], geo.attributes[k].array.slice()])
  mesh.material.fragmentShader = 'void main() { gl_FragColor = vec4(1.0); }'; mesh.material.needsUpdate = true
  mesh.layers.set(9); cam.layers.set(9); window.__scene.background = null
  const buf = new Uint8Array(4 * W * H), widths = []
  try {
    for (let i = 0; i < n; i++) {
      for (const [a, all] of kept) { const s = a.itemSize; for (let c = 0; c < s; c++) a.array[c] = all[i * s + c]; a.needsUpdate = true }
      if (kept[2][1][i] <= 0.01) continue
      geo.instanceCount = 1
      gl.setRenderTarget(Target); gl.setClearColor(0, 0); gl.clear(true, true, true); gl.render(window.__scene, cam)
      gl.readRenderTargetPixels(Target, 0, 0, W, H, buf)
      const px = []
      for (let k = 0; k < W * H; k++) if (buf[4 * k + 3] > 127) px.push([k % W, (k / W) | 0])
      if (px.length < 12) continue
      // Along its length and square across it, by the spread of its own pixels.
      const mx = px.reduce((t, p) => t + p[0], 0) / px.length, my = px.reduce((t, p) => t + p[1], 0) / px.length
      let xx = 0, xy = 0, yy = 0
      for (const [x, y] of px) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2 }
      const a = 0.5 * Math.atan2(2 * xy, xx - yy), c = Math.cos(a), s = Math.sin(a), rows = new Map()
      let lo = Infinity, hi = -Infinity
      for (const [x, y] of px) { const u = (x - mx) * c + (y - my) * s, v = Math.round(u / 4); lo = Math.min(lo, u); hi = Math.max(hi, u); rows.set(v, (rows.get(v) ?? 0) + 1) }
      if (hi - lo < 16) continue
      // Pixels in every four along it: its width there. The ends are cut slantwise.
      const inner = [...rows].filter(([v]) => v * 4 > lo + 4 && v * 4 < hi - 4).map(([, k]) => k / 4)
      if (inner.length) widths.push(Math.max(...inner))
    }
  } finally {
    for (const [a, all] of kept) { a.array.set(all); a.needsUpdate = true }
    geo.instanceCount = n; mesh.material.fragmentShader = was.shader; mesh.material.needsUpdate = true
    mesh.layers.mask = was.mine; cam.layers.mask = was.mask; window.__scene.background = was.bg
    gl.setRenderTarget(was.target)
  }
  return { n: widths.length, widest: +Math.max(0, ...widths).toFixed(2), over: widths.filter((w) => w > 3.6).length }
})
