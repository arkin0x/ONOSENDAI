import { defaultHosakaUrl } from '../lib/hosaka'
import { providerMark, type ProviderMark } from '../lib/providerMark'
import { useCyberspace } from '../store/useCyberspace'

/** The connected provider's mark and name (lib/providerMark.ts). */
export function useProviderMark(): ProviderMark {
  const provider = useCyberspace((s) => s.cloud.provider)
  const apiUrl = useCyberspace((s) => s.cloudPrefs.apiUrl)
  return providerMark(provider, apiUrl, defaultHosakaUrl())
}
