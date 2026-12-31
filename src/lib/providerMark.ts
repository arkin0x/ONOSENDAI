/**
 * The mark and name a cloud compute provider is shown with.
 *
 * HOSAKA's mark is a trademark of arkinox and is for HOSAKA alone. A provider
 * shows the logo it serves on /api/v1/provider. One that serves none gets the
 * HOSAKA mark only if it is the HOSAKA this build was made for (defaultHosakaUrl);
 * any other provider gets the neutral mark, never HOSAKA's. Likewise the name:
 * the provider's own, else HOSAKA for that HOSAKA, else the provider's host.
 */
import type { HosakaProvider } from './hosaka'

export const HOSAKA_MARK = '/hosaka-mark.png'
export const NEUTRAL_MARK = '/provider-mark.svg'

export interface ProviderMark {
  src: string
  name: string
}

function clean(url: string | undefined | null): string {
  return (url ?? '').trim().replace(/\/+$/, '')
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host || null
  } catch {
    return null
  }
}

export function providerMark(provider: HosakaProvider | null | undefined, apiUrl: string, hosakaUrl: string): ProviderMark {
  const isHosaka = clean(apiUrl) !== '' && clean(apiUrl) === clean(hosakaUrl)
  const logo = typeof provider?.logo === 'string' ? provider.logo.trim() : ''
  const named = typeof provider?.name === 'string' ? provider.name.trim() : ''
  return {
    src: logo || (isHosaka ? HOSAKA_MARK : NEUTRAL_MARK),
    name: named || (isHosaka ? 'HOSAKA' : hostOf(clean(apiUrl)) ?? 'Cloud compute'),
  }
}
