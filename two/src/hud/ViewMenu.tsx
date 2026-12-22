/**
 * ViewMenu.tsx — the view controls, summoned by tapping the compass.
 *
 * These are the keys that change how you are looking rather than where you are:
 * the arrow keys to snap the axes ninety degrees (each the ROT arrow drawn
 * for it, lib/rotateKeys.ts; on the teaching list outside WALK and TERRAIN; Shift with W A S D until Shift
 * became WALK's run, owner 2026-12-01), Tab for the previous view, TOP for
 * top-down (a button only since Escape stopped doing it, arkinox 2026-10-01), C
 * for the canonical orientation facing the black sun. The plane (P) is the
 * first thing here in every mode: the compass carries only its letter
 * (hud/PlaneChip.tsx; owner, 2026-12-03 in first person, and 2026-12-05 in
 * VIEW and every view that does not walk, where a plate under the compass
 * held it before). HYPERSPACE opens the block line's scrubber
 * (hud/LineScrubber.tsx), whose chip is a notice that comes and goes now. On a
 * phone they have no home, and they do not deserve permanent screen space
 * either, because you reach for them once and then navigate for a while.
 *
 * The compass is the right handle for them: it is already the thing that tells
 * you which way you are facing, so it is where you look when that is the
 * question. Tapping what shows your orientation to change your orientation
 * needs no label.
 */

import { Box, Earth, Hammer, PackagePlus, Scan, Zap } from 'lucide-react'
import { useCyberspace } from '../store/useCyberspace'
import { useHyperspace } from '../store/useHyperspace'
import { syncChipLabel, syncPercentOf, toggleScrubber } from './LineScrubber'
import { PLANE_WORDS } from './PlaneChip'
import { usePlaneToggle } from '../hooks/usePlaneToggle'
import { viewCyberspace, viewEarth } from './HyperspacePanel'
import type { RotateDirection } from '../lib/space'
import { useEscape } from '../hooks/useEscape'
import { useBuilder } from '../store/useBuilder'
import { useScan } from '../store/useScan'
import { hotkeyMode } from '../store/padMode'
import { MAIN_VIEW_MODES, customModesApply, useEffectiveModes } from '../store/modeOrder'
import { openBagOnMake } from '../terrain/openBag'
import { ROTATE_ARROWS } from '../lib/rotateKeys'
import { useTerrain } from '../store/useTerrain'

interface Props {
  onClose: () => void
}

export function ViewMenu({ onClose }: Props): JSX.Element {
  const canGoBack = useCyberspace((s) => s.viewHistory.length > 0)
  // BUILD and SCAN from VIEW by touch (owner, 2026-12-03: VIEW's row is MENU, CHAT, the star, HOP and VIEW, so no mode
  // button there): here until they fold into VIEW too, as B and N go (padMode hotkeyMode, its guards and all).
  const viewingNow = useCyberspace((s) => s.viewing())
  const buildingNow = useBuilder((b) => b.active)
  const scanningNow = useScan((n) => n.active)
  const inView = viewingNow && !buildingNow && !scanningNow
  // Past the tour BUILD is no mode (owner, 2026-12-03: "there should only be 2 modes"): the menu's BUILD opens the BAG on
  // MAKE, VIEW staying under it, as CREATE's BUILD and B do (unified BAG plan, PR 6). What MAKE makes is placed at
  // VIEW's cursor. Its word stayed BUILD (owner, 2026-12-05: "you renamed BUILD to PLACE. I think BUILD was better.").
  const buildRetired = useEffectiveModes() === MAIN_VIEW_MODES
  const { plane, toggle: togglePlane } = usePlaneToggle()
  const lineReady = useHyperspace((s) => s.sync.status === 'ready' && s.tipHeight !== null)
  // Greyed until the line is ready: why, in the line's own words (SYNCING 42%, RETRYING), under the word.
  const lineWhy = useHyperspace((s) => (s.sync.status === 'ready' && s.tipHeight !== null ? '' : syncChipLabel(s.sync.status, syncPercentOf(s.sync.loaded, s.sync.total), 100, false, null).replace(/^HYPERSPACE /, '')))
  // The arrow keys turn the world only on the teaching list, outside WALK, TERRAIN and its BUILD (lib/rotateKeys.ts):
  // their hint says so there. Past the tour MAIN walks and VIEW's arrows step the cursor (hooks/useKeyboard.ts).
  const walking = useCyberspace((s) => s.walking)
  // TERRAIN on is enough to keep them still, MAIN's look back along the chain included (walking is off there).
  const terrainOn = useTerrain((t) => t.active)
  const arrowsTurn = !walking && !terrainOn && !buildingNow && !customModesApply()
  const keyHint = (key: string): string => (arrowsTurn ? ` (${key} key)` : '')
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
      {/* The plane, first: the compass carries only its letter, in every mode. */}
      <button
        className={`planechip planechip--${plane === 1 ? 1 : 0} chamfered viewmenu__plane`}
        aria-label={`Plane: ${PLANE_WORDS[plane === 1 ? 1 : 0]}. Press for ${PLANE_WORDS[plane === 1 ? 0 : 1]}.`}
        aria-keyshortcuts="P"
        onContextMenu={noCallout.onContextMenu}
        onPointerDown={press(togglePlane)}
      ><span className="planechip__word">{PLANE_WORDS[plane === 1 ? 1 : 0]}</span><span className="planechip__key" aria-hidden>P</span></button>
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
      {inView && (
        <>
          {buildRetired ? (
            <button
              className="hyper__btn hyper__btn--build"
              title="Build: what you have and what you can make, placed at the view's cursor (B)"
              onContextMenu={noCallout.onContextMenu}
              onPointerDown={press(() => { onClose(); openBagOnMake() })}
            ><PackagePlus size={12} strokeWidth={2.25} aria-hidden /> BUILD</button>
          ) : (
            <button
              className="hyper__btn hyper__btn--build"
              title="Build: place things at a build cursor (B)"
              onContextMenu={noCallout.onContextMenu}
              onPointerDown={press(() => { onClose(); hotkeyMode('build') })}
            ><Hammer size={12} strokeWidth={2.25} aria-hidden /> BUILD</button>
          )}
          <button
            className="hyper__btn hyper__btn--scan"
            title="Scan: look for hidden things (N)"
            onContextMenu={noCallout.onContextMenu}
            onPointerDown={press(() => { onClose(); hotkeyMode('scan') })}
          ><Scan size={12} strokeWidth={2.25} aria-hidden /> SCAN</button>
        </>
      )}
      {/* The block line's scrubber: its chip shows only for a few seconds once the line is ready, so it opens here too. */}
      <button
        className="hyper__btn hyper__btn--line"
        disabled={!lineReady}
        title={lineReady ? 'Open the hyperspace line scrubber' : `The hyperspace line is not ready: ${lineWhy.toLowerCase()}`}
        aria-label={lineReady ? 'Hyperspace line scrubber' : `Hyperspace line scrubber, not ready: ${lineWhy.toLowerCase()}`}
        onContextMenu={noCallout.onContextMenu}
        onPointerDown={press(() => { onClose(); toggleScrubber() })}
      ><Zap size={12} strokeWidth={2.25} aria-hidden /> HYPERSPACE{!lineReady && lineWhy && <span className="hyper__why">{lineWhy}</span>}</button>
    </div>
  )
}
