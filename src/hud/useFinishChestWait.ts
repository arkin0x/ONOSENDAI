/**
 * useFinishChestWait.ts: whether the tour's finish card ("You made it!")
 * shows its spinner now (tutorial/director.ts finishChestWaiting; owner's old
 * iPad, 2026-12-02: the finish chest took a while to be found and drawn).
 *
 * Read from the stores the answer hangs on, and again once the longest wait
 * has passed, so the words come back by themselves even if the chest never
 * does.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTutorial } from '../store/useTutorial'
import { useCyberspace } from '../store/useCyberspace'
import { useShards } from '../store/useShards'
import { drawnLooksVersion, lookDrawn, onDrawnLooks } from '../store/useOpenCeremony'
import { FINISH_WAIT_MAX_MS, finishChestWaiting, standsOnDeck, useTutorialStage } from '../tutorial/director'

export function useFinishChestWait(): boolean {
  const step = useTutorial((s) => (s.active ? s.script.steps[s.index]?.id : undefined))
  const index = useTutorial((s) => s.index)
  const done = useTutorial((s) => s.done)
  const chest = useTutorialStage((s) => s.stage?.ids.finishChest ?? null)
  const layout = useTutorialStage((s) => s.layout)
  // Where the head stands: read through standsOnDeck, listened to here.
  useCyberspace((s) => s.position)
  useCyberspace((s) => s.headPlane)
  useCyberspace((s) => s.events.length > 0)
  const found = useShards((s) => chest !== null && !!s.discovered[chest])
  useSyncExternalStore(onDrawnLooks, drawnLooksVersion)
  const drawn = chest !== null && lookDrawn(chest)
  // When this step came up, and a render once the longest wait is over.
  const [since, setSince] = useState(() => ({ index, step, at: Date.now() }))
  const [, setTick] = useState(0)
  useEffect(() => {
    if (since.index !== index || since.step !== step) setSince({ index, step, at: Date.now() })
  }, [index, step, since])
  const onFinish = step === 'finish'
  useEffect(() => {
    if (!onFinish) return
    const t = setTimeout(() => setTick((n) => n + 1), Math.max(0, since.at + FINISH_WAIT_MAX_MS - Date.now()) + 50)
    return () => clearTimeout(t)
  }, [onFinish, since])
  const waitedMs = since.index === index && since.step === step ? Date.now() - since.at : 0
  return finishChestWaiting({ step, done, staged: chest !== null, onDeck: standsOnDeck(layout), found, drawn, waitedMs })
}
