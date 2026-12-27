/**
 * CodexBackButton.tsx - CODEX, while something a CODEX row showed in the world is up (a well's VIEW WELL or ORBIT, a
 * sprite card's VIEW or ROUTE from the CODEX): back to the CODEX as it was (terrain/codexBack.ts; owner, 2026-12-27).
 * A codex row's own button look (a sprite card's VIEW SPRITE), with lucide's arrow-left. Escape does the same, before
 * the VIEW's own Escape; the device's back does too (codexBack.ts).
 */

import { ArrowLeft } from 'lucide-react'
import { useEscape } from '../hooks/useEscape'
import { backToCodex, useCodexBack } from '../terrain/codexBack'

export function CodexBackButton(): JSX.Element | null {
  const shown = useCodexBack((s) => s.back !== null)
  useEscape('menu', shown, backToCodex)
  if (!shown) return null
  return (
    <button type="button" className="spritecard__view codexback chamfered" onClick={(ev) => { ev?.currentTarget?.blur?.(); backToCodex() }}>
      <ArrowLeft size={13} strokeWidth={2.25} aria-hidden />CODEX
    </button>
  )
}
