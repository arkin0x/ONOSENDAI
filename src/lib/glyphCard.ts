/**
 * glyphCard.ts: a cairn's glyphs as a picture to keep or hand on (owner,
 * 2026-12-19: "when you have a glyph of a saved place, you should be able to
 * press a download icon button to download an image of the glyphs. the image
 * should show the glyphes, the bytes, and have the ONOSENDAI logo in one
 * corner and glyphbyte.dev in another corner and the onosendai/G/ link in
 * another place").
 *
 * One PNG, CARD_W by CARD_H, drawn on a canvas in the HUD's dark: the six
 * GlyphByte glyphs as the reference renderer draws a row (hud/ui/Glyph.tsx,
 * the same shapes and geometry: the frames at a pitch of 1.35, the underline
 * under them with its fat start dot at the left), each glyph's byte as hex
 * under it, the ONOSENDAI wordmark top left, glyphbyte.dev top right, and
 * the /G/ link that looks the glyphs up along the bottom. Nothing else: no
 * name, no coordinate, nothing of whoever saved the place.
 *
 * drawGlyphCard only draws, on whatever context it is given, so a test reads
 * what it wrote. saveGlyphCard is the press: it draws, makes the PNG and
 * hands it to the browser as a download; where a link cannot download (an
 * old iOS Safari) the picture opens in a tab, to be kept from there.
 */

import { CAIRN_GLYPHS, glyphLink, idBytes } from './cairn'
import { DOT_CORNERS, DOT_OFFSET, DOT_RADIUS, GLYPH_ICONS, ICON_SCALE } from './glyphbyte/shapes'

export const CARD_W = 1600
export const CARD_H = 900
/** The site the glyph alphabet is published on, printed on the card. */
export const GLYPHBYTE_SITE = 'glyphbyte.dev'
/** The wordmark, as the HUD's header draws it (hud/Hud.tsx): 1969 by 354. */
export const LOGO_SRC = '/logo.png'
const LOGO_RATIO = 354 / 1969

const FONT = '"Monaspace Argon", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'
const CYAN = '0, 229, 255'
/** One glyph's frame, in pixels, and the row's geometry in frames (hud/ui/Glyph.tsx GlyphRow). */
const FRAME = 150
const PITCH = 1.35
const LINE = 0.045
const ROW_TOP = 292

/** The cairn's first 6 bytes as hex, the name the picture and its link go by. */
export function glyphCardHex(idHex: string): string {
  return idHex.slice(0, CAIRN_GLYPHS * 2).toLowerCase()
}

/** The file the picture is saved as. */
export function glyphCardName(idHex: string): string {
  return `onosendai-glyph-${glyphCardHex(idHex)}.png`
}

/** The /G/ link as it is printed: the site and the path, no scheme and no www. */
export function glyphCardLink(idHex: string): string {
  return glyphLink(idHex).replace(/^https?:\/\/(?:www\.)?/i, '')
}

/** Each glyph's byte as it is printed under it: two lowercase hex characters. */
export function glyphCardBytes(idHex: string): string[] {
  return idBytes(idHex).map((b) => b.toString(16).padStart(2, '0'))
}

type Ctx = CanvasRenderingContext2D

/** The house chamfer as a path: the top-left and bottom-right corners cut by `cut`. */
function chamfer(ctx: Ctx, x: number, y: number, w: number, h: number, cut: number): void {
  ctx.beginPath()
  ctx.moveTo(x + cut, y)
  ctx.lineTo(x + w, y)
  ctx.lineTo(x + w, y + h - cut)
  ctx.lineTo(x + w - cut, y + h)
  ctx.lineTo(x, y + h)
  ctx.lineTo(x, y + cut)
  ctx.closePath()
}

/** One glyph, its frame's centre at (cx, cy), `s` pixels square. */
function drawGlyph(ctx: Ctx, byte: number, cx: number, cy: number, s: number): void {
  ctx.strokeRect(cx - s / 2, cy - s / 2, s, s)
  for (const stroke of GLYPH_ICONS[(byte >> 4) & 15].strokes) {
    ctx.beginPath()
    stroke.points.forEach(([x, y], i) => {
      const px = cx + x * ICON_SCALE * s
      const py = cy + y * ICON_SCALE * s
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    })
    if (stroke.closed) ctx.closePath()
    ctx.stroke()
  }
  for (const c of DOT_CORNERS) {
    if (!(byte & c.bit)) continue
    ctx.beginPath()
    ctx.arc(cx + c.dx * DOT_OFFSET * s, cy + c.dy * DOT_OFFSET * s, DOT_RADIUS * s, 0, Math.PI * 2)
    ctx.fill()
  }
}

/**
 * Draw the card for the cairn `idHex` on `ctx`, CARD_W by CARD_H. `logo` is
 * the wordmark's picture; without one (it did not load) the word is written.
 */
export function drawGlyphCard(ctx: Ctx, idHex: string, logo: CanvasImageSource | null = null): void {
  const W = CARD_W
  const H = CARD_H
  const bytes = idBytes(idHex)
  const hex = glyphCardBytes(idHex)

  // The dark: near-black blue, a faint glow behind the glyphs, a fine grid, darker at the edges.
  ctx.fillStyle = '#03070c'
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W / 2, 400, 40, W / 2, 400, 900)
  glow.addColorStop(0, `rgba(${CYAN}, 0.13)`)
  glow.addColorStop(0.45, `rgba(${CYAN}, 0.04)`)
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = `rgba(${CYAN}, 0.045)`
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = 50; x < W; x += 50) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H) }
  for (let y = 50; y < H; y += 50) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5) }
  ctx.stroke()
  const edge = ctx.createRadialGradient(W / 2, H / 2, 500, W / 2, H / 2, 1000)
  edge.addColorStop(0, 'rgba(0, 0, 0, 0)')
  edge.addColorStop(1, 'rgba(0, 0, 0, 0.7)')
  ctx.fillStyle = edge
  ctx.fillRect(0, 0, W, H)

  // The frame: the house chamfer, a bright line and a faint one inside it.
  ctx.lineJoin = 'miter'
  ctx.strokeStyle = `rgba(${CYAN}, 0.7)`
  ctx.lineWidth = 3
  chamfer(ctx, 34, 34, W - 68, H - 68, 54)
  ctx.stroke()
  ctx.strokeStyle = `rgba(${CYAN}, 0.2)`
  ctx.lineWidth = 1
  chamfer(ctx, 46, 46, W - 92, H - 92, 50)
  ctx.stroke()

  // Top left, the wordmark; top right, where the glyphs come from.
  const logoW = 430
  if (logo) ctx.drawImage(logo, 96, 92, logoW, logoW * LOGO_RATIO)
  ctx.textBaseline = 'alphabetic'
  if (!logo) {
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'left'
    ctx.font = `700 54px ${FONT}`
    ctx.fillText('ONOSENDAI', 96, 142)
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
  ctx.textAlign = 'right'
  ctx.font = `700 36px ${FONT}`
  ctx.fillText(GLYPHBYTE_SITE, W - 96, 136)

  // The six glyphs, white with a cyan glow, as a GlyphByte row.
  const left = (W - ((bytes.length - 1) * PITCH + 1) * FRAME) / 2
  const cy = ROW_TOP + FRAME / 2
  const under = ROW_TOP + 1.22 * FRAME
  ctx.save()
  ctx.strokeStyle = '#ffffff'
  ctx.fillStyle = '#ffffff'
  ctx.lineWidth = LINE * FRAME
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.shadowColor = `rgba(${CYAN}, 0.85)`
  ctx.shadowBlur = 22
  bytes.forEach((b, i) => drawGlyph(ctx, b, left + (i * PITCH + 0.5) * FRAME, cy, FRAME))
  const x0 = left - 0.4 * FRAME
  const x1 = left + ((bytes.length - 1) * PITCH + 1 + 0.55) * FRAME
  ctx.beginPath()
  ctx.moveTo(x0, under)
  ctx.lineTo(x1, under)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x0, under, 0.13 * FRAME, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Each glyph's byte under it.
  ctx.fillStyle = '#9ff3ff'
  ctx.textAlign = 'center'
  ctx.font = `700 46px ${FONT}`
  hex.forEach((h, i) => ctx.fillText(h, left + (i * PITCH + 0.5) * FRAME, under + 84))

  // The link that looks them up, along the bottom, in a chamfered plate.
  const link = glyphCardLink(idHex)
  ctx.font = `700 50px ${FONT}`
  const plateW = Math.min(W - 240, Math.max(760, ctx.measureText(link).width + 120))
  const plateY = 690
  const plateH = 104
  ctx.fillStyle = 'rgba(2, 10, 16, 0.86)'
  chamfer(ctx, (W - plateW) / 2, plateY, plateW, plateH, 22)
  ctx.fill()
  ctx.strokeStyle = `rgba(${CYAN}, 0.55)`
  ctx.lineWidth = 2
  chamfer(ctx, (W - plateW) / 2, plateY, plateW, plateH, 22)
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.fillText(link, W / 2, plateY + 69)
}

// -- the press -------------------------------------------------------------------

export type CardSaved = 'saved' | 'opened' | 'failed'

/** The browser, as the press needs it. */
export interface CardEnv {
  canvas: () => HTMLCanvasElement | null
  /** The wordmark, or null when it does not load. */
  logo: () => Promise<CanvasImageSource | null>
  /** The card's font, ready to draw with (or not: the system's monospace then). */
  fonts: () => Promise<void>
  toBlob: (canvas: HTMLCanvasElement) => Promise<Blob | null>
  objectUrl: (blob: Blob) => string
  revoke: (url: string) => void
  /** Whether a link's `download` saves a file here (not on an old iOS Safari). */
  canDownload: () => boolean
  /** Follow `href`: as a download named `name`, or (null) in a new tab. */
  follow: (href: string, name: string | null) => void
}

const LOAD_MS = 2500
const within = <T,>(p: Promise<T>, ms: number, otherwise: T): Promise<T> =>
  Promise.race([p.catch(() => otherwise), new Promise<T>((done) => setTimeout(() => done(otherwise), ms))])

const browser: CardEnv = {
  canvas: () => (typeof document === 'undefined' ? null : document.createElement('canvas')),
  logo: () => within(new Promise<CanvasImageSource | null>((done) => {
    const img = new Image()
    img.onload = () => done(img)
    img.onerror = () => done(null)
    img.src = LOGO_SRC
  }), LOAD_MS, null),
  fonts: () => within((async () => {
    await document.fonts?.load?.(`700 50px "Monaspace Argon"`)
  })(), LOAD_MS, undefined),
  toBlob: (canvas) => new Promise((done) => {
    try { canvas.toBlob((b) => done(b), 'image/png') } catch { done(null) }
  }),
  objectUrl: (blob) => URL.createObjectURL(blob),
  revoke: (url) => { setTimeout(() => URL.revokeObjectURL(url), 60_000) },
  canDownload: () => typeof HTMLAnchorElement !== 'undefined' && 'download' in HTMLAnchorElement.prototype,
  follow: (href, name) => {
    const a = document.createElement('a')
    a.href = href
    if (name !== null) a.download = name
    else { a.target = '_blank'; a.rel = 'noopener' }
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    a.remove()
  },
}

/**
 * Make the cairn's card and hand it to the browser: saved as
 * glyphCardName, or opened in a tab where a link cannot download. Nothing
 * leaves the device: the picture is drawn here, from the cairn's id alone.
 */
export async function saveGlyphCard(idHex: string, env: CardEnv = browser): Promise<CardSaved> {
  try {
    const canvas = env.canvas()
    if (!canvas) return 'failed'
    canvas.width = CARD_W
    canvas.height = CARD_H
    const ctx = canvas.getContext('2d')
    if (!ctx) return 'failed'
    const [logo] = await Promise.all([env.logo(), env.fonts()])
    drawGlyphCard(ctx, idHex, logo)
    const blob = await env.toBlob(canvas)
    // The canvas's pixels are let go at once (iOS Safari keeps a small budget of canvas memory).
    canvas.width = 0
    canvas.height = 0
    if (!blob) return 'failed'
    const url = env.objectUrl(blob)
    const download = env.canDownload()
    env.follow(url, download ? glyphCardName(idHex) : null)
    env.revoke(url)
    return download ? 'saved' : 'opened'
  } catch {
    return 'failed'
  }
}
