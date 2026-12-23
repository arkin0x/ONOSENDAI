/**
 * VoidsirenLight.tsx: the place the Voidsiren's music opens behind it while it is played.
 *
 * One layer over the whole screen, behind the instrument and in front of the world. At rest it is nothing: no frame is
 * drawn and the canvas is out of sight. With the first notes the world sinks into a deep violet and each note opens a
 * ripple in its pad's colour (lightShader.ts); when the last has faded the world comes back gently.
 *
 * Its one input is `noteBegan` (lightNotes.ts LightNote): a note began at this time, from this place on the screen,
 * sounding this long. `lightNote` is that for a tine, placed from the instrument's box.
 *
 * A canvas of its own, small and stretched (about 200 000 pixels however large the screen), drawn 30 times a second and
 * only while there is light; its context lives while the instrument is raised and is given back as it closes.
 */

import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { RIPPLES, alive, began, brightness, colourOf, lifeOf, pitchOf, sink, type LightNote, type Ripple } from './lightNotes'
import { LIGHT_FRAGMENT, LIGHT_VERTEX } from './lightShader'

/** About this many pixels are drawn, whatever the screen. */
const PIXELS = 200_000
/** The whole turns this fast, radians a second. */
const SPIN = 0.21

let ripples: Ripple[] = []
const woken = new Set<() => void>()

/** The time everything here goes by. A test may hold it and step it (development builds only). */
const stepped = (): { __voidsirenLightNow?: number; __voidsirenLightDraw?: () => void } => window as never
export const lightClock = (): number => (import.meta.env.DEV && typeof window !== 'undefined' && typeof stepped().__voidsirenLightNow === 'number' ? stepped().__voidsirenLightNow as number : performance.now())

/** A note began: its ripple opens. */
export function noteBegan(note: LightNote): void {
  ripples = began(ripples, note, note.at)
  for (const f of woken) f()
}

/** A tine began to sound: `across` is where it hangs in the row, -1 at the left end to 1 at the right; `lasts` in seconds. */
export function lightNote(midi: number, across: number, lasts = 2.2): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const box = document.querySelector('.terrain-held--voidsiren')?.getBoundingClientRect(), w = window.innerWidth || 1, h = window.innerHeight || 1
  const x = box ? (box.left + box.width * (0.5 + 0.17 * across)) / w : 0.5, y = box ? (box.top + box.height * 0.5) / h : 0.4
  noteBegan({ midi, at: lightClock(), x, y, lasts })
}

/** No light at all, at once: the instrument is put away. */
export function lightOut(): void { ripples = [] }

function program(gl: WebGLRenderingContext): WebGLProgram | null {
  const make = (type: number, src: string): WebGLShader | null => {
    const s = gl.createShader(type)
    if (!s) return null
    gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error('voidsiren light shader', gl.getShaderInfoLog(s)); return null }
    return s
  }
  const v = make(gl.VERTEX_SHADER, LIGHT_VERTEX), f = make(gl.FRAGMENT_SHADER, LIGHT_FRAGMENT), p = gl.createProgram()
  if (!v || !f || !p) return null
  gl.attachShader(p, v); gl.attachShader(p, f); gl.bindAttribLocation(p, 0, 'aAt'); gl.linkProgram(p)
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null
}

/** `low` and `high`: the instrument's lowest and highest note, for the colours' run and the ripples' shapes. Put it first
 *  inside the instrument's raised box (.terrain-held--voidsiren.is-raised), only while it is played. */
export default function VoidsirenLight({ low, high }: { low: number; high: number }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    const canvas = ref.current
    // No picture where there is no WebGL: the instrument plays on without it.
    let gl: WebGLRenderingContext | null = null
    try { gl = canvas?.getContext?.('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' }) ?? null } catch { gl = null }
    const prog = gl && program(gl)
    if (!canvas || !gl || !prog) return
    gl.useProgram(prog)
    const quad = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.clearColor(0, 0, 0, 0)
    const u = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(prog, name)
    const at = { scale: u('uScale'), mid: u('uMid'), deep: u('uDeep'), spin: u('uSpin'), still: u('uStill'), gain: u('uGain'), note: u('uNote[0]'), hue: u('uHue[0]'), life: u('uLife[0]') }
    const note = new Float32Array(RIPPLES * 4), hue = new Float32Array(RIPPLES * 4), life = new Float32Array(RIPPLES * 2)
    let sx = 1, sy = 1, mx = 0, my = 0, raf = 0, last = 0, deep = 0, spin = 0, lost = false, odd = false

    // Laid over the whole screen from inside the instrument's box, wherever that stands.
    const lay = (): void => {
      const w = window.innerWidth || 1, h = window.innerHeight || 1, box = canvas.parentElement?.getBoundingClientRect(), k = Math.min(1, Math.sqrt(PIXELS / (w * h)))
      canvas.style.left = `${-(box?.left ?? 0)}px`; canvas.style.top = `${-(box?.top ?? 0)}px`; canvas.style.width = `${w}px`; canvas.style.height = `${h}px`
      const cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k))
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; gl.viewport(0, 0, cw, ch) }
      const unit = Math.sqrt(w * h)
      sx = w / unit; sy = h / unit
      mx = box ? ((box.left + box.width / 2) / w - 0.5) * sx : 0; my = box ? (0.5 - (box.top + box.height * 0.45) / h) * sy : 0
    }

    const draw = (now: number): void => {
      const dt = last ? Math.max(0, Math.min(0.25, (now - last) / 1000)) : 0
      last = now
      ripples = ripples.filter((r) => alive(r, now))
      deep = sink(deep, ripples.length > 0, dt)
      if (!still) spin = (spin + SPIN * dt) % (Math.PI * 2)
      note.fill(0); hue.fill(0); life.fill(0)
      let sum = 0
      ripples.slice(-RIPPLES).forEach((r, i) => {
        const age = Math.max(0, (now - r.at) / 1000), c = colourOf(r.midi, low, high), b = brightness(r, now)
        sum += b
        note.set([(r.x - 0.5) * sx, (0.5 - r.y) * sy, age, b], i * 4)
        hue.set([c[0], c[1], c[2], pitchOf(r.midi, low, high)], i * 4)
        life.set([Math.min(1, age / lifeOf(r)), ((r.at * 0.000618) % 1) * Math.PI * 2], i * 2)
      })
      gl.uniform2f(at.scale, sx, sy); gl.uniform2f(at.mid, mx, my); gl.uniform1f(at.deep, deep); gl.uniform1f(at.spin, spin); gl.uniform1f(at.still, still ? 1 : 0); gl.uniform1f(at.gain, 1 / Math.max(1, Math.pow(sum, 0.62)))
      gl.uniform4fv(at.note, note); gl.uniform4fv(at.hue, hue); gl.uniform2fv(at.life, life)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (deep > 0 || ripples.length > 0) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    const rest = (): void => { raf = 0; last = 0; deep = 0; gl.clear(gl.COLOR_BUFFER_BIT); canvas.style.visibility = 'hidden' }
    const loop = (): void => {
      if (lost) { raf = 0; return }
      raf = requestAnimationFrame(loop)
      // Every other frame: it moves slowly, and the instrument in front has the rest.
      if ((odd = !odd)) return
      draw(lightClock())
      if (deep === 0 && ripples.length === 0) { cancelAnimationFrame(raf); rest() }
    }
    const wake = (): void => { if (lost || raf) return; lay(); canvas.style.visibility = 'visible'; odd = false; raf = requestAnimationFrame(loop) }
    const gone = (e: Event): void => { e.preventDefault(); lost = true; canvas.style.visibility = 'hidden' }

    lay()
    woken.add(wake)
    window.addEventListener('resize', lay)
    canvas.addEventListener('webglcontextlost', gone)
    if (import.meta.env.DEV) stepped().__voidsirenLightDraw = () => { if (raf) cancelAnimationFrame(raf); raf = -1; lay(); canvas.style.visibility = 'visible'; draw(lightClock()) }
    if (ripples.length > 0) wake()
    return () => {
      woken.delete(wake)
      window.removeEventListener('resize', lay)
      canvas.removeEventListener('webglcontextlost', gone)
      if (raf > 0) cancelAnimationFrame(raf)
      if (import.meta.env.DEV) delete stepped().__voidsirenLightDraw
      // Given back once the canvas itself has gone (not when this only runs again: the same canvas keeps its context).
      const mine = gl
      setTimeout(() => { if (!canvas.isConnected) mine.getExtension('WEBGL_lose_context')?.loseContext() }, 0)
    }
  }, [low, high, still])
  return <canvas ref={ref} className="voidsiren__light" aria-hidden style={{ position: 'absolute', zIndex: -1, pointerEvents: 'none', visibility: 'hidden' }} />
}
