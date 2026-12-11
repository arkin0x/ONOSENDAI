/**
 * CyberspaceLinksSetting.tsx: Settings > Interface > Open cyberspace links
 * here (owner, 2026-12-10: "especially making onosendai support
 * web+cyberspace"; lib/cyberspaceLink.ts).
 *
 * ALLOW asks the browser to send `web+cyberspace:` links, tapped in any other
 * page or app, to this site (navigator.registerProtocolHandler). Never asked
 * on its own: Chrome, Edge and Firefox all answer it with a prompt of their
 * own, and a prompt nobody asked for is not wanted (owner). Only shown where
 * the browser can do it: Safari and the phone browsers cannot, and on a phone
 * the installed app takes the links through its manifest instead
 * (public/site.webmanifest protocol_handlers).
 *
 * Not in the newcomer view, which keeps Interface to the basics.
 *
 * The browser never says what was answered, so after a tap the button says
 * ASKED, at the same width; a browser that refuses to ask says so in the
 * gray line.
 */

import { useState } from 'react'
import { Check, Link2 } from 'lucide-react'
import { handlerUrl, WEB_SCHEME } from '../lib/cyberspaceLink'
import { useNewcomerView } from '../newcomer/useNewcomer'

export const CYBERSPACE_LINKS_ROW = 'view-cyberspace-links'
export const CYBERSPACE_LINKS_TITLE = 'Open cyberspace links here'
export const CYBERSPACE_LINKS_HINT = 'A web+cyberspace: link tapped in another app or page opens the place in ONOSENDAI.'
export const CYBERSPACE_LINKS_REFUSED = 'This browser would not take them.'

type Nav = Pick<Navigator, 'registerProtocolHandler'>

/** Whether this browser can be asked to open the links here. */
export function canRegisterLinks(nav: Partial<Nav> | undefined = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  return typeof nav?.registerProtocolHandler === 'function'
}

/** Ask the browser; false when it refused to ask at all (a private window, a scheme it will not take). */
export function registerLinks(nav: Nav = navigator, origin?: string): boolean {
  try {
    nav.registerProtocolHandler(WEB_SCHEME, handlerUrl(origin ?? window.location.origin))
    return true
  } catch {
    return false
  }
}

export function CyberspaceLinksSetting(): JSX.Element | null {
  const [state, setState] = useState<'idle' | 'asked' | 'refused'>('idle')
  const plain = useNewcomerView()
  if (plain || !canRegisterLinks()) return null
  return (
    <div className="ui-field cslinks" role="group" aria-labelledby={`${CYBERSPACE_LINKS_ROW}-title`}>
      <span className="ui-field__text cslinks__text">
        <span className="ui-field__label" id={`${CYBERSPACE_LINKS_ROW}-title`}>{CYBERSPACE_LINKS_TITLE}</span>
        <span className="ui-field__hint">{state === 'refused' ? CYBERSPACE_LINKS_REFUSED : CYBERSPACE_LINKS_HINT}</span>
      </span>
      <button
        type="button"
        id={CYBERSPACE_LINKS_ROW}
        className={`cham-btn cslinks__btn${state === 'asked' ? ' is-on' : ''}`}
        onClick={() => setState(registerLinks() ? 'asked' : 'refused')}
      >
        {state === 'asked' ? <Check size={12} strokeWidth={2.25} aria-hidden="true" /> : <Link2 size={12} strokeWidth={2.25} aria-hidden="true" />}
        {state === 'asked' ? 'ASKED' : 'ALLOW'}
      </button>
    </div>
  )
}
