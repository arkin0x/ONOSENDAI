import { useEffect } from 'react'
import { isShardOfferKey } from './shardOffer'

/**
 * Y again closes the shard card it opened (owner, 2026-12-14: "pressing Y while the shard modal is open should close
 * it. So you can press again and you'll go back to having a locked cursor"). Only the first press, not its repeats (a
 * held Y opened it), never from a field with the caret, and only when the card is the top dialog (nothing opened over it).
 */
export function useCloseByOfferKey(open: boolean, close: () => void): void {
  useEffect(() => {
    // No window to listen on (a server render, or a test's stubbed window): nothing to do.
    if (!open || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    const onKey = (e: KeyboardEvent): void => {
      if (!isShardOfferKey(e.code) || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' && document.querySelectorAll('[aria-modal="true"]').length > 1) return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, close])
}
