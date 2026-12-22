/**
 * useFinishChestWait.ts: whether the tour's finish card ("You made it!")
 * shows its spinner now (tutorial/director.ts finishChestWaiting; owner's old
 * iPad, 2026-12-02: the finish chest took a while to be found and drawn).
 *
 * The coach is always mounted, so everything here is read through selectors
 * that give a constant off the finish step: a hop or a WALK step re-renders
 * the coach only while that card is up, never for anyone after the tour.
 * Read again once the longest wait has passed, so the words come back by
 * themselves even if the chest never does.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useTutorial } from '../store/useTutorial'
import { useCyberspace } from '../store/useCyberspace'
import { useShards } from '../store/useShards'
import { lookDrawn, onDrawnLooks } from '../store/useOpenCeremony'
import { markShown } from '../lib/worldMarks'
import { FINISH_WAIT_MAX_MS, finishChestWaiting, headOnDeck, useTutorialStage } from '../tutorial/director'

const noListen = (): (() => void) => () => {}

export function useFinishChestWait(): boolean {
  const step = useTutorial((s) => (s.active ? s.script.steps[s.index]?.id : undefined))
  const index = useTutorial((s) => s.index)
  const done = useTutorial((s) => s.done)
  const onFinish = step === 'finish'
  const chest = useTutorialStage((s) => (onFinish ? s.stage?.ids.finishChest ?? null : null))
  const layout = useTutorialStage((s) => (onFinish ? s.layout : null))
  // One boolean each, constant off the finish step.
  const onDeck = useCyberspace((s) => onFinish && headOnDeck(s, layout))
  // At a zoom where chests are not drawn, a found chest is as ready as it gets (lib/worldMarks.ts markShown).
  const marksShown = useCyberspace((s) => !onFinish || markShown('note', s.scaleExp))
  const found = useShards((s) => chest !== null && !!s.discovered[chest])
  const listen = useCallback((l: () => void) => (chest !== null ? onDrawnLooks(l) : noListen()), [chest])
  const drawn = useSyncExternalStore(listen, () => chest !== null && lookDrawn(chest))
  // When this step came up, and a render once the longest wait is over.
  const [since, setSince] = useState(() => ({ index, step, at: Date.now() }))
  const [, setTick] = useState(0)
  useEffect(() => {
    if (since.index !== index || since.step !== step) setSince({ index, step, at: Date.now() })
  }, [index, step, since])
  useEffect(() => {
    if (!onFinish) return
    const t = setTimeout(() => setTick((n) => n + 1), Math.max(0, since.at + FINISH_WAIT_MAX_MS - Date.now()) + 50)
    return () => clearTimeout(t)
  }, [onFinish, since])
  const waitedMs = since.index === index && since.step === step ? Date.now() - since.at : 0
  return finishChestWaiting({ step, done, staged: chest !== null, onDeck, found, drawn: drawn || !marksShown, waitedMs })
}
