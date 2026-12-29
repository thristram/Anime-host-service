import { createTraktProvider } from './traktProvider.js';

/**
 * Reusable ExternalSyncProvider registry.
 * Adding a future provider (Bangumi, AniList, MAL, Simkl) requires only:
 *   1. Implementing an ExternalSyncProvider adapter file under lib/integrations/providers/
 *   2. Registering it here (auto-enabled whenever its clientIdEnv + clientSecretEnv are set)
 */
export function createProviderRegistry({ providers, env = process.env, fetchImpl = fetch } = {}) {
  const providerList = providers || [createTraktProvider({ fetchImpl })];
  const byId = new Map();
  for (const provider of providerList) {
    if (!provider?.id) throw new Error('ExternalSyncProvider must define an id');
    byId.set(provider.id, provider);
  }

  function getCredentials(provider) {
    const clientId = String(env[provider.oauth.clientIdEnv] || '').trim();
    const clientSecret = String(env[provider.oauth.clientSecretEnv] || '').trim();
    return { clientId, clientSecret };
  }

  function isConfigured(provider) {
    const { clientId, clientSecret } = getCredentials(provider);
    if (!clientId) return false;
    // Public PKCE providers may not require clientSecret; confidential providers do
    return provider.oauth.usePkce ? true : Boolean(clientSecret);
  }

  return {
    get(providerId) {
      return byId.get(String(providerId || '').toLowerCase()) || null;
    },

    getCredentials(providerId) {
      const provider = byId.get(String(providerId || '').toLowerCase());
      if (!provider) return null;
      return getCredentials(provider);
    },

    isConfigured(providerId) {
      const provider = byId.get(String(providerId || '').toLowerCase());
      return provider ? isConfigured(provider) : false;
    },

    list() {
      return [...byId.values()].map((p) => ({
        id: p.id,
        displayName: p.displayName,
        configured: isConfigured(p),
        capabilities: p.capabilities,
      }));
    },

    listConfiguredProviders() {
      return [...byId.values()].filter((p) => isConfigured(p));
    },
  };
}

export default createProviderRegistry();
