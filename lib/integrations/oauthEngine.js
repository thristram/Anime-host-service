import ExternalIntegration from '../../models/ExternalIntegration.js';
import OAuthState from '../../models/OAuthState.js';
import { decryptSecret, encryptSecret, generatePkcePair, generateStateNonce } from './crypto.js';
import defaultRegistry from './providers/registry.js';

const STATE_TTL_MS = 10 * 60 * 1000;
const REFRESH_BUFFER_MS = 5 * 60 * 1000;

export function createOAuthClientEngine({
  registry = defaultRegistry,
  integrationModel = ExternalIntegration,
  oauthStateModel = OAuthState,
  fetchImpl = fetch,
  encryptionKey = process.env.INTEGRATION_ENCRYPTION_KEY,
} = {}) {
  // Single-flight refresh lock per `${customerId}:${provider}` prevents rotating refresh-token races
  const refreshLocks = new Map();

  function requireProvider(providerId) {
    const provider = registry.get(providerId);
    if (!provider) {
      const err = new Error(`Unsupported integration provider: ${providerId}`);
      err.status = 404;
      throw err;
    }
    if (!registry.isConfigured(provider.id)) {
      const err = new Error(`Integration provider is not configured: ${provider.id}`);
      err.status = 503;
      throw err;
    }
    return { provider, creds: registry.getCredentials(provider.id) };
  }

  async function requestToken(provider, creds, formParams) {
    const headers = {
      'Content-Type': 'application/json',
      ...(typeof provider.oauth.extraHeaders === 'function' ? provider.oauth.extraHeaders(creds.clientId) : {}),
    };

    const bodyObj = { ...formParams };
    if (provider.oauth.tokenAuthMethod === 'basic') {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
      headers.Authorization = `Basic ${basic}`;
    } else {
      bodyObj.client_id = creds.clientId;
      if (creds.clientSecret) bodyObj.client_secret = creds.clientSecret;
    }

    const resp = await fetchImpl(provider.oauth.tokenUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`${provider.id} token exchange failed (${resp.status}): ${text.slice(0, 180)}`);
    }
    return resp.json();
  }

  return {
    registry,

    async startAuthorization({ providerId, customerId, redirectUri }) {
      const { provider, creds } = requireProvider(providerId);
      const state = generateStateNonce();
      const pkce = provider.oauth.usePkce ? generatePkcePair() : null;

      await oauthStateModel.create({
        state,
        customerId: String(customerId),
        provider: provider.id,
        codeVerifier: pkce?.codeVerifier || null,
        redirectUri: String(redirectUri),
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
      });

      const url = new URL(provider.oauth.authorizeUrl);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', creds.clientId);
      url.searchParams.set('redirect_uri', String(redirectUri));
      url.searchParams.set('state', state);
      if (Array.isArray(provider.oauth.scopes) && provider.oauth.scopes.length > 0) {
        url.searchParams.set('scope', provider.oauth.scopes.join(' '));
      }
      if (pkce) {
        url.searchParams.set('code_challenge', pkce.codeChallenge);
        url.searchParams.set('code_challenge_method', pkce.method);
      }
      for (const [k, v] of Object.entries(provider.oauth.extraAuthorizeParams || {})) {
        url.searchParams.set(k, v);
      }

      return { provider: provider.id, authorizeUrl: url.toString(), state };
    },

    async exchangeCode({ providerId, customerId, code, state }) {
      const { provider, creds } = requireProvider(providerId);
      const storedState = await oauthStateModel.findOneAndDelete({
        state: String(state),
        customerId: String(customerId),
        provider: provider.id,
      });

      if (!storedState || (storedState.expiresAt && new Date(storedState.expiresAt).getTime() < Date.now())) {
        const err = new Error('Invalid or expired OAuth state');
        err.status = 400;
        throw err;
      }

      const tokenParams = {
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: storedState.redirectUri,
      };
      if (storedState.codeVerifier) {
        tokenParams.code_verifier = storedState.codeVerifier;
      }

      const tokenDoc = await requestToken(provider, creds, tokenParams);
      const accessToken = String(tokenDoc.access_token || '');
      if (!accessToken) {
        throw new Error(`${provider.id} did not return an access_token`);
      }
      const refreshToken = String(tokenDoc.refresh_token || '');
      const expiresInSec = Number(tokenDoc.expires_in || 0);
      const expiresAt = expiresInSec > 0 ? new Date(Date.now() + expiresInSec * 1000) : null;

      let profile = { externalUserId: '', externalUsername: '' };
      if (typeof provider.fetchProfile === 'function') {
        try {
          profile = await provider.fetchProfile({ accessToken, clientId: creds.clientId });
        } catch (err) {
          console.warn(`Profile fetch failed for ${provider.id}:`, err.message);
        }
      }

      const saved = await integrationModel.findOneAndUpdate(
        { customerId: String(customerId), provider: provider.id },
        {
          $set: {
            externalUserId: profile.externalUserId || '',
            externalUsername: profile.externalUsername || '',
            accessTokenEnc: encryptSecret(accessToken, encryptionKey),
            refreshTokenEnc: refreshToken ? encryptSecret(refreshToken, encryptionKey) : '',
            expiresAt,
            scopes: typeof tokenDoc.scope === 'string' ? tokenDoc.scope.split(/\s+/).filter(Boolean) : provider.oauth.scopes,
            status: 'active',
            lastError: null,
          },
          $inc: { tokenVersion: 1 },
        },
        { upsert: true, new: true }
      );

      return {
        provider: provider.id,
        connected: true,
        username: saved.externalUsername || profile.externalUsername || '',
        expiresAt: saved.expiresAt,
      };
    },

    async getValidAccessToken(customerId, providerId) {
      const { provider, creds } = requireProvider(providerId);
      const doc = await integrationModel.findOne({ customerId: String(customerId), provider: provider.id });
      if (!doc || doc.status !== 'active') {
        return null;
      }

      const needsRefresh = doc.expiresAt && new Date(doc.expiresAt).getTime() - Date.now() <= REFRESH_BUFFER_MS;
      if (!needsRefresh) {
        return { accessToken: decryptSecret(doc.accessTokenEnc, encryptionKey), clientId: creds.clientId, doc };
      }

      if (!doc.refreshTokenEnc) {
        return { accessToken: decryptSecret(doc.accessTokenEnc, encryptionKey), clientId: creds.clientId, doc };
      }

      const lockKey = `${customerId}:${provider.id}`;
      if (refreshLocks.has(lockKey)) {
        return refreshLocks.get(lockKey);
      }

      const refreshPromise = (async () => {
        try {
          const refreshToken = decryptSecret(doc.refreshTokenEnc, encryptionKey);
          const tokenDoc = await requestToken(provider, creds, {
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
          });
          const nextAccess = String(tokenDoc.access_token || '');
          const nextRefresh = String(tokenDoc.refresh_token || refreshToken);
          const expiresInSec = Number(tokenDoc.expires_in || 0);
          const expiresAt = expiresInSec > 0 ? new Date(Date.now() + expiresInSec * 1000) : null;

          const updated = await integrationModel.findOneAndUpdate(
            { customerId: String(customerId), provider: provider.id, tokenVersion: doc.tokenVersion },
            {
              $set: {
                accessTokenEnc: encryptSecret(nextAccess, encryptionKey),
                refreshTokenEnc: encryptSecret(nextRefresh, encryptionKey),
                expiresAt,
                status: 'active',
                lastError: null,
              },
              $inc: { tokenVersion: 1 },
            },
            { new: true }
          );
          return { accessToken: nextAccess, clientId: creds.clientId, doc: updated || doc };
        } catch (err) {
          await integrationModel.updateOne(
            { customerId: String(customerId), provider: provider.id },
            { $set: { status: 'needs_reauth', lastError: err.message } }
          );
          throw err;
        } finally {
          refreshLocks.delete(lockKey);
        }
      })();

      refreshLocks.set(lockKey, refreshPromise);
      return refreshPromise;
    },

    async disconnect(customerId, providerId) {
      const provider = registry.get(providerId);
      if (!provider) {
        const err = new Error(`Unsupported integration provider: ${providerId}`);
        err.status = 404;
        throw err;
      }
      const doc = await integrationModel.findOne({ customerId: String(customerId), provider: provider.id });
      if (doc && provider.oauth.revokeUrl && registry.isConfigured(provider.id)) {
        try {
          const creds = registry.getCredentials(provider.id);
          const accessToken = decryptSecret(doc.accessTokenEnc, encryptionKey);
          await fetchImpl(provider.oauth.revokeUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(typeof provider.oauth.extraHeaders === 'function' ? provider.oauth.extraHeaders(creds.clientId) : {}),
            },
            body: JSON.stringify({
              token: accessToken,
              client_id: creds.clientId,
              ...(creds.clientSecret ? { client_secret: creds.clientSecret } : {}),
            }),
          });
        } catch {
          // Best-effort revocation
        }
      }
      await integrationModel.deleteOne({ customerId: String(customerId), provider: provider.id });
      return { provider: provider.id, connected: false };
    },

    async listProviderStatuses(customerId) {
      const docs = await integrationModel.find({ customerId: String(customerId) }).lean();
      const byProvider = new Map(docs.map((d) => [d.provider, d]));
      return registry.list().map((meta) => {
        const doc = byProvider.get(meta.id);
        return {
          ...meta,
          connected: Boolean(doc && doc.status === 'active'),
          status: doc?.status || 'disconnected',
          username: doc?.externalUsername || null,
          lastPullAt: doc?.lastPullAt || null,
          lastPushAt: doc?.lastPushAt || null,
          lastError: doc?.lastError || null,
        };
      });
    },
  };
}

export default createOAuthClientEngine();
