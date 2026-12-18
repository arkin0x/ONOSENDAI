/**
 * canvasKeep.ts: how long a canvas whose picture is hidden keeps its WebGL
 * context (owner's phone at block 101, ?diag=1, 2026-12-06).
 *
 * The held Compiler and the held Quarry Charge (terrain/HeldCompiler.tsx,
 * HeldCharge.tsx) were mounted as long as you owned them, and only hidden
 * while another slot was chosen; the held shard (HeldShard.tsx) the same, once
 * made. Walking with a block in hand, his phone held both, a 601 by 1123 and a
 * 435 by 435 canvas at a ratio of 1.5, with nothing on them on screen: about
 * 46 MB of the 54 MB the page's canvases held, two of its five contexts. A
 * phone keeps few contexts and little GPU memory.
 *
 * So a hidden canvas goes once it has been hidden a while, as the pictures'
 * stage and the cards' spin do (scene/ThumbStage.tsx stageIdleMs): 8 s on a
 * phone, 10 minutes with a mouse, where a context made again is the churn
 * that wears out the GPU process on Windows (TV's freeze, #394). Shown again,
 * it is made again. A slot changed and changed back inside the wait keeps it.
 *
 * Since 2026-12-16 the held things share one canvas (scene/heldStage.tsx): this wait is how long each one's scene is
 * kept in it, and the canvas itself lives while any one is kept.
 */

import { useEffect, useState } from 'react'
import { stageIdleMs } from './ThumbStage'
import { touchScreen } from './renderBudget'

/** How long a hidden canvas stays: a phone's short wait, a desktop's long one. */
export function canvasKeepMs(touch: boolean = touchScreen()): number {
  return stageIdleMs(!touch)
}

/**
 * Whether a canvas should be mounted: while `shown`, and for canvasKeepMs after
 * it was last shown. Never mounted for a picture not yet shown.
 */
export function useCanvasKept(shown: boolean, touch: boolean = touchScreen()): boolean {
  const [kept, setKept] = useState(shown)
  useEffect(() => {
    if (shown) { setKept(true); return }
    if (!kept) return
    const t = setTimeout(() => setKept(false), canvasKeepMs(touch))
    return () => clearTimeout(t)
  }, [shown, kept, touch])
  return shown || kept
}
