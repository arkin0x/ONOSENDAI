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
 */

import { useCyberspace } from '../store/useCyberspace'
import { useEffect } from 'react'
import { Ban, Check, Footprints, Goal, HardDrive, LoaderCircle, MapPin, Star, TriangleAlert, UserX, Wrench } from 'lucide-react'
import { toastClockMs, useToast, type Toast } from '../store/useToast'

export function ToastChip(): JSX.Element | null {
  const toast = useToast((s) => s.toast)
  return toast && <Chip toast={toast} dismiss={useToast.getState().dismiss} />
}

/** What you asked for and did not get (store/useToast.ts `failure`): a line under the arrow, there with the chips folded too. */
export function FailureLine(): JSX.Element | null {
  const failure = useToast((s) => s.failure)
  return failure && <div className="failureline" role="alert"><Chip toast={failure} dismiss={useToast.getState().dismissFailure} /></div>
}

function Chip({ toast, dismiss }: { toast: Toast; dismiss: () => void }): JSX.Element {
  const provider = useCyberspace((s) => s.cloud.provider)

  useEffect(() => {
    const ms = toastClockMs(toast)
    if (ms === null) return
    const timer = window.setTimeout(dismiss, ms)
    return () => window.clearTimeout(timer)
  }, [toast, dismiss])

  return (
    <div className={`hyperbar hyperbar--found hyperbar--toast${toast.mark === 'build' ? ' hyperbar--buildtoast' : toast.mark === 'walk' ? ' hyperbar--buildtoast hyperbar--walktoast' : toast.mark === 'place' || toast.mark === 'goal' || toast.mark === 'block' || toast.mark === 'device' || toast.mark === 'hiding' || toast.mark === 'hidden' ? ' hyperbar--buildtoast' : toast.mark === 'unhidden' ? ' hyperbar--buildtoast hyperbar--unhiddentoast' : toast.mark === 'signer' ? ' hyperbar--buildtoast hyperbar--signertoast' : ''}`} data-mark={toast.mark} role={toast.held ? undefined : 'status'} aria-live={toast.held ? 'off' : undefined} onClick={() => useToast.getState().dismiss()} title="Tap to dismiss">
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
        : <img className="hyperbar__mark" src={provider?.logo ?? '/hosaka-mark.png'} alt={provider?.name ?? 'HOSAKA'} width={308} height={334} decoding="async" />}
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
