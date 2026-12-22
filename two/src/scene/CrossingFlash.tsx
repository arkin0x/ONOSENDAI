/**
 * CrossingFlash.tsx — light up the region you just paid for.
 *
 * When a commit lands, the proof covered one specific thing: the covering
 * aligned subtree of the move, per axis. §4.5 gives it as `h = lca(v1, v2)` and
 * `base = (v1 >> h) << h`, and §4.7 says each axis computes its root over its
 * own subtree before the three are paired into region_n. So the box that lights
 * up here IS region_n's extent, and its size is literally the work done: 2^h
 * leaves per axis.
 *
 * This is the moment the protocol's central property is legible. Cost is set by
 * which boundary you cross, not how far you travel, and until now the crossing
 * happened instantaneously and unmarked: you saw the aftermath, never the event.
 * A single gibson step that flashes a box thirty-two cells wide explains more
 * than any number in a panel.
 *
 * The heights are per axis and genuinely independent, so the box is not a cube.
 * A move that is expensive on z and free on x and y flashes a slab, which is the
 * honest shape of what was computed.
 *
 * The box is a place, not a picture: it is built against the origin of the
 * cell it landed in and kept there as later landings re-anchor the scene. In
 * WALK, landings come one after another, and a box left in render space rode
 * along with you one step ahead. And in WALK the landing that catches the
 * chain up does not strike a new box at the eye, where it would sit in front
 * of you: the box already lit round your proven head fades out where it is,
 * over the same beat as the outline there (lib/walkGhost.ts GHOST_FADE_MS;
 * arkinox, 2026-10-13).
 *
 * Behind Settings > Chain settling, off by default (owner, 2026-12-02;
 * store/chainSettleSwitch.ts). Off, the box is not mounted at all, so no
 * landing builds one and no frame runs for it; on, it is exactly as before.
 * Turned on, it starts from where you stand then: the move it missed is not
 * flashed late.
 */

import { useEffect, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, Color, LineBasicMaterial, LineSegments } from 'three'
import { GRID_RADIUS, placeCentre, type Position, type ViewAxes } from '../lib/space'
import { GHOST_FADE_MS } from '../lib/walkGhost'
import { boxDistance, nearGate } from '../lib/walkGate'
import { committedAnchor } from '../lib/renderFrame'
import { boxEdges, coveringBox } from '../lib/covering'
import { boundaryColor } from '../lib/palette'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { useChainSettleShown } from '../store/chainSettleSwitch'

/** Seconds the flash takes to fade out. */
const DURATION = 1.4

/**
 * Largest box we will build, in cells.
 *
 * A ruinous crossing produces a box far wider than the view. Drawing it at true
 * size is honest and it reads as walls blowing past you, but the geometry still
 * has to stay finite.
 */
const MAX_CELLS = GRID_RADIUS * 3

const WHITE = new Color('#ffffff')

interface Props {
  axes: ViewAxes
}

interface Flash {
  geometry: BufferGeometry
  color: Color
  /** Heights crossed per screen axis, for the record. */
  heights: [number, number, number]
  /** The origin the geometry was built against, and its zoom: where the box is in cyberspace. */
  origin: Position
  scaleExp: number
  /** The box in the frame it was built in, for the WALK gate. */
  centre: [number, number, number]
  size: [number, number, number]
}

function buildFlash(
  from: Position, to: Position, scaleExp: number, axes: ViewAxes,
): Flash | null {
  const origin = alignedOrigin(to, scaleExp)
  const c = coveringBox(from, to, origin, scaleExp, axes, MAX_CELLS)
  if (c.degenerate) return null
  return {
    geometry: boxEdges(c.centre, c.size),
    color: boundaryColor(c.peak).clone(),
    heights: c.heights,
    origin,
    scaleExp,
    centre: [c.centre[0], c.centre[1], c.centre[2]],
    size: [c.size[0], c.size[1], c.size[2]],
  }
}

/** The flash, only while Settings > Chain settling is on (store/chainSettleSwitch.ts). */
export function CrossingFlash({ axes }: Props): JSX.Element | null {
  const on = useChainSettleShown()
  return on ? <CrossingFlashBox axes={axes} /> : null
}

/** The flash itself: mounted only while the setting is on. */
export function CrossingFlashBox({ axes }: Props): JSX.Element | null {
  const position = useCyberspace((s) => s.position)
  const scaleExp = useCyberspace((s) => s.scaleExp)

  const [flash, setFlash] = useState<Flash | null>(null)
  const previous = useRef<Position>(position)
  const started = useRef(0)
  const material = useRef<LineBasicMaterial>(null)
  const lines = useRef<LineSegments>(null)
  // WALK caught up: the lit box fades out from where its fade had got to.
  const fadeOut = useRef<{ t0: number; from: number } | null>(null)

  useEffect(() => {
    const from = previous.current
    previous.current = position
    if (from.x === position.x && from.y === position.y && from.z === position.z) return
    // A commit that lands while you are looking at history would flash in a
    // frame anchored somewhere else entirely.
    if (!useCyberspace.getState().atHead()) return
    const s = useCyberspace.getState()
    if (s.walking && s.cursor.x === position.x && s.cursor.y === position.y && s.cursor.z === position.z) {
      if (material.current && fadeOut.current === null) fadeOut.current = { t0: -1, from: material.current.opacity }
      return
    }

    fadeOut.current = null
    const next = buildFlash(from, position, scaleExp, axes)
    setFlash((old) => {
      old?.geometry.dispose()
      return next
    })
    started.current = 0
    // scaleExp and axes are read at flash time, not tracked: a zoom or rotation
    // mid-fade should not rebuild a flash that is already on its way out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position])

  useEffect(() => () => flash?.geometry.dispose(), [flash])

  // In WALK the box is never drawn at or around the eye: a crossing's box
  // can be many cells across and hold the eye, which is how it ended up in
  // front of you as the chain caught up (lib/walkGate.ts). Measured to its
  // nearest point, in the frame it is drawn in now.
  const walkGate = (eye: { x: number; y: number; z: number }): number => {
    if (!flash || !lines.current || !useCyberspace.getState().walking) return 1
    const o = lines.current.position
    return nearGate(boxDistance([eye.x, eye.y, eye.z], [flash.centre[0] + o.x, flash.centre[1] + o.y, flash.centre[2] + o.z], flash.size))
  }

  useFrame((state) => {
    if (!flash || !material.current) return
    if (started.current === 0) started.current = state.clock.elapsedTime

    // Where the box's origin is in the frame the scene is drawn in now.
    const s = useCyberspace.getState()
    if (lines.current && s.scaleExp === flash.scaleExp) {
      const axes2 = s.axes()
      // The frame the scene on screen is drawn in (lib/renderFrame.ts).
      const now = alignedOrigin(committedAnchor() ?? s.anchor, s.scaleExp)
      const a = placeCentre(flash.origin, now, s.scaleExp, axes2)
      const b = placeCentre(flash.origin, flash.origin, s.scaleExp, axes2)
      lines.current.position.set(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    }

    const f = fadeOut.current
    if (f) {
      if (f.t0 < 0) f.t0 = state.clock.elapsedTime
      const u = (state.clock.elapsedTime - f.t0) * 1000 / GHOST_FADE_MS
      if (u >= 1) {
        fadeOut.current = null
        setFlash((old) => {
          old?.geometry.dispose()
          return null
        })
        return
      }
      material.current.opacity = f.from * (1 - u) * walkGate(state.camera.position)
      return
    }

    const t = (state.clock.elapsedTime - started.current) / DURATION
    if (t >= 1) {
      setFlash((old) => {
        old?.geometry.dispose()
        return null
      })
      return
    }
    // Ease out: bright on arrival, then a long tail rather than a linear wipe.
    const k = 1 - t
    material.current.opacity = k * k * walkGate(state.camera.position)

    // Strikes white, then resolves into its cost color over the first third.
    // The lattice and the covering box now hold fixed hues so they can be told
    // apart at a glance, which leaves the LCA ramp free to mean what it was
    // written to mean, here, where the number genuinely varies: a cheap crossing
    // settles violet and a ruinous one settles red.
    material.current.color.copy(WHITE).lerp(flash.color, Math.min(1, t * 3))
  })

  if (!flash) return null

  return (
    <lineSegments ref={lines} geometry={flash.geometry} frustumCulled={false} renderOrder={11}>
      <lineBasicMaterial
        ref={material}
        color={WHITE}
        toneMapped={false}
        transparent
        opacity={1}
        depthTest={false}
      />
    </lineSegments>
  )
}
