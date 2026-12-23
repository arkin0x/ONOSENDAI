/**
 * deployToast.ts - how a hide is going, in the toast (store/useToast.ts),
 * not on the deploy bar's button (owner, 2026-11-29: "the green button
 * serves as a status indicator, but the messages are way too long. Put those
 * messages in a toast that updates on the interface and make the button just
 * say HIDE"). The button keeps its short word and its width; the words move
 * here:
 *
 * | The deploy | The toast |
 * |---|---|
 * | working | HIDING (MOVING, ...), with the step it is on (useShards `deployNote`), no clock, updated in place |
 * | done | HIDDEN (MOVED, ...), brief |
 * | refused or failed (`deployError`) | NOT HIDDEN (NOT MOVED, ...) with the reason, until tapped |
 * | back to idle (put back, mining stopped, canceled) | put away |
 *
 * Only its own toast is ever put away: a toast something else showed since
 * stays. App installs it once (watchDeployToast).
 */

import { BRIEF_TOAST_MS, keyFailedSince, useToast } from './useToast'
import { movingId, useShards, type DeployPending } from './useShards'

/** What a deploy is called while it works, once it is done, and when it is not. */
export interface DeployWords { working: string; done: string; failed: string }

/** The words for what is lined up: a move moves, a shard aimed into a chest is signed for it, a chest or door placed first is sealed, anything else is hidden. */
export function deployWords(pending: DeployPending | null): DeployWords {
  if (pending?.type === 'shard' && pending.intoChest) return { working: 'SIGNING', done: 'SIGNED FOR THE CHEST', failed: 'NOT SIGNED' }
  if (movingId(pending) !== null) return { working: 'MOVING', done: 'MOVED', failed: 'NOT MOVED' }
  if (pending?.type === 'chest') return { working: 'SEALING', done: 'SEALED', failed: 'NOT SEALED' }
  return { working: 'HIDING', done: 'HIDDEN', failed: 'NOT HIDDEN' }
}

/** The step a hide is on, as the toast's second line: the store's note, without a trailing ellipsis. */
export function stepLine(note: string | null): string {
  return (note ?? '').replace(/[.…]+$/, '')
}

/** Installs the toast's watch on the deploy; returns the uninstall. */
export function watchDeployToast(): () => void {
  // The toast this put up last, by id, so only that one is ever put away or replaced.
  let mine: string | null = null
  // The words of the deploy that is working, kept from its start: once it is done, what was lined up is gone or lined up again.
  let words = deployWords(useShards.getState().pending)
  let since = 0
  const show = (t: Parameters<ReturnType<typeof useToast.getState>['show']>[0]): void => {
    useToast.getState().show(t)
    mine = useToast.getState().toast?.id ?? null
  }
  const putAway = (): void => {
    if (mine !== null && useToast.getState().toast?.id === mine) useToast.getState().dismiss()
    mine = null
  }
  return useShards.subscribe((s, prev) => {
    if (s.deployStatus === prev.deployStatus && s.deployNote === prev.deployNote && s.deployError === prev.deployError) return
    if (s.deployStatus === 'working') {
      if (prev.deployStatus !== 'working') { words = deployWords(s.pending ?? prev.pending); since = Date.now() }
      show({ label: words.working, meta: stepLine(s.deployNote), mark: 'hiding', held: true })
      return
    }
    if (s.deployError !== null) {
      if (s.deployError !== prev.deployError || prev.deployStatus === 'working') {
        if (prev.deployStatus !== 'working') words = deployWords(s.pending ?? prev.pending)
        // Its key was not bought: one message, the one that says where the sats are (hud/FailureLine.tsx).
        const { failure, fail } = useToast.getState()
        if (failure && prev.deployStatus === 'working' && keyFailedSince(since)) { putAway(); fail({ ...failure, label: words.failed }); return }
        show({ label: words.failed, meta: s.deployError, mark: 'unhidden', sticky: true })
      }
      return
    }
    if (s.deployStatus === 'done' && prev.deployStatus === 'working') {
      show({ label: words.done, meta: '', mark: 'hidden', ms: BRIEF_TOAST_MS })
      return
    }
    // Back to idle with nothing to say (put back, mining stopped, the error cleared by a cancel or a new try).
    if (prev.deployStatus === 'working' || prev.deployError !== null) putAway()
  })
}
