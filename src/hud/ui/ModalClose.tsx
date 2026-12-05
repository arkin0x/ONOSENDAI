/**
 * ModalClose.tsx - the one ✕ every modal and sheet closes with, top right on
 * the title's line (owner, 2026-11-15: "i want the modals to have consistent
 * close buttons. check them all. good examples: shard feed, avatar modal.
 * bad example: key items, avatars").
 *
 * The look is the Shard Feed's and the avatar card's: a small square with a
 * thin border and the ✕ glyph they draw. It is drawn at 26px, and its fingertip is 44px
 * (an invisible margin around it, styles.css .modal-close::before), so a
 * phone hits it without the oversized box KEY ITEMS had.
 *
 * It only closes: what closing means stays the modal's own `onClose`, the
 * same one its Escape and its tap outside already call.
 *
 * The open menu closes with it too, in the menu button's place, the same
 * from MAIN, VIEW or anywhere else (App; owner, 2026-12-05: "VIEW mode menu
 * close button is different than MAIN mode"), its M printed beside it.
 */

import { forwardRef } from 'react'

interface Props {
  onClose: () => void
  /** Its accessible name and tooltip. "Close" unless the modal hides rather than closes. */
  label?: string
  /** The tooltip, when it says more than the name (a keyboard hint). */
  title?: string
  /** While the modal cannot close (a confirmation under way): greyed, as its tap outside does nothing then. */
  disabled?: boolean
  className?: string
  /**
   * The key that closes it too, printed with a mouse (a phone has no keys): the menu's M (App, the menu
   * open), beside the ✕. Also said to assistive tech (aria-keyshortcuts).
   */
  keyHint?: string
  /** Whether what it closes is open, for a ✕ that is also the control that opened it (the menu button, App). */
  expanded?: boolean
}

export const ModalClose = forwardRef<HTMLButtonElement, Props>(function ModalClose({ onClose, label = 'Close', title, disabled = false, className, keyHint, expanded }, ref): JSX.Element {
  return (
    <button
      ref={ref}
      type="button"
      className={className ? `modal-close ${className}` : 'modal-close'}
      onClick={onClose}
      disabled={disabled}
      aria-label={label}
      title={title ?? label}
      aria-expanded={expanded}
      aria-keyshortcuts={keyHint}
    >
      ✕
      {keyHint && <kbd className="modal-close__key" aria-hidden>{keyHint}</kbd>}
    </button>
  )
})
