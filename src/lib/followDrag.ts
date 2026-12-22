/**
 * followDrag.ts - the drag that lets go of you in VIEW behind you (store/followView.ts; owner, 2026-12-21: "If you drag
 * on the screen in VIEW mode, it'll change the VIEW button to RECALL"), told from a tap, a brush and a stray thumb.
 *
 * One pointer on the scene at a time: a second finger ends it, since two are a pan or a pinch (lib/viewCamera.ts). It
 * counts how far the pointer has got from where it landed, not how much it moved on the way, so a trembling finger
 * never adds up to a drag. A captured mouse has no place on the screen, so its movement is what is added up, and only
 * with a button held: with none, moving it turns you, as it always has.
 */

import { FOLLOW_DRAG_BUSY_PX, FOLLOW_DRAG_MOUSE_PX, FOLLOW_DRAG_PX } from './followSettings'

export class FollowDrag {
  private at: { id: number; x: number; y: number; mouse: boolean } | null = null
  private dx = 0
  private dy = 0

  down(id: number, x: number, y: number, mouse: boolean): void {
    // Another finger on the scene: two are not this drag.
    if (this.at && this.at.id !== id) { this.at = null; return }
    this.at = { id, x, y, mouse }
    this.dx = this.dy = 0
  }

  /** The pointer moved by (dx, dy). `busy`: another finger holds a control. True once, when it has become a clear drag. */
  move(id: number, dx: number, dy: number, busy: boolean): boolean {
    if (this.at?.id !== id) return false
    this.dx += dx
    this.dy += dy
    if (Math.hypot(this.dx, this.dy) < (this.at.mouse ? FOLLOW_DRAG_MOUSE_PX : busy ? FOLLOW_DRAG_BUSY_PX : FOLLOW_DRAG_PX)) return false
    this.at = null
    return true
  }

  /** The pointer lifted. True when it never became a drag. */
  up(id: number): boolean {
    if (this.at?.id !== id) return false
    this.at = null
    return true
  }

  /**
   * A mouse's move that says no button is down. The browser makes such moves of its own while one is held (Chrome, when
   * what is under the pointer changes), and those go nowhere: only a free mouse that really moved was let go off the page.
   * A captured one is always heard letting go.
   */
  bare(dx: number, dy: number, captured: boolean): void {
    if (!captured && (dx !== 0 || dy !== 0)) this.at = null
  }
}
