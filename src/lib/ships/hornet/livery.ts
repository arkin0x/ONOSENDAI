// @ts-nocheck
/**
 * livery.ts - the Cyber Hornet's livery as it was designed (onosendai/cyber-hornet-2026-12-29): one picture of its sides
 * and its plan, drawn with a small pen of race and engineering marks, that the painted panels wear (kit.ts wear). Kept as
 * the approved study drew it; model.ts calls it.
 */
import * as THREE from 'three'

const STEEL = '#aeb6c2'

/** The livery: `draw(pen, view)` paints the right side, the left side and the plan, bike z across. */
export function makeLivery(spec, draw) {
  const W = 4096, H = 2046, R = H / 3
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')
  const { z0, z1, yh, xw } = spec
  const sx = W / (z1 - z0)
  const pen = (view, mirror) => {
    const p = {
      ctx, view, z0, z1, yh, xw,
      fill(color) { ctx.fillStyle = color; ctx.fillRect(z0, view === 'top' ? -xw : 0, z1 - z0, view === 'top' ? 2 * xw : yh) },
      poly(pts, color, stroke, lw = 0.01) { ctx.beginPath(); pts.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.closePath(); if (color) { ctx.fillStyle = color; ctx.fill() } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke() } },
      line(pts, color, lw = 0.008, dash) { ctx.beginPath(); pts.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash(dash ?? []); ctx.stroke(); ctx.setLineDash([]) },
      dot(a, b, r, color) { ctx.beginPath(); ctx.ellipse(a, b, r, r, 0, 0, 7); ctx.fillStyle = color; ctx.fill() },
      /** Text `size` units tall, readable on this picture's side of the bike. rot in radians. */
      text(str, a, b, size, color, o = {}) {
        ctx.save(); ctx.translate(a, b); ctx.rotate(o.rot ?? 0)
        const k = size / 100
        // The right side is seen mirrored (nose to the right of the eye), the left side straight; y is up in bike units.
        ctx.scale(mirror ? -k : k, view === 'top' ? k : -k)
        ctx.font = `${o.weight ?? 700} 100px ${o.font ?? "'Monaspace Argon', 'DejaVu Sans Mono', monospace"}`
        ctx.textAlign = o.align ?? 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = color
        if (o.track) ctx.letterSpacing = `${o.track}px`
        ctx.fillText(str, 0, 0); ctx.restore()
      },
      /** Danger lines: stepped parallel stripes at 45 degrees inside a box. */
      danger(a, b, w, h, color, n = 6, lean = 1) {
        ctx.save(); ctx.beginPath(); ctx.rect(a, b, w, h); ctx.clip()
        const step = w / n
        for (let i = -2; i < n + 2; i++) { const s = a + i * step; p.poly([[s, b], [s + step * 0.5, b], [s + step * 0.5 + h * lean, b + h], [s + h * lean, b + h]], color) }
        ctx.restore()
      },
      /** Honeycomb cells inside a polygon. */
      comb(pts, r, color, lw = 0.006, fillEvery = 0, fillColor = color) {
        ctx.save(); ctx.beginPath(); pts.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.closePath(); ctx.clip()
        const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1])
        const dx = r * 1.5, dy = r * Math.sqrt(3)
        let col = 0
        for (let a = Math.min(...xs) - r; a < Math.max(...xs) + r; a += dx, col++) {
          let row = 0
          for (let b = Math.min(...ys) - r + (col % 2 ? dy / 2 : 0); b < Math.max(...ys) + r; b += dy, row++) {
            const hex = []
            for (let k = 0; k < 6; k++) hex.push([a + r * 0.86 * Math.cos((k * Math.PI) / 3), b + r * 0.86 * Math.sin((k * Math.PI) / 3)])
            p.poly(hex, fillEvery && (col * 7 + row * 3) % fillEvery === 0 ? fillColor : null, color, lw)
          }
        }
        ctx.restore()
      },
      /** The owner's triangle mark: an outlined triangle, a dot in each corner, three dots outside. */
      tri(a, b, r, color, rot = 0, lw = 0.008) {
        const pt = (k, rr) => [a + rr * Math.sin(rot + (k * 2 * Math.PI) / 3), b + rr * Math.cos(rot + (k * 2 * Math.PI) / 3)]
        p.poly([pt(0, r), pt(1, r), pt(2, r)], null, color, lw)
        for (let k = 0; k < 3; k++) { const q = pt(k, r * 0.58); p.dot(q[0], q[1], r * 0.07, color); const o2 = pt(k + 0.5, r * 0.95); p.dot(o2[0], o2[1], r * 0.06, color) }
      },
      /** A row of ticks (a bar code of sorts). */
      ticks(a, b, w, h, color, seed = 1) { let s = seed; let x = a; while (x < a + w) { s = (s * 16807) % 2147483647; const tw = (0.004 + (s % 5) * 0.003); ctx.fillStyle = color; ctx.fillRect(x, b, tw, h); x += tw + 0.006 + ((s >> 3) % 3) * 0.004 } },
      /** A vent: dark slots with a bright lip. */
      vent(a, b, w, h, n = 5, lean = 0.4, dark = '#020203', lip = STEEL) { const step = w / n; for (let i = 0; i < n; i++) { const s = a + i * step; p.poly([[s, b], [s + step * 0.55, b], [s + step * 0.55 + h * lean, b + h], [s + h * lean, b + h]], dark, lip, 0.004) } },
    }
    return p
  }
  // Right side (rows 0..R), left side (R..2R): bike z across, y up.
  for (const [i, view, mirror] of [[0, 'right', true], [1, 'left', false]]) {
    ctx.save(); ctx.beginPath(); ctx.rect(0, i * R, W, R); ctx.clip()
    ctx.setTransform(sx, 0, 0, -R / yh, -z0 * sx, (i + 1) * R)
    draw(pen(view, mirror), 'side'); ctx.restore(); ctx.setTransform(1, 0, 0, 1, 0, 0)
  }
  // Plan (2R..3R): bike z across, x down.
  ctx.save(); ctx.beginPath(); ctx.rect(0, 2 * R, W, R); ctx.clip()
  ctx.setTransform(sx, 0, 0, R / (2 * xw), -z0 * sx, 2 * R + R / 2)
  draw(pen('top', false), 'top'); ctx.restore(); ctx.setTransform(1, 0, 0, 1, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.flipY = false
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  return { tex, canvas: c, spec }
}

