/**
 * ViewMenu.tsx — the view controls, summoned by tapping the compass.
 *
 * These are the keys that change how you are looking rather than where you are:
 * the arrow keys to snap the axes ninety degrees (each the ROT arrow drawn
 * for it, lib/rotateKeys.ts; outside WALK and TERRAIN; Shift with W A S D until Shift
 * became WALK's run, owner 2026-12-01), Tab for the previous view, TOP for
 * top-down (a button only since Escape stopped doing it, arkinox 2026-10-01), C
 * for the canonical orientation facing the black sun. The plane (P) is the
 * button under the compass (hud/PlaneChip.tsx), always in view, so it has no
 * seat here (owner, 2026-11-29). On a
 * phone they have no home, and they do not deserve permanent screen space
 * either, because you reach for them once and then navigate for a while.
 *
 * The compass is the right handle for them: it is already the thing that tells
 * you which way you are facing, so it is where you look when that is the
 * question. Tapping what shows your orientation to change your orientation
 * needs no label.
 */

import { Box, Earth } from 'lucide-react'
import { useCyberspace } from '../store/useCyberspace'
import { viewCyberspace, viewEarth } from './HyperspacePanel'
import type { RotateDirection } from '../lib/space'
import { useEscape } from '../hooks/useEscape'
import { ROTATE_ARROWS } from '../lib/rotateKeys'

interface Props {
  onClose: () => void
}

export function ViewMenu({ onClose }: Props): JSX.Element {
  const canGoBack = useCyberspace((s) => s.viewHistory.length > 0)
  // The arrow keys turn the world outside WALK and TERRAIN only (lib/rotateKeys.ts): their hint says so there.
  const walking = useCyberspace((s) => s.walking)
  const keyHint = (key: string): string => (walking ? '' : ` (${key} key)`)
  // Mounted only while open, so it is a chip on the Escape stack for as long
  // as it lives (arkinox, 2026-10-01).
  useEscape('chip', true, onClose)

  const press = (fn: () => void) => (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    fn()
  }
  // Same reasoning as the movement pad: a held press must not raise a callout.
  // Nor take the focus: a focused button here would keep the arrow keys from turning the world.
  const noCallout = { onContextMenu: (e: React.MouseEvent) => e.preventDefault(), onMouseDown: (e: React.MouseEvent) => e.preventDefault() }
  const rotate = (dir: RotateDirection) => () => useCyberspace.getState().rotate(dir)

  return (
    <div className="viewmenu" role="dialog" aria-label="View controls">
      {/* Each arrow fires the OPPOSITE rotation: the pad steers the scene,
          not the camera. Pressing right should bring the world's right side
          around to face you, which is what dragging the camera LEFT does;
          wiring the arrows like the drag made every press feel mirrored. */}
      <div className="viewmenu__pad">
        <button className="viewmenu__key viewmenu__key--up" onContextMenu={noCallout.onContextMenu} onMouseDown={noCallout.onMouseDown} onPointerDown={press(rotate(ROTATE_ARROWS.ArrowUp))} aria-label="Rotate up" title={`Rotate up${keyHint('↑')}`}>▲</button>
        <button className="viewmenu__key viewmenu__key--left" onContextMenu={noCallout.onContextMenu} onMouseDown={noCallout.onMouseDown} onPointerDown={press(rotate(ROTATE_ARROWS.ArrowLeft))} aria-label="Rotate left" title={`Rotate left${keyHint('←')}`}>◀</button>
        <span className="viewmenu__hub" aria-hidden="true">ROT</span>
        <button className="viewmenu__key viewmenu__key--right" onContextMenu={noCallout.onContextMenu} onMouseDown={noCallout.onMouseDown} onPointerDown={press(rotate(ROTATE_ARROWS.ArrowRight))} aria-label="Rotate right" title={`Rotate right${keyHint('→')}`}>▶</button>
        <button className="viewmenu__key viewmenu__key--down" onContextMenu={noCallout.onContextMenu} onMouseDown={noCallout.onMouseDown} onPointerDown={press(rotate(ROTATE_ARROWS.ArrowDown))} aria-label="Rotate down" title={`Rotate down${keyHint('↓')}`}>▼</button>
      </div>

      <div className="viewmenu__row viewmenu__row--three">
        <button
          className="viewmenu__op"
          disabled={!canGoBack}
          onContextMenu={noCallout.onContextMenu} onPointerDown={press(() => useCyberspace.getState().popView())}
        >BACK</button>
        <button
          className="viewmenu__op"
          onContextMenu={noCallout.onContextMenu} onPointerDown={press(() => useCyberspace.getState().resetView())}
        >TOP</button>
        <button
          className="viewmenu__op"
          onContextMenu={noCallout.onContextMenu} onPointerDown={press(() => useCyberspace.getState().canonicalView())}
        >SUN</button>
      </div>

      {/* EARTH replaces CLOSE: the menu already dismisses on a canvas tap
          or a second compass tap, and going to the planet is worth a seat
          this prominent. Same styling and behaviour as the panel's button;
          navigating away also folds the menu. */}
      <button
        className="hyper__btn hyper__btn--earth"
        onContextMenu={noCallout.onContextMenu}
        onPointerDown={press(() => { onClose(); viewEarth() })}
      ><Earth size={12} strokeWidth={2.25} aria-hidden /> EARTH</button>
      {/* The whole cube, centre tracked, with v1's top and bottom lattices. */}
      <button
        className="hyper__btn hyper__btn--cyberspace"
        onContextMenu={noCallout.onContextMenu}
        onPointerDown={press(() => { onClose(); viewCyberspace() })}
      ><Box size={12} strokeWidth={2.25} aria-hidden /> CYBERSPACE</button>
    </div>
  )
}
