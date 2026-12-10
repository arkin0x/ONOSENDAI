/**
 * CyberspaceLinkText.tsx: words with their `cyberspace:` and
 * `web+cyberspace:` links tappable (lib/cyberspaceLink.ts linkPieces), for
 * chat lines, comments, messages and agent talk.
 *
 * A link is drawn as written and opens its place in the app exactly as a /C/
 * link does (store/useCoordRoute.ts openCoordLink): the address becomes
 * /C/<hex> and Back closes it again. Any modal open over the scene closes
 * first, as every VIEW does (modalStack leaveModals). Its href is the /C/
 * path, so a middle click or a long press opens it in a new tab as a /C/ link.
 * Text without a link is returned as it was, one text node.
 */

import { Fragment, useMemo, type KeyboardEvent, type MouseEvent } from 'react'
import { linkPieces } from '../lib/cyberspaceLink'
import { openCoordLink } from '../store/useCoordRoute'
import { leaveModals } from './modalStack'

/** Open a tapped link's place in the app. */
export function openCyberspaceLink(hex: string): void {
  leaveModals()
  openCoordLink(hex)
}

export function CyberspaceLinkText({ text }: { text: string }): JSX.Element {
  const pieces = useMemo(() => linkPieces(text), [text])
  if (pieces.length === 1 && !('hex' in pieces[0])) return <>{text}</>
  return (
    <>
      {pieces.map((p, i) => ('hex' in p
        ? (
          <a
            key={i}
            className="cslink"
            href={`/C/${p.hex}`}
            title={`/C/${p.hex}`}
            // Enter (which also clicks it) and Space stay with the link: a row it sits in (an inventory row) is not picked too.
            onKeyDown={(e: KeyboardEvent<HTMLAnchorElement>) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation() }}
            onClick={(e: MouseEvent<HTMLAnchorElement>) => {
              // A click with a modifier opens the /C/ address in a tab of its own, as the browser does.
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
              e.preventDefault()
              e.stopPropagation()
              openCyberspaceLink(p.hex)
            }}
          >
            {p.text}
          </a>
          )
        : <Fragment key={i}>{p.text}</Fragment>))}
    </>
  )
}
