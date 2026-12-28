/**
 * SeatMarks.tsx - what a seat with a WEAPON marks over the scene, in the Brawler display's amber (brawler/hud.ts):
 *   - a triangle for each of your swarm pod's missiles in flight, on the point where it will land (owner, 2026-12-28),
 *     those that stand on one another on the screen gathered into one with how many beside it (targetMarks.ts gatherMarks),
 *     not on the missile (lib/ships/brawler/targetMarks.ts): its three sides turning in round its centre as the target
 *     is set, locked flat side up and point down while it flies, growing and fading as it blows there;
 *   - from VIEW behind the ship (owner, 2026-12-28: "i cant use the weapons in 3rd person"), the aim's reticle where
 *     the ship's nose points, while FIRE or LAUNCH is held: the seat's own reticle is on its display, unseen from there;
 *     in the seat, the same reticle while LAUNCH is held (owner, 2026-12-28: "we need the launch reticle in first
 *     person"): FIRE's is on the display.
 * One small SVG laid over the canvas, a fixed pool of marks, moved each frame from the missiles' own paths (the pool
 * store/useSwarm.ts writes); nothing is drawn, and nothing done, out of a seat. No words.
 */

import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Matrix4, Vector3 } from 'three'
import { swarmPool, useSwarm } from '../store/useSwarm'
import { terrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { useShip } from '../store/useShip'
import { PATH_FLOATS } from '../lib/swarm/swarmFlight'
import { BURST_S, MARK_CORNERS, MARK_R, MARK_SIDES, gatherMarks, landingPoint, markPose, newMarkPose, type MarkAt, type MarkGroup } from '../lib/ships/brawler/targetMarks'
import { shipDrive } from '../lib/ships/drive'
import { gunFx, seatGun } from '../lib/ships/seatWeapon'
import { terrainCursor } from '../lib/terrain/terrainCursor'
import { drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'
import { prefersReducedMotion } from '../hooks/useReducedMotion'

const NS = 'http://www.w3.org/2000/svg'
/** The display's amber (brawler/hud.ts AMBER) and its line, CSS pixels; the marks' line a little see-through, so what
 * they stand on shows through (owner, 2026-12-28: "I cant see what im shooting at"). */
const AMBER = '#ffc259', LINE = 1.5, MARK_INK = 0.78
/** Marks at most: the pool's own size. */
const MARKS = 48
/** How far ahead the reticle stands with nothing under the aim, cells. */
const AIM_AHEAD = 24

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, name)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}

export function SeatMarks({ axes }: { axes: ViewAxes }): null {
  const gl = useThree((s) => s.gl)
  const kit = useMemo(() => {
    // No page to draw on (a test's stand-in document): nothing drawn.
    if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') return null
    const svg = el('svg', { 'aria-hidden': 'true', class: 'seat-marks' })
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;'
    const marks = Array.from({ length: MARKS }, () => {
      const g = el('g', { visibility: 'hidden' })
      const sides = MARK_SIDES.map(([a, b]) => {
        const s = el('g', {})
        s.appendChild(el('line', { x1: MARK_CORNERS[a][0].toFixed(2), y1: MARK_CORNERS[a][1].toFixed(2), x2: MARK_CORNERS[b][0].toFixed(2), y2: MARK_CORNERS[b][1].toFixed(2), stroke: AMBER, 'stroke-width': LINE, 'stroke-opacity': MARK_INK, 'stroke-linecap': 'square', 'vector-effect': 'non-scaling-stroke' }))
        g.appendChild(s)
        return s
      })
      // How many missiles a gathered mark stands for, beside its right corner, in the display's heavier cut.
      const count = el('text', { x: (MARK_R * 0.95).toFixed(1), y: (-MARK_R * 0.5).toFixed(1), fill: AMBER, 'font-size': 12, 'font-weight': 400, 'font-family': "'Skiff HUD', 'Monaspace Krypton', ui-monospace, monospace", 'dominant-baseline': 'middle', 'paint-order': 'stroke', stroke: 'rgba(0,0,0,0.6)', 'stroke-width': 2.5, display: 'none' })
      g.appendChild(count)
      svg.appendChild(g)
      return { g, sides, count, shown: '' }
    })
    // The reticle from behind: a broken ring, a dot, and four short ticks out from it.
    const reticle = el('g', { visibility: 'hidden' })
    const ring = el('circle', { r: 15, fill: 'none', stroke: AMBER, 'stroke-width': LINE, 'stroke-dasharray': '17.5 6.06' })
    reticle.appendChild(ring)
    reticle.appendChild(el('circle', { r: 1.6, fill: AMBER }))
    for (const [x1, y1, x2, y2] of [[0, -20, 0, -26], [0, 20, 0, 26], [-20, 0, -26, 0], [20, 0, 26, 0]]) reticle.appendChild(el('line', { x1, y1, x2, y2, stroke: AMBER, 'stroke-width': LINE }))
    svg.appendChild(reticle)
    const ats: MarkAt[] = Array.from({ length: MARKS }, () => ({ x: 0, y: 0, since: 0, burst: -1 }))
    return { svg, marks, reticle, ring, pose: newMarkPose(), field: new Matrix4(), p: new Vector3(), at: [0, 0, 0], ats, groups: [] as MarkGroup[] }
  }, [])

  useEffect(() => {
    const parent = gl.domElement.parentElement
    if (!kit || !parent) return
    parent.appendChild(kit.svg)
    return () => { kit.svg.remove() }
  }, [gl, kit])

  useFrame((state) => {
    if (!kit) return
    const seated = useShip.getState().seated
    const s = terrainSession
    const on = !!seated?.weapon?.length && !!s && s.plane === useCyberspace.getState().plane
    kit.svg.style.display = on ? '' : 'none'
    if (!on || !s) return
    const w = gl.domElement.clientWidth, h = gl.domElement.clientHeight
    fieldMatrix(s, axes, drawnScale(), kit.field)
    const calm = prefersReducedMotion()
    const now = performance.now()
    const cam = state.camera
    /** A point of the field's frame on the screen, CSS pixels, or null behind the eye or far off it. */
    const screen = (x: number, y: number, z: number): [number, number] | null => {
      const v = kit.p.set(x, y, z).applyMatrix4(kit.field).project(cam)
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || v.z < -1 || v.z > 1 || Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3) return null
      return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]
    }
    let found = 0
    const n = Math.min(swarmPool.size, swarmPool.flights.length)
    for (let i = 0; i < n && found < MARKS; i++) {
      const f = swarmPool.flights[i]
      if (!f.live || f.field !== s) continue
      const at = i * PATH_FLOATS, p = swarmPool.paths
      const tf = Math.max(1e-3, p[at + 7]), ext = Math.max(0, p[at + 23])
      const since = (now - f.at) / 1000
      const burst = since - (tf + ext)
      if (!Number.isFinite(since) || since < 0 || burst >= BURST_S) continue
      // Where the missile will land, not the missile (owner, 2026-12-28: "i want the triangle to be on the point where
      // the missile will land"): its curve's end, or, flying on past it, its dash's end, where it blows.
      landingPoint(p, at, kit.at)
      const xy = screen(kit.at[0], kit.at[1], kit.at[2])
      if (!xy) continue
      const a = kit.ats[found++]
      a.x = xy[0]; a.y = xy[1]; a.since = since; a.burst = burst
    }
    // Marks that stand on one another are one, with how many it stands for beside it (targetMarks.ts gatherMarks).
    const groups = gatherMarks(kit.ats, found, kit.groups)
    let m = 0
    for (let gi = 0; gi < groups && m < MARKS; gi++) {
      const gr = kit.groups[gi]
      const pose = markPose(gr.since, gr.burst, calm, kit.pose)
      if (!pose) continue
      const xy = [gr.x, gr.y]
      const mark = kit.marks[m++]
      const word = gr.count > 1 ? String(gr.count) : ''
      if (word !== mark.shown) { mark.shown = word; mark.count.textContent = word; mark.count.setAttribute('display', word ? 'inline' : 'none') }
      mark.count.setAttribute('opacity', Math.min(pose.sides[0].opacity, pose.sides[2].opacity).toFixed(3))
      mark.g.setAttribute('visibility', 'visible')
      mark.g.setAttribute('transform', `translate(${xy[0].toFixed(1)} ${xy[1].toFixed(1)}) scale(${pose.grow.toFixed(3)})`)
      mark.g.setAttribute('opacity', pose.opacity.toFixed(3))
      for (let k = 0; k < 3; k++) {
        const sp = pose.sides[k]
        mark.sides[k].setAttribute('transform', `rotate(${((sp.turn * 180) / Math.PI).toFixed(1)}) scale(${sp.scale.toFixed(3)})`)
        mark.sides[k].setAttribute('opacity', sp.opacity.toFixed(3))
      }
    }
    for (let k = m; k < MARKS; k++) if (kit.marks[k].g.getAttribute('visibility') !== 'hidden') kit.marks[k].g.setAttribute('visibility', 'hidden')

    // The reticle: from behind while FIRE or LAUNCH is held; in the seat while LAUNCH is (owner, 2026-12-28: "we need the
    // launch reticle in first person"), FIRE having its own on the display there (brawler/hud.ts).
    const eye = terrainCursor.eye, look = terrainCursor.look
    const launching = useSwarm.getState().phase !== 'idle'
    const gun = seatGun.held || seatGun.speed > 0.02
    const aiming = !!eye && !!look && (shipDrive.outsideAim ? gun || launching : launching && !seatGun.held)
    let rxy: [number, number] | null = null
    if (aiming && eye && look) {
      const d = gunFx.aim.distance ?? AIM_AHEAD
      rxy = screen(eye[0] + 0.5 + look[0] * d, eye[1] + 0.5 + look[1] * d, eye[2] + 0.5 + look[2] * d)
    }
    kit.reticle.setAttribute('visibility', rxy ? 'visible' : 'hidden')
    if (rxy) {
      kit.reticle.setAttribute('transform', `translate(${rxy[0].toFixed(1)} ${rxy[1].toFixed(1)})`)
      kit.ring.setAttribute('transform', `rotate(${calm ? 0 : ((seatGun.angle * 180) / Math.PI / 3).toFixed(1)})`)
      kit.reticle.setAttribute('opacity', gunFx.aim.resists ? '0.5' : '1')
    }
  })
  return null
}
