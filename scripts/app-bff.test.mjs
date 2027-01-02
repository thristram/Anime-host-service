import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { createApp } from '../app.js';
import CustomerCollectionManager from '../lib/data_manager/CustomerCollectionManager.js';
import { createAppRouter, deriveUnifiedWatchStatus, resolveDefaultSeason } from '../routes/app.js';

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('CustomerCollectionManager isolates statusType=52 watch progress from statusType=51 ADH downloads and preserves max lastUpdate', () => {
  const manager = new CustomerCollectionManager();

  // Out-of-order rows: newer watch date first, older collect date second
  manager.addCollectionItem({
    contentType: 7,
    contentId: 'ep_1',
    refId: 'aks_subj_1',
    customerId: 60000215,
    statusType: 52,
    status: 1,
    date: '2026-02-10T12:00:00.000Z',
  });
  manager.addCollectionItem({
    contentType: 7,
    contentId: 'ep_1',
    refId: 'aks_subj_1',
    customerId: 60000215,
    statusType: 51,
    status: 4, // ADH non-preferred download
    date: '2026-02-01T12:00:00.000Z',
  });
  manager.addCollectionItem({
    contentType: 2,
    contentId: 'aks_subj_1',
    refId: 'aks_subj_1',
    customerId: 60000215,
    statusType: 65,
    status: 1,
    date: '2026-01-15T00:00:00.000Z',
  });
  manager.addCollectionItem({
    contentType: 2,
    contentId: 'aks_subj_1',
    refId: 'aks_subj_1',
    customerId: 60000215,
    statusType: 50,
    status: 2,
    date: '2026-02-05T00:00:00.000Z',
  });

  const item = manager.getCollectionItemByContentId('aks_subj_1');
  assert.equal(item.collected, true);
  assert.equal(item.watchStatus, 2);
  // ADH download status untouched
  assert.equal(item.ep.ep_1.status, 4);
  // Cour watched status stored separately
  assert.equal(item.ep.ep_1.watched, true);
  assert.equal(item.ep.ep_1.watchedAt, '2026-02-10T12:00:00.000Z');
  // lastUpdate must be the max timestamp across all rows
  assert.equal(item.lastUpdate, '2026-02-10T12:00:00.000Z');
  assert.equal(item.lastWatchedAt, '2026-02-10T12:00:00.000Z');

  // Soft-uncollect (statusType=65, status=0) must preserve watch history
  manager.addCollectionItem({
    contentType: 2,
    contentId: 'aks_subj_1',
    refId: 'aks_subj_1',
    customerId: 60000215,
    statusType: 65,
    status: 0,
    date: '2026-02-12T00:00:00.000Z',
  });
  assert.equal(item.collected, false);
  assert.equal(item.ep.ep_1.watched, true);
  assert.equal(item.ep.ep_1.progress, 100);
  assert.equal(item.watchStatus, 2);

  // Half-watched episode (statusType=52, status=2, context JSON progress)
  manager.addCollectionItem({
    contentType: 7,
    contentId: 'ep_2',
    refId: 'aks_subj_1',
    customerId: 60000215,
    statusType: 52,
    status: 2,
    context: JSON.stringify({ progress: 48.5 }),
    date: '2026-02-13T00:00:00.000Z',
  });
  assert.equal(item.ep.ep_2.watched, false);
  assert.equal(item.ep.ep_2.progress, 48.5);
});

test('deriveUnifiedWatchStatus unifies Trakt/episode progress with explicit watchStatus while respecting Dropped (-1)', () => {
  // All episodes watched -> Watched (1), even if DB watchStatus was 0 or 2
  assert.equal(deriveUnifiedWatchStatus({ explicitStatus: 0, watchedCount: 12, totalEpisodes: 12, airStatus: 'finished' }), 1);
  assert.equal(deriveUnifiedWatchStatus({ explicitStatus: 2, watchedCount: 12, totalEpisodes: 12, airStatus: 'finished' }), 1);
  // Partial watched on finished anime with status 0 -> Catch-up (3)
  assert.equal(deriveUnifiedWatchStatus({ explicitStatus: 0, watchedCount: 4, totalEpisodes: 12, airStatus: 'finished' }), 3);
  // Partial or half-watched on airing anime with status 0 -> Following (2)
  assert.equal(deriveUnifiedWatchStatus({ explicitStatus: 0, watchedCount: 0, inProgressCount: 1, totalEpisodes: 12, airStatus: 'airing' }), 2);
  // Explicit Dropped (-1) is NEVER overridden
  assert.equal(deriveUnifiedWatchStatus({ explicitStatus: -1, watchedCount: 12, totalEpisodes: 12, airStatus: 'finished' }), -1);
});

test('resolveDefaultSeason applies 30-day lookahead boundary rules accurately', () => {
  // Mid-Fall (> 30 days before Dec 31) -> stays Fall
  assert.deepEqual(resolveDefaultSeason(new Date('2026-11-15T00:00:00Z')), {
    year: 2026,
    season: 'fall',
    id: '2026-fall',
  });
  // Dec 5 (<= 30 days before Dec 31) -> switches to next year's Winter
  assert.deepEqual(resolveDefaultSeason(new Date('2026-12-05T00:00:00Z')), {
    year: 2027,
    season: 'winter',
    id: '2027-winter',
  });
  // Mar 10 (<= 30 days before Mar 31) -> switches to Spring
  assert.deepEqual(resolveDefaultSeason(new Date('2026-03-10T00:00:00Z')), {
    year: 2026,
    season: 'spring',
    id: '2026-spring',
  });
  // Aug 15 (> 30 days before Sep 30) -> stays Summer
  assert.deepEqual(resolveDefaultSeason(new Date('2026-08-15T00:00:00Z')), {
    year: 2026,
    season: 'summer',
    id: '2026-summer',
  });
});

test('/api/app/* BFF serves schedule, library, search, progress, and gates downloadStatus to admins only', async () => {
  const fixedNow = new Date('2026-12-05T12:00:00Z'); // Defaults to 2027-winter
  const recordedUpdates = [];
  const recordedSyncs = [];
  let currentIsAdmin = false;

  const mockSubject = {
    id: 'aks_subj_frieren_s2',
    workId: 'aks_work_frieren',
    names: { zh: '葬送的芙莉莲 第二季', en: 'Frieren S2', original: '葬送のフリーレン 第2期' },
    format: 'TV',
    airDate: '2026-01-16',
    broadcast: { broadcastWeekday: 5, isOngoing: true },
    images: { large: 'https://img.example/frieren.jpg' },
    score: 8.9,
    rank: 12,
    totalEpisodes: 12,
    summary: 'Frieren continues north.',
    officialWebsite: 'https://frieren-anime.jp/',
    externalRefs: [
      { provider: 'bangumi', entityType: 'subject', externalId: '400602', url: 'https://bgm.tv/subject/400602', mappingStatus: 'AUTO_VERIFIED' },
      { provider: 'tmdb', entityType: 'tv', externalId: '209867', url: 'https://www.themoviedb.org/tv/209867', mappingStatus: 'MANUAL_PINNED' },
      { provider: 'anilist', entityType: 'subject', externalId: '154587', mappingStatus: 'REJECTED' },
      { provider: 'mikanani', entityType: 'subject', externalId: '3141', url: 'https://mikanani.me/Home/Bangumi/3141', mappingStatus: 'MANUAL_PINNED' },
    ],
    tags: [{ name: '奇幻' }, { name: '治愈' }],
    staff: [{ roleCode: 'ANIME_PRODUCTION', roleLabel: '动画制作', person: { names: { zh: 'MADHOUSE' } } }],
    characters: [{ character: { id: 'c1', names: { zh: '芙莉莲' } }, roleType: '主角', voiceActors: [{ names: { zh: '种崎敦美' } }] }],
    episodes: [
      { id: 'ep_1', epNumber: 1, episodeType: 'MAIN', airDate: '2026-01-16', names: { zh: '第一话' } },
      { id: 'ep_2', epNumber: 2, episodeType: 'MAIN', airDate: '2026-01-23', names: { zh: '第二话' } },
    ],
  };

  const tbaPlaceholderSubject = {
    id: 'aks_subj_konosuba_s4',
    names: { zh: '为美好的世界献上祝福！第四季', original: 'この素晴らしい世界に祝福を！4' },
    format: 'TV',
    airDate: '2027-01-01',
    broadcast: { broadcastWeekday: 5, broadcastTime: null, isOngoing: false },
    totalEpisodes: 0,
    externalRefs: [{ provider: 'BANGUMI', entityType: 'SUBJECT', externalId: '999999' }],
    staff: [{ roleLabel: 'Animation Work', person: { names: { zh: 'ENGI' } } }],
  };

  const archiveSnapshotSubject = {
    id: 'aks_subj_archive_2025',
    names: { zh: '旧季归档动画', original: 'Archive Anime' },
    format: 'TV',
    airDate: '2025-10-04',
    broadcast: { broadcastWeekday: 6, isOngoing: false },
    images: null,
    externalRefs: [{ provider: 'BANGUMI', entityType: 'SUBJECT', externalId: '543210' }],
    totalEpisodes: 12,
  };

  const capturedSchedulePayloads = [];
  let workFetchCount = 0;
  let getPersonCalls = 0;
  const capturedSearchPayloads = [];
  let fullCollectionFetchCount = 0;
  let singleSubjectCollectionFetchCount = 0;
  const mockAksClient = {
    async getSchedule(params) {
      capturedSchedulePayloads.push(params);
      return {
        data: {
          items: [
            { subject: mockSubject },
            { subject: tbaPlaceholderSubject },
            { subject: archiveSnapshotSubject },
          ],
        },
      };
    },
    async batchSubjects(ids) {
      const items = {};
      if (ids.includes(mockSubject.id)) items[mockSubject.id] = mockSubject;
      if (ids.includes(tbaPlaceholderSubject.id)) items[tbaPlaceholderSubject.id] = tbaPlaceholderSubject;
      if (ids.includes(archiveSnapshotSubject.id)) items[archiveSnapshotSubject.id] = archiveSnapshotSubject;
      return { data: { items } };
    },
    async getSubject(id) {
      if (id === tbaPlaceholderSubject.id) return { data: tbaPlaceholderSubject };
      if (id === archiveSnapshotSubject.id) return { data: archiveSnapshotSubject };
      return {
        data: {
          ...mockSubject,
          workMembers: [
            {
              subjectId: mockSubject.id,
              mediaType: 'ANIME',
              names: mockSubject.names,
              format: 'TV',
              airDate: '2026-01-16',
              externalRefs: [{ provider: 'bangumi', entityType: 'subject', externalId: '400602' }],
            },
          ],
        },
      };
    },
    async getWork() {
      workFetchCount += 1;
      return {
        data: {
          members: [
            { subjectId: mockSubject.id, mediaType: 'ANIME', names: mockSubject.names, format: 'TV', airDate: '2026-01-16' },
          ],
        },
      };
    },
    async search(payload) {
      capturedSearchPayloads.push(payload);
      const { entityTypes } = payload;
      if (entityTypes?.includes('PERSON') && !entityTypes.includes('SUBJECT')) {
        // Simulate upgraded AKS returning single-hop inline expanded anime hits (no extra getPerson call)
        return {
          data: {
            results: [
              { entityType: 'PERSON', id: 'aks_person_mappa', source: 'tantivy', person: { id: 'aks_person_mappa', names: { original: 'MAPPA' } } },
              { entityType: 'SUBJECT', id: mockSubject.id, source: 'tantivy_expanded', matchReason: '动画制作 · MAPPA', subject: mockSubject },
            ],
          },
        };
      }
      if (entityTypes?.includes('CHARACTER') && !entityTypes.includes('SUBJECT')) {
        return {
          data: {
            results: [{ entityType: 'CHARACTER', id: 'aks_char_frieren', character: { id: 'aks_char_frieren', names: { zh: '芙莉莲' } } }],
          },
        };
      }
      return {
        data: {
          results: [{ entityType: 'SUBJECT', id: mockSubject.id, subject: mockSubject }],
        },
      };
    },
    async getPerson() {
      getPersonCalls += 1;
      return {
        data: {
          id: 'aks_person_mappa',
          names: { original: 'MAPPA' },
          credits: { items: [{ roleLabel: '动画制作', subject: mockSubject }] },
          voicedCharacters: { items: [] },
        },
      };
    },
    async getCharacter() {
      return {
        data: {
          id: 'aks_char_frieren',
          names: { zh: '芙莉莲' },
          appearances: { items: [{ roleType: 'MAIN', subject: mockSubject, voiceActors: [{ names: { zh: '种崎敦美' } }] }] },
        },
      };
    },
  };

  const mockColEntry = {
    contentId: mockSubject.id,
    collected: true,
    interested: true,
    watchStatus: 2,
    ep: { ep_1: { watched: true, watchedAt: '2026-01-17T00:00:00Z', status: 1 } },
    lastUpdate: '2026-01-17T00:00:00Z',
    lastWatchedAt: '2026-01-17T00:00:00Z',
  };

  const mockCollectionManager = {
    async getCustomerAnimeCollection() {
      fullCollectionFetchCount += 1;
      return { [mockSubject.id]: mockColEntry };
    },
    async getCustomerSubjectCollection(_cid, sid) {
      singleSubjectCollectionFetchCount += 1;
      return sid === mockSubject.id ? mockColEntry : null;
    },
    async updateCustomerCollection(ops) {
      recordedUpdates.push(...ops);
      return { matched: ops.length, modified: ops.length, upserted: 0 };
    },
  };

  const mockPrefManager = {
    async ensurePreferenceRecord() { return { aksSubjectId: mockSubject.id }; },
  };

  const mockSyncDispatcher = {
    async enqueueEpisodeWatch(cid, payload) {
      recordedSyncs.push({ type: 'ep', cid, payload });
      return 1;
    },
    async enqueueSeasonStatus(cid, payload) {
      recordedSyncs.push({ type: 'season', cid, payload });
      return 1;
    },
  };

  const appRouter = createAppRouter({
    aksClient: mockAksClient,
    collectionManagerFactory: () => mockCollectionManager,
    preferenceManagerFactory: () => mockPrefManager,
    syncDispatcher: mockSyncDispatcher,
    nowProvider: () => fixedNow,
  });

  const mockDb = { async connect() { return true; }, isConnected() { return true; } };
  const mockAuth = (req, _res, next) => {
    req.customerId = '60000215';
    req.auth = { mode: 'oidc', customerId: '60000215', isAdmin: currentIsAdmin };
    next();
  };

  const { server, baseUrl } = await startTestServer(createApp({ db: mockDb, authMiddleware: mockAuth, appRouter }));
  try {
    // 1. Default schedule should resolve to 2027-winter -> AKS "2027-01" (30-day lookahead from Dec 5, 2026)
    const schedRes = await fetch(`${baseUrl}/api/app/schedule?sortBy=score`);
    assert.equal(schedRes.status, 200);
    const schedJson = await schedRes.json();
    assert.equal(schedJson.data.season.id, '2027-winter');
    assert.deepEqual(capturedSchedulePayloads[0].seasons, ['2027-01']);
    assert.equal(capturedSchedulePayloads[0].sortBy, 'SCORE_DESC');
    assert.equal(schedJson.data.yearRange.min, 2010);
    assert.equal(schedJson.data.yearRange.max, 2027);
    assert.equal(schedJson.data.byWeekday['5'].length, 1);
    assert.equal(schedJson.data.byWeekday['5'][0].watchedCount, 1);
    assert.equal(schedJson.data.byWeekday['5'][0].studio, 'MADHOUSE');
    // Year-only TBA placeholder (2027-01-01, 0 eps, no broadcastTime) must be filtered out of Winter schedule
    assert.equal(schedJson.data.items.some((i) => i.id === tbaPlaceholderSubject.id), false);
    // Schedule uses 800px `medium` tier (one step below original `large`) so hero & bento cards stay sharp
    const archiveCard = schedJson.data.items.find((i) => i.id === archiveSnapshotSubject.id);
    assert.equal(archiveCard?.coverUrl, 'https://api.bgm.tv/v0/subjects/543210/image?type=medium');

    // Detail for future TBA anime must show airStatus='upcoming' (NOT finishedAir=true), match 'Animation Work' studio,
    // and use fast Bangumi medium (800px) cover URL
    const tbaDetail = await (await fetch(`${baseUrl}/api/app/anime/${tbaPlaceholderSubject.id}`)).json();
    assert.equal(tbaDetail.data.airStatus, 'upcoming');
    assert.equal(tbaDetail.data.finishedAir, false);
    assert.equal(tbaDetail.data.studio, 'ENGI');
    assert.equal(tbaDetail.data.coverUrl, 'https://api.bgm.tv/v0/subjects/999999/image?type=medium');

    // 2. Year validation
    const badYear = await fetch(`${baseUrl}/api/app/schedule?year=2009&season=winter`);
    assert.equal(badYear.status, 400);
    const tooFuture = await fetch(`${baseUrl}/api/app/schedule?year=2028&season=winter`);
    assert.equal(tooFuture.status, 400);

    // 3. Library (strictly requires statusType=65 collected=true)
    const libRes = await fetch(`${baseUrl}/api/app/library`);
    assert.equal(libRes.status, 200);
    const libJson = await libRes.json();
    assert.equal(libJson.data.summary.total, 1);
    assert.equal(libJson.data.summary.following, 1);

    // 4. Detail for NON-ADMIN must NOT leak downloadStatus, uses single-subject DB query + single-hop inline workMembers (0 getWork calls!)
    currentIsAdmin = false;
    const fullBeforeDetail = fullCollectionFetchCount;
    const singleBeforeDetail = singleSubjectCollectionFetchCount;
    const workBeforeDetail = workFetchCount;
    const nonAdminDetail = await (
      await fetch(`${baseUrl}/api/app/anime/${mockSubject.id}`)
    ).json();
    assert.equal(fullCollectionFetchCount, fullBeforeDetail);
    assert.equal(singleSubjectCollectionFetchCount, singleBeforeDetail + 1);
    assert.equal(workFetchCount, workBeforeDetail);
    assert.equal(nonAdminDetail.data.series[0].coverUrl, 'https://api.bgm.tv/v0/subjects/400602/image?type=common');
    assert.equal(nonAdminDetail.data.canViewDownloadProgress, false);
    assert.equal('downloadStatus' in nonAdminDetail.data.episodes[0], false);
    assert.equal(nonAdminDetail.data.characters[0].cv, '种崎敦美');
    assert.equal(nonAdminDetail.data.characters[0].role, '主角');
    assert.equal(nonAdminDetail.data.staff[0].role, '动画制作');
    assert.deepEqual(
      nonAdminDetail.data.externalLinks.map((l) => l.site),
      ['bangumi', 'tmdb', 'official']
    );
    assert.equal(nonAdminDetail.data.externalLinks[0].url, 'https://bgm.tv/subject/400602');
    assert.equal(nonAdminDetail.data.externalLinks[1].url, 'https://www.themoviedb.org/tv/209867');
    assert.equal(nonAdminDetail.data.externalLinks[2].url, 'https://frieren-anime.jp/');

    // Non-admin download mutation must return 403 ADMIN_REQUIRED
    const forbiddenDl = await fetch(`${baseUrl}/api/app/progress/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aksSubjectId: mockSubject.id, aksEpisodeId: 'ep_1', status: 1 }),
    });
    assert.equal(forbiddenDl.status, 403);
    assert.equal((await forbiddenDl.json()).code, 'ADMIN_REQUIRED');

    // 5. Detail & download mutation for ADMIN
    currentIsAdmin = true;
    const adminDetail = await (await fetch(`${baseUrl}/api/app/anime/${mockSubject.id}`)).json();
    assert.equal(adminDetail.data.canViewDownloadProgress, true);
    assert.equal(adminDetail.data.episodes[0].downloadStatus, 1);

    const allowedDl = await fetch(`${baseUrl}/api/app/progress/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aksSubjectId: mockSubject.id, aksEpisodeId: 'ep_2', status: 4 }),
    });
    assert.equal(allowedDl.status, 200);
    assert.equal(recordedUpdates.at(-1).statusType, 51);
    assert.equal(recordedUpdates.at(-1).status, 4);

    // 6. Search (character + person studio/CV expansion + year/season browse)
    const searchRes = await (await fetch(`${baseUrl}/api/app/search?q=芙莉莲&scope=character`)).json();
    assert.equal(searchRes.count, 1);
    assert.equal(searchRes.data[0].matchType, 'CHARACTER');
    assert.ok(searchRes.data[0].matchLabel.includes('芙莉莲'));

    const personSearchRes = await (await fetch(`${baseUrl}/api/app/search?q=MAPPA&scope=person`)).json();
    assert.equal(personSearchRes.count, 1);
    assert.equal(personSearchRes.data[0].matchType, 'PERSON');
    assert.ok(personSearchRes.data[0].matchLabel.includes('MAPPA'));
    assert.equal(getPersonCalls, 0);
    assert.equal(capturedSearchPayloads.at(-1).fallback, 'local');
    assert.equal(capturedSearchPayloads.at(-1).fast, true);
    assert.equal(capturedSearchPayloads.at(-1).expandRelatedAnime, true);

    const browseRes = await (await fetch(`${baseUrl}/api/app/search?year=2026&season=winter`)).json();
    assert.equal(browseRes.count, 2);

    // 7. Episode watch progress writes statusType=52 + collects (statusType=65) + triggers syncDispatcher
    const epRes = await fetch(`${baseUrl}/api/app/progress/episode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aksSubjectId: mockSubject.id, aksEpisodeId: 'ep_2', episodeNumber: 2, watched: true }),
    });
    assert.equal(epRes.status, 200);
    const epJson = await epRes.json();
    assert.equal(epJson.data.syncDispatched, 1);
    assert.ok(recordedUpdates.some((u) => u.statusType === 52 && u.contentId === 'ep_2' && u.status === 1));
    assert.equal(recordedSyncs.length, 1);

    // 7b. Episode watch progress with only episodeNumber (no aksEpisodeId) must resolve real AKS ep ID ('ep_2')
    const epByNumRes = await fetch(`${baseUrl}/api/app/progress/episode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aksSubjectId: mockSubject.id, episodeNumber: 2, watched: true }),
    });
    assert.equal(epByNumRes.status, 200);
    const epByNumJson = await epByNumRes.json();
    assert.equal(epByNumJson.data.aksEpisodeId, 'ep_2');

    // 8. Season status writes statusType=50 + triggers syncDispatcher (and backfills aired episodes when episodeIds is empty)
    const beforeBackfillLen = recordedUpdates.length;
    const seasonRes = await fetch(`${baseUrl}/api/app/progress/season`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aksSubjectId: mockSubject.id, watchStatus: 1, markAllAiredWatched: true, episodeIds: [] }),
    });
    assert.equal(seasonRes.status, 200);
    assert.equal(recordedSyncs.length, 3);
    const backfillUpdates = recordedUpdates.slice(beforeBackfillLen).filter((u) => u.statusType === 52 && u.status === 1);
    assert.deepEqual(backfillUpdates.map((u) => u.contentId).sort(), ['ep_1', 'ep_2']);
    assert.equal(nonAdminDetail.data.episodes[0].aired, true);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('/api/app/library & /api/app/anime honor AKS airStatus=FINISHED and mainEpisodeCount over SP-inflated totalEpisodes', async () => {
  const miniDragonEpisodes = [
    ...Array.from({ length: 13 }, (_, idx) => ({
      id: `ep_main_${idx + 1}`,
      epNumber: idx + 1,
      episodeType: 'MAIN',
      airDate: '2021-06-30',
      names: { original: `EP ${idx + 1}` },
    })),
    ...Array.from({ length: 8 }, (_, idx) => ({
      id: `ep_sp_${idx + 1}`,
      epNumber: idx + 1,
      episodeType: 'SP',
      airDate: '2022-01-19',
      names: { original: `SP ${idx + 1}` },
    })),
  ];

  const miniDragonSubject = {
    id: 'aks_subj_minidora',
    workId: 'aks_work_dragonmaid',
    mediaType: 'ANIME',
    format: 'WEB',
    names: { zh: '迷你龙小剧场', original: 'ミニドラ' },
    airDate: '2021-04-07',
    totalEpisodes: 21, // Bangumi wiki eps = 13 MAIN + 8 SP
    mainEpisodeCount: 13,
    airedEpisodeCount: 13,
    score: 7.0,
    rank: 2619,
    broadcast: {
      originCountry: 'JP',
      broadcastWeekday: 3,
      endDate: '2021-08-25',
      isOngoing: false,
      airStatus: 'FINISHED',
    },
    externalRefs: [{ provider: 'bangumi', entityType: 'subject', externalId: '332570' }],
    episodes: miniDragonEpisodes,
    characters: [],
    staff: [],
    workMembers: [],
  };

  const epProgress = {};
  for (let i = 1; i <= 13; i += 1) {
    epProgress[`ep_main_${i}`] = { watched: true, progress: 100 };
  }

  const mockAks = {
    async batchSubjects() {
      return { data: { items: { [miniDragonSubject.id]: miniDragonSubject } } };
    },
    async getSubject() {
      return { data: miniDragonSubject };
    },
  };

  const mockColManager = {
    async getCustomerWatchCollection() {
      return {
        [miniDragonSubject.id]: {
          contentId: miniDragonSubject.id,
          collected: true,
          interested: false,
          watchStatus: 1,
          ep: epProgress,
        },
      };
    },
    async getCustomerSubjectCollection() {
      return {
        contentId: miniDragonSubject.id,
        collected: true,
        interested: false,
        watchStatus: 1,
        ep: epProgress,
      };
    },
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.customerId = 'usr_test_finished';
    req.auth = { isAdmin: false };
    next();
  });
  app.use(
    '/api/app',
    createAppRouter({
      aksClient: mockAks,
      collectionManagerFactory: () => mockColManager,
      nowProvider: () => new Date('2027-01-01T00:00:00Z'),
    })
  );

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const lib = await (await fetch(`${baseUrl}/api/app/library`)).json();
    const card = lib.data.items[0];
    assert.equal(card.airStatus, 'finished');
    assert.equal(card.finishedAir, true);
    assert.equal(card.totalEpisodes, 13);
    assert.equal(card.airedEpisodes, 13);
    assert.equal(card.watchedCount, 13);
    assert.equal(card.watchStatus, 1);
    assert.equal(card.airDate, '2021-04-07');

    const detail = await (await fetch(`${baseUrl}/api/app/anime/${miniDragonSubject.id}`)).json();
    assert.equal(detail.data.airStatus, 'finished');
    assert.equal(detail.data.finishedAir, true);
    assert.equal(detail.data.totalEpisodes, 13);
    assert.equal(detail.data.episodes.length, 13);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('createAksClient forwards caller bearerToken and caches OAuth2 client_credentials tokens', async () => {
  const { createAksClient } = await import('../lib/aks/aksClient.js');
  const seenAuthHeaders = [];
  let tokenFetches = 0;

  const mockHttp = {
    async post(_path, _body, cfg) {
      seenAuthHeaders.push(cfg?.headers?.Authorization || null);
      return { data: { data: { items: [] } } };
    },
  };
  const mockFetch = async () => {
    tokenFetches += 1;
    return { ok: true, async json() { return { access_token: 'm2m-token-1', expires_in: 3600 }; } };
  };

  const client = createAksClient({
    baseUrl: 'https://aks.thenoirclub.com',
    oauthTokenUrl: 'https://auth.thenoirclub.com/api/auth/oauth2/token',
    oauthClientId: 'ahs-m2m',
    oauthClientSecret: 'ahs-sec',
    http: mockHttp,
    fetchImpl: mockFetch,
    cacheTtlMs: 0,
  });

  // 1. Caller OIDC bearerToken takes priority (0 M2M token fetches)
  await client.getSchedule({ years: [2026] }, { bearerToken: 'user-oidc-jwt' });
  assert.equal(seenAuthHeaders[0], 'Bearer user-oidc-jwt');
  assert.equal(tokenFetches, 0);

  // 2. Background call without bearerToken falls back to cached OAuth2 client_credentials
  await client.getSchedule({ years: [2026] });
  await client.getSchedule({ years: [2027] });
  assert.equal(seenAuthHeaders[1], 'Bearer m2m-token-1');
  assert.equal(seenAuthHeaders[2], 'Bearer m2m-token-1');
  assert.equal(tokenFetches, 1);
});

test('buildExternalLinks hides mikanani from non-admins and honors mapping precedence for admins', async () => {
  const { buildExternalLinks } = await import('../routes/app.js');
  const subject = {
    officialWebsite: 'https://example.com/anime',
    externalRefs: [
      { provider: 'bangumi', entityType: 'subject', externalId: '400602', mappingStatus: 'AUTO_VERIFIED' },
      { provider: 'tmdb', entityType: 'tv', externalId: '209867', mappingStatus: 'AUTO_VERIFIED' },
      { provider: 'mikanani', entityType: 'subject', externalId: '3100', mappingStatus: 'AUTO_VERIFIED' },
      { provider: 'mikanani', entityType: 'bangumi', externalId: '3143', mappingStatus: 'MANUAL_PINNED' },
      { provider: 'mikanani', entityType: 'subject', externalId: '9999', mappingStatus: 'REJECTED' },
    ],
  };

  const publicLinks = buildExternalLinks(subject);
  assert.equal(publicLinks.some((l) => l.site === 'mikanani'), false);
  assert.deepEqual(
    publicLinks.map((l) => l.site),
    ['bangumi', 'tmdb', 'official']
  );

  const nonAdminLinks = buildExternalLinks(subject, { isAdmin: false });
  assert.equal(nonAdminLinks.some((l) => l.site === 'mikanani'), false);

  const adminLinks = buildExternalLinks(subject, { isAdmin: true });
  assert.deepEqual(
    adminLinks.map((l) => l.site),
    ['bangumi', 'tmdb', 'mikanani', 'official']
  );
  const mikan = adminLinks.find((l) => l.site === 'mikanani');
  assert.deepEqual(mikan, {
    site: 'mikanani',
    label: '蜜柑计划',
    url: 'https://mikanani.me/Home/Bangumi/3143',
  });

  // REJECTED-only mikanani is still hidden even for admins
  const rejectedOnly = buildExternalLinks({
    externalRefs: [
      { provider: 'mikanani', entityType: 'subject', externalId: '9999', mappingStatus: 'REJECTED' },
    ],
  }, { isAdmin: true });
  assert.deepEqual(rejectedOnly, []);
});
