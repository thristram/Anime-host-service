import axios from 'axios';

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_BATCH_SIZE = 150;
const TOKEN_REFRESH_BUFFER_MS = 60 * 1000;

export function createAksClient({
  baseUrl = process.env.AKS_BASE_URL || 'https://aks.thenoirclub.com',
  token = process.env.AKS_AUTH_TOKEN || '',
  oauthTokenUrl = process.env.AKS_OAUTH_TOKEN_URL || '',
  oauthClientId = process.env.AKS_OAUTH_CLIENT_ID || '',
  oauthClientSecret = process.env.AKS_OAUTH_CLIENT_SECRET || '',
  oauthScope = process.env.AKS_OAUTH_SCOPE || '',
  oauthAudience = process.env.AKS_OAUTH_AUDIENCE || '',
  timeout = 45000,
  http = axios,
  fetchImpl = fetch,
  cacheTtlMs = DEFAULT_CACHE_TTL_MS,
} = {}) {
  const root = String(baseUrl || '').trim().replace(/\/+$/, '');
  const staticToken = String(token || '').trim();
  const m2mConfig = {
    tokenUrl: String(oauthTokenUrl || '').trim(),
    clientId: String(oauthClientId || '').trim(),
    clientSecret: String(oauthClientSecret || '').trim(),
    scope: String(oauthScope || '').trim(),
    audience: String(oauthAudience || '').trim(),
  };

  const client = http.create
    ? http.create({
        baseURL: root,
        timeout,
        headers: { 'Content-Type': 'application/json' },
      })
    : http;

  const cache = new Map();
  let cachedM2M = { token: '', expiresAt: 0 };
  let inflightM2M = null;

  async function resolveServiceToken() {
    if (m2mConfig.tokenUrl && m2mConfig.clientId && m2mConfig.clientSecret) {
      if (cachedM2M.token && Date.now() < cachedM2M.expiresAt - TOKEN_REFRESH_BUFFER_MS) {
        return cachedM2M.token;
      }
      if (inflightM2M) return inflightM2M;
      inflightM2M = (async () => {
        try {
          const form = new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: m2mConfig.clientId,
            client_secret: m2mConfig.clientSecret,
          });
          if (m2mConfig.scope) form.set('scope', m2mConfig.scope);
          if (m2mConfig.audience) form.set('audience', m2mConfig.audience);

          const resp = await fetchImpl(m2mConfig.tokenUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form.toString(),
          });
          if (!resp.ok) {
            throw new Error(`AKS OAuth token request failed (${resp.status})`);
          }
          const doc = await resp.json();
          const accessToken = String(doc?.access_token || '').trim();
          const expiresInSec = Number(doc?.expires_in || 300);
          if (accessToken) {
            cachedM2M = { token: accessToken, expiresAt: Date.now() + expiresInSec * 1000 };
          }
          return accessToken;
        } finally {
          inflightM2M = null;
        }
      })();
      return inflightM2M;
    }
    return staticToken;
  }

  async function buildRequestConfig(bearerToken, extra = {}) {
    const forwarded = String(bearerToken || '').trim();
    const activeToken = forwarded || (await resolveServiceToken());
    if (!activeToken) return Object.keys(extra).length ? extra : undefined;
    return {
      ...extra,
      headers: {
        ...(extra.headers || {}),
        Authorization: `Bearer ${activeToken}`,
      },
    };
  }

  function getCached(key) {
    if (cacheTtlMs <= 0) return null;
    const hit = cache.get(key);
    if (!hit) return null;
    if (Date.now() > hit.expiresAt) {
      cache.delete(key);
      return null;
    }
    return hit.value;
  }

  function setCached(key, value) {
    if (cacheTtlMs <= 0) return value;
    cache.set(key, { value, expiresAt: Date.now() + cacheTtlMs });
    return value;
  }

  return {
    baseUrl: root,

    clearCache() {
      cache.clear();
    },

    async getSchedule(params = {}, { bearerToken } = {}) {
      const payload = {
        groupBy: 'weekday',
        includeNsfw: false,
        ...params,
      };
      const cacheKey = `schedule:${JSON.stringify(payload)}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;
      const cfg = await buildRequestConfig(bearerToken);
      const resp = await client.post('/v1/anime/schedule', payload, cfg);
      return setCached(cacheKey, resp.data);
    },

    async getSubject(id, { include = ['episodes', 'work', 'characters', 'staff'], refresh = 'snapshot', bearerToken } = {}) {
      const cleanId = String(id || '').trim();
      const cacheKey = `subject:${cleanId}:${include.join(',')}:${refresh}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;
      const cfg = await buildRequestConfig(bearerToken, {
        params: {
          ...(include.length ? { include: include.join(',') } : {}),
          ...(refresh ? { refresh } : {}),
        },
      });
      const resp = await client.get(`/v1/subjects/${encodeURIComponent(cleanId)}`, cfg);
      const result = setCached(cacheKey, resp.data);
      if (resp.data?.data?.id) {
        setCached(`batchItem:${cleanId}::${refresh}`, resp.data.data);
      }
      return result;
    },

    async batchSubjects(ids, { include = ['episodes', 'work'], refresh = 'snapshot', bearerToken } = {}) {
      const uniqueIds = [...new Set((ids || []).map((x) => String(x || '').trim()).filter(Boolean))];
      if (uniqueIds.length === 0) {
        return { data: { items: {}, missing: [], redirects: {} } };
      }

      const includeKey = [...include].sort().join(',');
      const items = {};
      const missing = [];
      const redirects = {};
      const uncachedIds = [];

      for (const id of uniqueIds) {
        const hit = getCached(`batchItem:${id}:${includeKey}:${refresh}`);
        if (hit) {
          items[id] = hit;
        } else {
          uncachedIds.push(id);
        }
      }

      if (uncachedIds.length > 0) {
        const cfg = await buildRequestConfig(bearerToken);
        for (let i = 0; i < uncachedIds.length; i += DEFAULT_BATCH_SIZE) {
          const chunk = uncachedIds.slice(i, i + DEFAULT_BATCH_SIZE);
          const resp = await client.post(
            '/v1/subjects/batch',
            { ids: chunk, include, refresh },
            cfg
          );
          const data = resp.data?.data || {};
          if (data.items) {
            for (const [sid, subj] of Object.entries(data.items)) {
              items[sid] = subj;
              setCached(`batchItem:${sid}:${includeKey}:${refresh}`, subj);
              if (includeKey !== '') {
                setCached(`batchItem:${sid}::${refresh}`, subj);
              }
            }
          }
          if (Array.isArray(data.missing)) missing.push(...data.missing);
          if (data.redirects) Object.assign(redirects, data.redirects);
        }
      }
      return { data: { items, missing, redirects } };
    },

    async getWork(workId, { bearerToken } = {}) {
      const cleanId = String(workId || '').trim();
      const cacheKey = `work:${cleanId}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;
      const cfg = await buildRequestConfig(bearerToken);
      const resp = await client.get(`/v1/works/${encodeURIComponent(cleanId)}`, cfg);
      return setCached(cacheKey, resp.data);
    },

    async getPerson(personId, { include = ['credits', 'voicedCharacters'], mediaTypes = ['ANIME'], limit = 25, bearerToken } = {}) {
      const cleanId = String(personId || '').trim();
      const cacheKey = `person:${cleanId}:${include.join(',')}:${mediaTypes.join(',')}:${limit}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;
      const cfg = await buildRequestConfig(bearerToken, {
        params: {
          include: include.join(','),
          mediaTypes: mediaTypes.join(','),
          limit,
        },
      });
      const resp = await client.get(`/v1/people/${encodeURIComponent(cleanId)}`, cfg);
      return setCached(cacheKey, resp.data);
    },

    async getCharacter(charId, { include = ['appearances'], mediaTypes = ['ANIME'], limit = 25, bearerToken } = {}) {
      const cleanId = String(charId || '').trim();
      const cacheKey = `character:${cleanId}:${include.join(',')}:${mediaTypes.join(',')}:${limit}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;
      const cfg = await buildRequestConfig(bearerToken, {
        params: {
          include: include.join(','),
          mediaTypes: mediaTypes.join(','),
          limit,
        },
      });
      const resp = await client.get(`/v1/characters/${encodeURIComponent(cleanId)}`, cfg);
      return setCached(cacheKey, resp.data);
    },

    async search({
      query,
      entityTypes = ['SUBJECT'],
      mediaTypes = ['ANIME'],
      limit = 20,
      fallback = 'local',
      fast = false,
      expandRelatedAnime = false,
      bearerToken,
    }) {
      const cleanQuery = String(query || '').trim();
      const cacheKey = `search:${cleanQuery.toLowerCase()}:${entityTypes.join(',')}:${mediaTypes.join(',')}:${limit}:${fallback}:${fast}:${expandRelatedAnime}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;
      const cfg = await buildRequestConfig(bearerToken);
      const resp = await client.post(
        '/v1/search',
        { query: cleanQuery, entityTypes, mediaTypes, limit, fallback, fast, expandRelatedAnime },
        cfg
      );
      return setCached(cacheKey, resp.data, 60_000);
    },

    async resolveExternal(refs, { fallback = 'snapshot', autoCreate = false, bearerToken } = {}) {
      if (!Array.isArray(refs) || refs.length === 0) {
        return { data: { items: [] } };
      }
      const cfg = await buildRequestConfig(bearerToken);
      const resp = await client.post(
        '/v1/resolve/external',
        { refs, fallback, autoCreate },
        cfg
      );
      return resp.data;
    },
  };
}

export default createAksClient();
