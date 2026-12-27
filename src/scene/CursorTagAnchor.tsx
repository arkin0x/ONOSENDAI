/**
 * CursorTagAnchor.tsx - moves VIEW's cursor readout (hud/CursorReadout.tsx) beside the cursor's cube each frame.
 *
 * The cube as drawn (scene/Cursor.tsx: the same cell, the same glide of VIEW's fly landing) is projected to the screen;
 * hud/cursorTag.ts picks the side of it the readout stands on, clear of the screen's edges, the HUD and the cursor's mark,
 * and keeps that side while it stays good, so dragging never makes it hop; a moment's crowding (a step's glide carrying
 * the cursor off the view's middle) it waits out on its side (TAG_SIDE_GRACE_MS). Its size follows the orbit's length
 * (cursorTag.ts tagScale), never the 2^x zoom. Off screen, behind the camera or pulled back too far: hidden.
 *
 * Draws nothing in the scene (an empty group, for the cursor's world position), so nothing of it is ever in a well's
 * reflection; the readout itself is words in the page. Per frame: eight projections and a transform written only
 * when it changes; the HUD's boxes are read at most four times a second (cursorTag.ts readTagHud).
 */

import { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Group, Vector3 } from 'three'
import { aimCentres, type ViewAxes } from '../lib/space'
import { cubeAt } from '../lib/buildCursor'
import { cursorGlide } from '../lib/viewCamera'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { cursorTag, heldBox, placeTag, readTagHud, standOff, TAG_SIDE_GRACE_MS, tagScale } from '../hud/cursorTag'

const corner = new Vector3()
const centre = new Vector3()

/** Hides the readout until it has a place again. */
function unplace(el: HTMLElement): void {
  if (el.classList.contains('is-placed')) el.classList.remove('is-placed')
  cursorTag.side = null
}

export function CursorTagAnchor({ axes }: { axes: ViewAxes }): JSX.Element {
  const probe = useRef<Group>(null)
  const controls = useThree((s) => s.controls) as unknown as { target?: Vector3 } | null
  const last = useRef('')
  // When the side it stands on was first found crowded (null while it is not): it changes side only once that lasts.
  const crowdedSince = useRef<number | null>(null)
  useFrame((state) => {
    const el = cursorTag.el
    const g = probe.current
    if (!el || !g || !cursorTag.shown) { last.current = ''; crowdedSince.current = null; return }
    const s = useCyberspace.getState()
    const { cell } = aimCentres(cubeAt(s, useBuilder.getState().active), alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, axes)
    g.position.set(cell[0], cell[1], cell[2])
    if (cursorGlide.share > 0 && cursorGlide.from === s.cursor) {
      g.position.x += cursorGlide.dx * cursorGlide.share
      g.position.y += cursorGlide.dy * cursorGlide.share
      g.position.z += cursorGlide.dz * cursorGlide.share
    }
    g.updateWorldMatrix(true, false)
    g.getWorldPosition(centre)
    const cam = state.camera
    const { width: vw, height: vh, left: ox = 0, top: oy = 0 } = state.size as { width: number; height: number; left?: number; top?: number }
    const orbit = controls?.target ? cam.position.distanceTo(controls.target) : cam.position.distanceTo(centre)
    const scale = tagScale(orbit)
    corner.copy(centre).project(cam)
    const cx = (corner.x + 1) / 2 * vw, cy = (1 - corner.y) / 2 * vh
    if (scale === null || corner.z > 1 || cx < 0 || cx > vw || cy < 0 || cy > vh) { unplace(el); last.current = ''; crowdedSince.current = null; return }
    let l = cx, t = cy, r = cx, b = cy
    for (let i = 0; i < 8; i++) {
      corner.set(centre.x + (i & 1 ? 0.5 : -0.5), centre.y + (i & 2 ? 0.5 : -0.5), centre.z + (i & 4 ? 0.5 : -0.5)).project(cam)
      if (corner.z > 1) continue
      const x = (corner.x + 1) / 2 * vw, y = (1 - corner.y) / 2 * vh
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y)
    }
    const drawn = { left: l, top: t, right: r, bottom: b }
    const cube = standOff(drawn, cx, cy)
    // The HUD's boxes are the page's; the cube's the canvas's, which may stand off the page's corner.
    const now = performance.now()
    const read = readTagHud(now)
    const hud = ox === 0 && oy === 0 ? read : read.map((h) => {
      const shift = (box: { left: number; top: number; right: number; bottom: number }) =>
        ({ left: box.left - ox, top: box.top - oy, right: box.right - ox, bottom: box.bottom - oy })
      return { ...h, box: shift(h.box), live: h.live ? shift(h.live) : undefined }
    })
    const w = Math.ceil(cursorTag.w * scale), h = Math.ceil(cursorTag.h * scale)
    const prev = cursorTag.side
    let { side, box } = placeTag(cube, w, h, vw, vh, hud, prev, drawn)
    if (prev !== null && side !== prev) {
      crowdedSince.current ??= now
      // A moment's crowding (a step's glide): it waits on its side, kept on screen.
      if (now - crowdedSince.current < TAG_SIDE_GRACE_MS) { side = prev; box = heldBox(prev, cube, w, h, vw, vh) }
      else crowdedSince.current = null
    } else crowdedSince.current = null
    cursorTag.side = side
    const tf = `translate3d(${box.left + ox}px, ${box.top + oy}px, 0) scale(${scale})`
    if (tf !== last.current) { el.style.transform = tf; last.current = tf }
    if (!el.classList.contains('is-placed')) el.classList.add('is-placed')
  })
  return <group ref={probe} name="cursor-tag-anchor" />
}
