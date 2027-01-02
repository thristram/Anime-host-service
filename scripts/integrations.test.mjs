import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { createApp } from '../app.js';
import { decryptSecret, encryptSecret, generatePkcePair } from '../lib/integrations/crypto.js';
import { createOAuthClientEngine } from '../lib/integrations/oauthEngine.js';
import { createProviderRegistry } from '../lib/integrations/providers/registry.js';
import { createTraktProvider } from '../lib/integrations/providers/traktProvider.js';
import { createSyncDispatcher } from '../lib/integrations/syncDispatcher.js';
import { createIntegrationsRouter } from '../routes/integrations.js';

const TEST_ENC_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function createInMemoryStateModel() {
  const rows = new Map();
  return {
    async create(doc) {
      rows.set(doc.state, { ...doc });
      return doc;
    },
    async findOneAndDelete(filter) {
      const doc = rows.get(filter.state);
      if (!doc || doc.customerId !== filter.customerId || doc.provider !== filter.provider) return null;
      rows.delete(filter.state);
      return doc;
    },
  };
}

function createInMemoryIntegrationModel() {
  const rows = new Map();
  const key = (cid, prov) => `${cid}:${prov}`;
  return {
    rows,
    async findOne(filter) {
      return rows.get(key(filter.customerId, filter.provider)) || null;
    },
    find(filter) {
      const matched = [...rows.values()].filter((d) => {
        if (filter.customerId && d.customerId !== filter.customerId) return false;
        if (filter.status && d.status !== filter.status) return false;
        return true;
      });
      return { async lean() { return matched.map((m) => ({ ...m })); } };
    },
    async findOneAndUpdate(filter, update) {
      const k = key(filter.customerId, filter.provider);
      const existing = rows.get(k) || { customerId: filter.customerId, provider: filter.provider, tokenVersion: 0 };
      if (filter.tokenVersion !== undefined && existing.tokenVersion !== filter.tokenVersion) return null;
      const next = {
        ...existing,
        ...(update.$set || {}),
        tokenVersion: existing.tokenVersion + (update.$inc?.tokenVersion || 0),
      };
      rows.set(k, next);
      return next;
    },
    async updateOne(filter, update) {
      const k = key(filter.customerId, filter.provider);
      const existing = rows.get(k);
      if (existing) rows.set(k, { ...existing, ...(update.$set || {}) });
    },
    async deleteOne(filter) {
      rows.delete(key(filter.customerId, filter.provider));
    },
  };
}

test('crypto helpers perform AES-256-GCM round-trip and valid PKCE S256', () => {
  const cipher = encryptSecret('super-secret-oauth-token', TEST_ENC_KEY);
  assert.notEqual(cipher, 'super-secret-oauth-token');
  assert.equal(decryptSecret(cipher, TEST_ENC_KEY), 'super-secret-oauth-token');

  const pkce = generatePkcePair();
  assert.equal(pkce.method, 'S256');
  const expectedChallenge = crypto.createHash('sha256').update(pkce.codeVerifier).digest('base64url');
  assert.equal(pkce.codeChallenge, expectedChallenge);
});

test('OAuthClientEngine is provider-agnostic (Trakt + dynamically registered 2nd provider) and uses single-flight refresh locking', async () => {
  const stateModel = createInMemoryStateModel();
  const integrationModel = createInMemoryIntegrationModel();
  let refreshCalls = 0;

  const mockFetch = async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : {};
    if (String(url).includes('/oauth/token')) {
      if (body.grant_type === 'refresh_token') {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return {
          ok: true,
          async json() {
            return { access_token: 'refreshed-access', refresh_token: 'refreshed-rt', expires_in: 3600 };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return { access_token: 'initial-access', refresh_token: 'initial-rt', expires_in: 10 }; // Near expiry -> triggers refresh
        },
      };
    }
    if (String(url).includes('/users/settings')) {
      return { ok: true, async json() { return { user: { username: 'trakt_hero', ids: { slug: 'trakt-hero' } } }; } };
    }
    return { ok: true, async json() { return {}; } };
  };

  // Register both Trakt AND a 2nd provider (AniList) with PKCE enabled -> proves zero-route-change extensibility
  const mockAniListProvider = {
    id: 'anilist',
    displayName: 'AniList',
    oauth: {
      authorizeUrl: 'https://anilist.co/api/v2/oauth/authorize',
      tokenUrl: 'https://anilist.co/api/v2/oauth/token',
      clientIdEnv: 'ANILIST_CLIENT_ID',
      clientSecretEnv: 'ANILIST_CLIENT_SECRET',
      scopes: [],
      usePkce: true,
      tokenAuthMethod: 'body',
    },
    capabilities: { externalIdProvider: 'anilist', supportsEpisodeWatch: true, supportsSeasonStatus: true, supportsBidirectionalPull: true },
    async fetchProfile() { return { externalUserId: 'al_9', externalUsername: 'ani_user' }; },
  };

  const registry = createProviderRegistry({
    providers: [createTraktProvider({ fetchImpl: mockFetch }), mockAniListProvider],
    env: {
      TRAKT_CLIENT_ID: 't_cid', // Public PKCE client — no TRAKT_CLIENT_SECRET required!
      ANILIST_CLIENT_ID: 'a_cid',
      ANILIST_CLIENT_SECRET: 'a_csec',
    },
  });

  const engine = createOAuthClientEngine({
    registry,
    integrationModel,
    oauthStateModel: stateModel,
    fetchImpl: mockFetch,
    encryptionKey: TEST_ENC_KEY,
  });

  // 1. Both providers appear dynamically via HTTP routes
  const router = createIntegrationsRouter({
    oauthEngine: engine,
    syncDispatcher: { async pullFromProvider() { return { importedEpisodes: 0 }; }, async pullAllConnected() { return []; }, async flushOutbox() {} },
  });
  const mockDb = { async connect() { return true; }, isConnected() { return true; } };
  const mockAuth = (req, _res, next) => { req.customerId = '60000215'; req.auth = { customerId: '60000215' }; next(); };
  const { server, baseUrl } = await startTestServer(createApp({ db: mockDb, authMiddleware: mockAuth, integrationsRouter: router }));

  try {
    const listRes = await (await fetch(`${baseUrl}/api/integrations/providers`)).json();
    assert.deepEqual(listRes.data.map((p) => p.id), ['trakt', 'anilist']);
    assert.equal(listRes.data[0].configured, true);
    assert.equal(listRes.data[1].configured, true);

    // 2. Authorize AniList (verifies PKCE code_challenge is injected automatically)
    const alAuth = await (await fetch(`${baseUrl}/api/integrations/anilist/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirectUri: 'cour://oauth-callback/anilist' }),
    })).json();
    assert.ok(alAuth.data.authorizeUrl.includes('code_challenge='));
    assert.ok(alAuth.data.authorizeUrl.includes('code_challenge_method=S256'));

    // 3. Authorize & exchange Trakt (PKCE public client without secret)
    const trAuth = await (await fetch(`${baseUrl}/api/integrations/trakt/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirectUri: 'cour://oauth-callback/trakt' }),
    })).json();
    assert.ok(trAuth.data.authorizeUrl.includes('code_challenge='));
    assert.ok(trAuth.data.authorizeUrl.includes('code_challenge_method=S256'));

    const trExch = await (await fetch(`${baseUrl}/api/integrations/trakt/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'auth_code_123', state: trAuth.data.state }),
    })).json();
    assert.equal(trExch.data.connected, true);
    assert.equal(trExch.data.username, 'trakt_hero');

    // Replay of consumed state must fail with 400
    const replay = await fetch(`${baseUrl}/api/integrations/trakt/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'auth_code_123', state: trAuth.data.state }),
    });
    assert.equal(replay.status, 400);

    // 4. Single-flight concurrent refresh: 3 parallel getValidAccessToken calls trigger ONLY 1 upstream refresh!
    const [r1, r2, r3] = await Promise.all([
      engine.getValidAccessToken('60000215', 'trakt'),
      engine.getValidAccessToken('60000215', 'trakt'),
      engine.getValidAccessToken('60000215', 'trakt'),
    ]);
    assert.equal(refreshCalls, 1);
    assert.equal(r1.accessToken, 'refreshed-access');
    assert.equal(r2.accessToken, 'refreshed-access');
    assert.equal(r3.accessToken, 'refreshed-access');

    // 5. Public HTTPS OAuth callback bounce redirects cleanly to native iOS scheme without auth
    const bounce = await fetch(`${baseUrl}/oauth/callback/trakt?code=abc123&state=st456&ignored=1`, { redirect: 'manual' });
    assert.equal(bounce.status, 302);
    assert.equal(bounce.headers.get('location'), 'com.thenoirclub.cour://oauth-callback/trakt?code=abc123&state=st456');

    const badBounce = await fetch(`${baseUrl}/oauth/callback/bad.prov!`, { redirect: 'manual' });
    assert.equal(badBounce.status, 400);

    // 6. Disconnect
    const delRes = await (await fetch(`${baseUrl}/api/integrations/trakt`, { method: 'DELETE' })).json();
    assert.equal(delRes.data.connected, false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('TraktProvider + SyncDispatcher map episodeOffset outbound and pull multi-season TMDB history inbound into statusType=52 only', async () => {
  const sentPayloads = [];
  const writtenCollectionOps = [];

  const mockFetch = async (url, opts) => {
    if (String(url).includes('/sync/history')) {
      sentPayloads.push({ url, body: JSON.parse(opts.body) });
      return { ok: true, async json() { return { added: { episodes: 1 } }; } };
    }
    if (String(url).includes('/sync/playback/episodes')) {
      return {
        ok: true,
        async json() {
          return [
            {
              progress: 52.4,
              paused_at: '2026-01-21T10:00:00Z',
              episode: { season: 1, number: 26 }, // Oshi no Ko S3 Ep 2 (offset 24) half-watched!
              show: { ids: { tmdb: 203737 } },
            },
          ];
        },
      };
    }
    if (String(url).includes('/sync/watched/shows')) {
      return {
        ok: true,
        async json() {
          return [
            {
              show: { ids: { tmdb: 203737 } }, // Oshi no Ko
              seasons: [
                {
                  number: 1,
                  episodes: [
                    { number: 1, last_watched_at: '2026-01-10T00:00:00Z' },
                    { number: 25, last_watched_at: '2026-01-20T00:00:00Z' }, // S3 Ep 1 (offset 24)
                  ],
                },
              ],
            },
          ];
        },
      };
    }
    return { ok: true, async json() { return {}; } };
  };

  const subjS1 = {
    id: 'aks_oshi_s1',
    workId: 'aks_work_oshi',
    // Verify null seasonNumber/episodeOffset safely default to season 1, offset 0 (not 0!)
    externalRefs: [{ provider: 'tmdb', externalId: '203737', seasonNumber: null, episodeOffset: null }],
    episodes: [{ id: 'ep_s1_1', epNumber: 1, episodeType: 'MAIN', airDate: '2023-04-12' }],
  };
  const subjS3 = {
    id: 'aks_oshi_s3',
    workId: 'aks_work_oshi',
    externalRefs: [{ provider: 'tmdb', externalId: '203737', seasonNumber: 1, episodeOffset: 24 }],
    episodes: [
      { id: 'ep_s3_1', epNumber: 1, episodeType: 'MAIN', airDate: '2026-01-14' },
      { id: 'ep_s3_2', epNumber: 2, episodeType: 'MAIN', airDate: '2026-01-21' },
    ],
  };

  const mockAksClient = {
    async getSubject(id) { return { data: id === 'aks_oshi_s3' ? subjS3 : subjS1 }; },
    async resolveExternal() {
      // Matches real AKS OpenAPI ResolveExternalResponse { resolved: [...] }
      return { data: { resolved: [{ input: { externalId: '203737' }, aksId: 'aks_oshi_s1', matchStatus: 'MATCHED' }] } };
    },
    async batchSubjects(ids) {
      const items = {};
      if (ids.includes('aks_oshi_s1')) items.aks_oshi_s1 = subjS1;
      if (ids.includes('aks_oshi_s3')) items.aks_oshi_s3 = subjS3;
      return { data: { items } };
    },
    async getWork() {
      return {
        data: {
          members: [
            { subjectId: 'aks_oshi_s1', mediaType: 'ANIME' },
            { subjectId: 'aks_oshi_s3', mediaType: 'ANIME' },
          ],
        },
      };
    },
  };

  const trakt = createTraktProvider({ fetchImpl: mockFetch });
  const registry = createProviderRegistry({
    providers: [trakt],
    env: { TRAKT_CLIENT_ID: 't_cid', TRAKT_CLIENT_SECRET: 't_csec' },
  });

  // Outbound: Oshi no Ko S3 Ep 2 + offset 24 -> Trakt S01E26
  const pushResult = await trakt.pushEpisodeProgress(
    { accessToken: 'tok', clientId: 't_cid', aksClient: mockAksClient },
    { aksSubjectId: 'aks_oshi_s3', aksEpisodeId: 'ep_s3_2', episodeNumber: 2, watched: true, occurredAt: '2026-01-22T00:00:00Z' }
  );
  assert.equal(pushResult.synced, true);
  assert.equal(pushResult.episode, 26);
  assert.equal(sentPayloads[0].body.shows[0].seasons[0].episodes[0].number, 26);

  // Inbound pull via SyncDispatcher
  const integrationModel = createInMemoryIntegrationModel();
  await integrationModel.findOneAndUpdate(
    { customerId: '60000215', provider: 'trakt' },
    { $set: { accessTokenEnc: encryptSecret('tok', TEST_ENC_KEY), status: 'active', expiresAt: new Date(Date.now() + 3600_000) }, $inc: { tokenVersion: 1 } }
  );
  const engine = createOAuthClientEngine({ registry, integrationModel, oauthStateModel: createInMemoryStateModel(), fetchImpl: mockFetch, encryptionKey: TEST_ENC_KEY });
  const dispatcher = createSyncDispatcher({
    oauthEngine: engine,
    aksClient: mockAksClient,
    integrationModel,
    outboxModel: { find: () => ({ limit: async () => [] }) },
    collectionManagerFactory: () => ({
      async updateCustomerCollection(ops) { writtenCollectionOps.push(...ops); },
    }),
  });

  const pullRes = await dispatcher.pullFromProvider('60000215', 'trakt');
  assert.equal(pullRes.importedEpisodes, 3);
  // Must resolve BOTH S1 Ep 1 and S3 Ep 1 (from Trakt E25 - offset 24) AND S3 Ep 2 half-watched playback (status=2, progress=52.4)
  assert.ok(writtenCollectionOps.some((o) => o.contentId === 'ep_s1_1' && o.refId === 'aks_oshi_s1' && o.statusType === 52 && o.status === 1));
  assert.ok(writtenCollectionOps.some((o) => o.contentId === 'ep_s3_1' && o.refId === 'aks_oshi_s3' && o.statusType === 52 && o.status === 1));
  assert.ok(writtenCollectionOps.some((o) => o.contentId === 'ep_s3_2' && o.refId === 'aks_oshi_s3' && o.statusType === 52 && o.status === 2 && o.context.includes('52.4')));
  // Must auto-unify watchStatus (statusType=50): S1 (1/1 eps) -> Watched (1), S3 (1/2 eps) -> Following (2)
  assert.ok(writtenCollectionOps.some((o) => o.contentId === 'aks_oshi_s1' && o.statusType === 50 && o.status === 1));
  assert.ok(writtenCollectionOps.some((o) => o.contentId === 'aks_oshi_s3' && o.statusType === 50 && (o.status === 2 || o.status === 3)));
  // Must NEVER write ADH download statusType=51
  assert.equal(writtenCollectionOps.some((o) => o.statusType === 51), false);

  // Explicit soft-uncollect tombstone test: if a user soft-uncollected aks_oshi_s1 (collected: false),
  // Trakt pull must NOT overwrite statusType=65 back to 1 for aks_oshi_s1 while still auto-collecting aks_oshi_s3.
  const tombstoneOps = [];
  const tombstoneDispatcher = createSyncDispatcher({
    oauthEngine: engine,
    aksClient: mockAksClient,
    integrationModel,
    outboxModel: { find: () => ({ limit: async () => [] }) },
    collectionManagerFactory: () => ({
      async getCustomerWatchCollection() {
        return { aks_oshi_s1: { contentId: 'aks_oshi_s1', collected: false, watchStatus: 1 } };
      },
      async updateCustomerCollection(ops) { tombstoneOps.push(...ops); },
    }),
  });
  await tombstoneDispatcher.pullFromProvider('60000215', 'trakt');
  assert.equal(tombstoneOps.some((o) => o.refId === 'aks_oshi_s1' && o.statusType === 65 && o.status === 1), false);
  assert.equal(tombstoneOps.some((o) => o.refId === 'aks_oshi_s3' && o.statusType === 65 && o.status === 1), true);

  // Fallback test: when Trakt /sync/watched/shows omits `seasons` (Trakt Discussion #775),
  // TraktProvider must automatically fall back to /sync/history/episodes and still reconcile episodes.
  const fallbackFetch = async (url) => {
    if (String(url).includes('/sync/playback/episodes')) {
      return {
        ok: true,
        async json() {
          return [
            {
              progress: 52.4,
              paused_at: '2026-01-21T10:00:00Z',
              episode: { season: 1, number: 26 }, // Oshi no Ko S3 Ep 2 (offset 24) half-watched!
              show: { ids: { tmdb: 203737 } },
            },
          ];
        },
      };
    }
    if (String(url).includes('/sync/watched/shows')) {
      return {
        ok: true,
        headers: { get: () => '1' },
        async json() {
          return [{ plays: 2, last_watched_at: '2026-01-20T00:00:00Z', show: { title: 'Oshi no Ko', ids: { tmdb: 203737 } } }];
        },
      };
    }
    if (String(url).includes('/sync/history/episodes')) {
      return {
        ok: true,
        headers: { get: () => '1' },
        async json() {
          return [
            { watched_at: '2026-01-10T00:00:00Z', episode: { season: 1, number: 1 }, show: { title: 'Oshi no Ko', ids: { tmdb: 203737 } } },
            { watched_at: '2026-01-20T00:00:00Z', episode: { season: 1, number: 25 }, show: { title: 'Oshi no Ko', ids: { tmdb: 203737 } } },
          ];
        },
      };
    }
    return { ok: true, headers: { get: () => '1' }, async json() { return {}; } };
  };
  const fallbackTrakt = createTraktProvider({ fetchImpl: fallbackFetch });
  const fallbackEvents = await fallbackTrakt.pullWatchedHistory({
    accessToken: 'tok',
    clientId: 't_cid',
    aksClient: mockAksClient,
  });
  assert.equal(fallbackEvents.length, 3);
  assert.ok(fallbackEvents.some((e) => e.aksEpisodeId === 'ep_s1_1' && e.watched === true));
  assert.ok(fallbackEvents.some((e) => e.aksEpisodeId === 'ep_s3_1' && e.watched === true));
  assert.ok(fallbackEvents.some((e) => e.aksEpisodeId === 'ep_s3_2' && e.watched === false && e.progress === 52.4));
});
