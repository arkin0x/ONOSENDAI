/**
 * FlareWork.tsx - a thin arc turning round a flare's hotbar slot while its
 * work runs (owner, 2026-12-11: "maybe in the hotbar we need a spinner
 * indicating that the flare is doing something"): from placing until the
 * work is done, or fails, or the flare is put out (store/useFlares.ts
 * flareWorking). No words and no number. Under reduced motion it holds
 * still, a steady arc (styles.css .flare-work).
 */

export function FlareWork(): JSX.Element {
  return (
    <svg className="flare-work" viewBox="0 0 40 40" aria-hidden focusable="false">
      <circle cx="20" cy="20" r="18" pathLength={100} />
    </svg>
  )
}
