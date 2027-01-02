import assert from 'node:assert/strict';
import { test } from 'node:test';
import vercelHandler from '../api/index.js';
import { createApp } from '../app.js';
import TorrentManager from '../lib/data_manager/TorrentManager.js';
import CustomerCollectionManager from '../lib/data_manager/CustomerCollectionManager.js';

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('Vercel api/index.js exports Express request handler function', () => {
  assert.equal(typeof vercelHandler, 'function');
});

test('createApp serves /health, /, /api/me, and 404 without exiting', async () => {
  const mockDb = {
    async connect() { return true; },
    isConnected() { return true; },
  };
  const mockAuth = (req, _res, next) => {
    req.customerId = '60000215';
    req.auth = { mode: 'oidc', customerId: '60000215', subject: 'sub-1' };
    next();
  };

  const { server, baseUrl } = await startTestServer(createApp({ db: mockDb, authMiddleware: mockAuth }));
  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.database, 'connected');

    const root = await fetch(`${baseUrl}/`);
    assert.equal(root.status, 200);
    const rootJson = await root.json();
    assert.equal(rootJson.endpoints.me, '/api/me');

    const me = await fetch(`${baseUrl}/api/me`);
    assert.equal(me.status, 200);
    const meJson = await me.json();
    assert.equal(meJson.data.customerId, '60000215');

    const missing = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('createApp returns 503 DB_UNAVAILABLE when database connection fails', async () => {
  const failingDb = {
    async connect() { throw new Error('Atlas unreachable'); },
    isConnected() { return false; },
  };
  const { server, baseUrl } = await startTestServer(createApp({ db: failingDb }));
  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.database, 'disconnected');

    const api = await fetch(`${baseUrl}/api/me`);
    assert.equal(api.status, 503);
    const apiJson = await api.json();
    assert.equal(apiJson.code, 'DB_UNAVAILABLE');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('TorrentManager parses Mikanani RSS, matches longest keyword, and enriches preferences with zero AKS calls', async () => {
  const sampleXml = `<?xml version="1.0" encoding="utf-8"?>
  <rss version="2.0" xmlns:torrent="https://mikanani.me/0.1/">
    <channel>
      <title>Mikan Project</title>
      <item>
        <guid>g1</guid>
        <title>[LoliHouse] Frieren S2 - 05 [WebRip 1080p].mkv</title>
        <link>https://mikanani.me/Home/Episode/abcd1234</link>
        <torrent:contentLength>1048576</torrent:contentLength>
        <torrent:pubDate>2026-07-01T12:00:00Z</torrent:pubDate>
        <enclosure url="https://mikanani.me/Download/20260701/0123456789abcdef0123456789abcdef01234567.torrent" length="1048576" type="application/x-bittorrent" />
      </item>
      <item>
        <guid>g2</guid>
        <title>[Other] Unmatched Show - 01.mkv</title>
        <link>https://mikanani.me/Home/Episode/efgh5678</link>
      </item>
    </channel>
  </rss>`;

  const mockRssClient = {
    async getRSS() {
      return { success: true, data: sampleXml, message: 200 };
    },
  };
  const mockKeywordModel = {
    find() {
      return {
        select() {
          return {
            async lean() {
              return [
                { keyword: 'Frieren', animeId: 'aks_subj_s1', offset: 0, isPreferred: false },
                { keyword: 'Frieren S2', animeId: 'aks_subj_s2', offset: 28, isPreferred: true },
              ];
            },
          };
        },
      };
    },
  };
  const mockPreferenceModel = {
    find() {
      return {
        select() {
          return {
            async lean() {
              return [
                { aksSubjectId: 'aks_subj_s2', preferredFileName: 'Frieren S02E', preferredFolderPath: '/Frieren/S2' },
              ];
            },
          };
        },
      };
    },
  };

  const tm = new TorrentManager('https://mikanani.me/RSS/MyBangumi');
  const files = await tm.getFileListFromMikananiRSS({
    rssClient: mockRssClient,
    keywordModel: mockKeywordModel,
    preferenceModel: mockPreferenceModel,
  });

  assert.equal(files.length, 1);
  assert.equal(files[0].animeId, 'aks_subj_s2');
  assert.equal(files[0].episodeNumber, 5);
  assert.equal(files[0].offset, 28);
  assert.equal(files[0].isPreferred, true);
  assert.equal(files[0].preferredFileName, 'Frieren S02E33.mkv');
  assert.equal(files[0].preferredFolderPath, '/Frieren/S2');
  assert.equal(files[0].episodeId, null);
  assert.ok(files[0].fullPath.startsWith('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567'));
  assert.equal(files[0].tasks.length, 1);
  assert.equal(files[0].tasks[0].type, 'torrent');
  assert.equal(files[0].tasks[0].initialized, true);
});

test('CustomerCollectionManager.exportCustomerCollection strictly filters collected === true by default', () => {
  const mgr = new CustomerCollectionManager();
  // Active collected anime
  mgr.addCollectionItem({ contentType: 2, contentId: 'aks_active', refId: 'aks_active', customerId: 'usr_1', statusType: 65, status: 1 });
  mgr.addCollectionItem({ contentType: 2, contentId: 'aks_active', refId: 'aks_active', customerId: 'usr_1', statusType: 50, status: 2 });
  // Soft-uncollected anime (statusType=65, status=0) with historical watch progress
  mgr.addCollectionItem({ contentType: 2, contentId: 'aks_uncollected', refId: 'aks_uncollected', customerId: 'usr_1', statusType: 65, status: 0 });
  mgr.addCollectionItem({ contentType: 7, contentId: 'ep_1', refId: 'aks_uncollected', customerId: 'usr_1', statusType: 52, status: 1 });
  // Orphan non-65 row (no statusType=65 row at all)
  mgr.addCollectionItem({ contentType: 2, contentId: 'aks_orphan', refId: 'aks_orphan', customerId: 'usr_1', statusType: 50, status: 1 });

  const defaultExport = mgr.exportCustomerCollection();
  assert.deepEqual(defaultExport.map((item) => item.contentId), ['aks_active']);

  const allExport = mgr.exportCustomerCollection({ includeUncollected: true });
  assert.deepEqual(allExport.map((item) => item.contentId).sort(), ['aks_active', 'aks_orphan', 'aks_uncollected']);
});
