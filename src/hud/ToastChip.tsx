/**
 * ToastChip.tsx - the chip for a cloud job that just finished, in the
 * instrument stack next to KEY FOUND: the provider's mark, the job, thanks.
 * Also the brief word that a place was starred, with a yellow star for a
 * mark, the Builder's word, with its wrench, on why BUILD mode ended when
 * something other than EXIT ended it, and WALK's, with footprints, on why a
 * walk stopped short, a /C/ link's, with a pin, on what the link named, and
 * the signer's, with a crossed-out person, when it is on another account,
 * and how a hide is going (store/deployToast.ts), with a spinner, a tick or
 * a warning; while the deploy bar is up it shows alone (App.tsx). A toast
 * still under way (held: a hide's steps, a seed's mining ticks) is not read
 * out at each word; what it ends with is (review of #1010).
 * Its clock starts when it is on screen, so a job finishing behind the menu
 * is still announced when the scene comes back. Tap to dismiss. A sticky
 * one (a /C/ link's block) has no clock and shows its ✕.
 *
 * In a ship on a phone on its side the throttle can rise over its line in the stack: there it stands on the top line
 * instead (placeToast), and only there target markers keep clear of it, as of the throttle (hooks/useCover.ts).
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Ban, Check, Footprints, Goal, HardDrive, LoaderCircle, MapPin, Star, TriangleAlert, UserX, Wrench } from 'lucide-react'
import { toastClockMs, useToast } from '../store/useToast'
import { useCover } from '../hooks/useCover'
import { useProviderMark } from './useProviderMark'

export function ToastChip(): JSX.Element | null {
  const mark = useProviderMark()
  const toast = useToast((s) => s.toast)

  useEffect(() => {
    const ms = toast ? toastClockMs(toast) : null
    if (ms === null) return
    const timer = window.setTimeout(() => useToast.getState().dismiss(), ms)
    return () => window.clearTimeout(timer)
  }, [toast])

  // On the top line or not, looked at again as the card, a notice or the throttle come and go.
  const el = useRef<HTMLDivElement | null>(null)
  const [onTop, setOnTop] = useState(false)
  const cover = useCover('top', onTop)
  const ref = useCallback((e: HTMLDivElement | null) => { el.current = e; cover(e) }, [cover])
  useLayoutEffect(() => {
    // Only on a page: the tests that draw the HUD without one have no boxes to look at.
    if (!toast || typeof el.current?.closest !== 'function') { setOnTop(false); return }
    const look = (): void => { if (el.current) setOnTop(placeToast(el.current) === 'top') }
    look()
    const t = window.setInterval(look, 400)
    window.addEventListener('resize', look)
    return () => { window.clearInterval(t); window.removeEventListener('resize', look) }
  }, [toast])

  if (!toast) return null
  return (
    <div ref={ref} className={`hyperbar hyperbar--found hyperbar--toast${toast.mark === 'build' ? ' hyperbar--buildtoast' : toast.mark === 'walk' ? ' hyperbar--buildtoast hyperbar--walktoast' : toast.mark === 'place' || toast.mark === 'goal' || toast.mark === 'block' || toast.mark === 'device' || toast.mark === 'hiding' || toast.mark === 'hidden' ? ' hyperbar--buildtoast' : toast.mark === 'unhidden' ? ' hyperbar--buildtoast hyperbar--unhiddentoast' : toast.mark === 'signer' ? ' hyperbar--buildtoast hyperbar--signertoast' : ''}`} data-mark={toast.mark} role={toast.held ? undefined : 'status'} aria-live={toast.held ? 'off' : undefined} onClick={() => useToast.getState().dismiss()} title="Tap to dismiss">
      {toast.mark === 'build'
        ? <Wrench className="toast__build" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'walk'
        ? <Footprints className="toast__build toast__walk" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'place'
        ? <MapPin className="toast__build" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'goal'
        ? <Goal className="toast__build" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'block'
        ? <Ban className="toast__build" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'device'
        ? <HardDrive className="toast__build" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'hiding'
        ? <LoaderCircle className="toast__build toast__spin" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'hidden'
        ? <Check className="toast__build" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'unhidden'
        ? <TriangleAlert className="toast__build toast__unhidden" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'signer'
        ? <UserX className="toast__build toast__signer" size={16} strokeWidth={2.25} aria-hidden />
        : toast.mark === 'star'
        ? <Star className="hyperbar__mark hyperbar__mark--star" size={18} strokeWidth={2} fill="currentColor" aria-hidden />
        : <img className="hyperbar__mark" src={mark.src} alt={mark.name} width={308} height={334} decoding="async" />}
      <span className="hyperbar__text">
        <span className="hyperbar__label">{toast.label}</span>
        {/* BUILD MODE ENDED says nothing more (arkinox, 2026-11-02), no empty line under it, unless a placement on its way still lands (store/useBuilder endUnder). */}
        {toast.meta && <span className="hyperbar__meta">{toast.meta}</span>}
      </span>
      {toast.reload && <button className="hyperbar__end" onClick={(e) => { e.stopPropagation(); location.reload() }}>RELOAD</button>}
      {toast.sticky && <span className="toast__dismiss" aria-hidden="true">✕</span>}
    </div>
  )
}

/**
 * Where the toast `el` stands: in the stack as ever, or, in a ship on a phone on its side where the stack's place meets
 * the throttle or what stands by it, on the top line right after the status row and what stands beside it, as wide as the room up to the coach's
 * card or the compass, its words on one line if two would still meet something. Left in the stack where neither fits.
 * Self-contained: a test runs it on a page as it is.
 */
export function placeToast(el: HTMLElement): 'stack' | 'top' {
  // Touched only when it was moved: a class written anew wakes everything watching the page's classes.
  const back = (): 'stack' => {
    if (el.classList.contains('hyperbar--topline') || el.classList.contains('hyperbar--oneline')) el.classList.remove('hyperbar--topline', 'hyperbar--oneline')
    if (el.style.left) el.style.left = ''
    if (el.style.maxWidth) el.style.maxWidth = ''
    return 'stack'
  }
  const stack = el.closest('.instruments')
  if (!stack || !document.querySelector('.ship-throttle') || window.innerWidth <= window.innerHeight || window.innerHeight > 480) return back()
  back()
  const box = (e: Element | null): DOMRect | null => { const r = e?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? r : null }
  const others = ['.ship-throttle', '.ship-refuel', '.hudnotices__first', '.chipfold', '.nextchip-wrap', '.demo', '.compass-3d'].map((s) => box(document.querySelector(s)))
  const meets = (a: DOMRect): boolean => others.some((b) => !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
  if (!meets(el.getBoundingClientRect())) return 'stack'
  const row = box(stack.querySelector('.statusrow'))
  if (!row) return 'stack'
  // After the row and whatever stands beside it on its line (the stack runs across: a notice, a chip).
  let left = row.right + 8
  for (const o of stack.querySelectorAll(':scope > :not(.instruments__group), :scope > .instruments__group > *')) {
    const b = o === el || o.contains(el) ? null : box(o)
    if (b && b.top < row.bottom && b.bottom > row.top) left = Math.max(left, b.right + 8)
  }
  let end = window.innerWidth - 8
  for (const sel of ['.demo', '.compass-3d']) {
    const o = box(document.querySelector(sel))
    if (o && o.top < row.bottom && o.right > left) end = Math.min(end, o.left - 8)
  }
  if (end - left < 120) return 'stack'
  el.classList.add('hyperbar--topline')
  el.style.left = `${left - stack.getBoundingClientRect().left}px`
  el.style.maxWidth = `${end - left}px`
  if (meets(el.getBoundingClientRect())) el.classList.add('hyperbar--oneline')
  return meets(el.getBoundingClientRect()) ? back() : 'top'
}
