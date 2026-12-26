import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runMigration } from './migrate-to-aks.js';
import AnimeData from '../lib/data_models/AnimeData.js';
import AnimeEpisode from '../lib/data_models/AnimeEpisode.js';
import uniqueIdHelper from '../lib/helpers/uniqueIdHelper.js';

function makeMockDb(seed) {
  const data = structuredClone(seed);
  return {
    data,
    collection(name) {
      if (!data[name]) data[name] = [];
      return {
        find() {
          return {
            async toArray() {
              return structuredClone(data[name]);
            },
          };
        },
        async deleteMany() {
          data[name] = [];
          return { deletedCount: 0 };
        },
        async insertMany(docs) {
          data[name].push(...structuredClone(docs));
          return { insertedCount: docs.length };
        },
      };
    },
  };
}

test('migration script dry-run and apply rewrite subject/episode IDs and export MANUAL_PINNED', async () => {
  const rawBgmSubject = 369304;
  const legacyHostSubject = uniqueIdHelper.generateNumericIdBaseOnId(rawBgmSubject);
  const rawBgmEp = 1001;
  // Simulate Host AnimeEpisode.js bug: stored ID was reverseNumericId(rawBgmEp)
  const legacyBuggedHostEp = uniqueIdHelper.reverseNumericId(rawBgmEp);

  const aksSubjectId = 'aks_subj_aaaaaaaaaaaaaaaaaaaaaaaaaa';
  const aksEpisodeId = 'aks_ep_bbbbbbbbbbbbbbbbbbbbbbbbbb';

  const db = makeMockDb({
    anime_info: [
      {
        id: legacyHostSubject,
        bgmId: String(rawBgmSubject),
        name: '呪術廻戦 第2期',
        tmdbId: '95479',
        tmdbSeasonId: 2,
        tmdbEpisodeOffset: 24,
        preferredFileName: 'JJK',
        preferredFolderPath: '/anime/jjk/s2',
        nsfwFolder: false,
      },
    ],
    anime_collection_status: [
      { contentType: 2, contentId: legacyHostSubject, refId: legacyHostSubject, customerId: 60000215, statusType: 65, status: 1, context: '' },
      { contentType: 2, contentId: legacyHostSubject, refId: legacyHostSubject, customerId: 60000215, statusType: 67, status: 1, context: '2278' },
      { contentType: 7, contentId: legacyBuggedHostEp, refId: legacyHostSubject, customerId: 60000215, statusType: 51, status: 1, context: '' },
    ],
    anime_file_keywords: [
      { keyword: 'Jujutsu Kaisen S2', animeId: legacyHostSubject, offset: 0, isPreferred: true },
    ],
    anime_tasks: [
      { id: 't1', animeId: legacyHostSubject, episodeId: legacyBuggedHostEp, fileManagerType: 'newanime', taskType: 'storage', status: 0 },
    ],
  });

  const pinnedCalls = [];
  const mockAks = {
    async resolveExternal(refs) {
      return {
        data: {
          resolved: refs.map((input) => {
            if (input.provider === 'bangumi' && input.externalId === String(rawBgmSubject)) {
              return { input, aksId: aksSubjectId };
            }
            if (input.provider === 'legacy_host_subject' && input.externalId === String(legacyHostSubject)) {
              return { input, aksId: aksSubjectId };
            }
            if (input.provider === 'legacy_host_episode' && input.externalId === String(legacyBuggedHostEp)) {
              // Verify our inversion contract matches rawBgmEp
              assert.equal(uniqueIdHelper.generateNumericIdBaseOnId(Number(input.externalId)), rawBgmEp);
              return { input, aksId: aksEpisodeId };
            }
            return { input, aksId: null };
          }),
        },
      };
    },
    async upsertMapping(id, mapping) {
      pinnedCalls.push({ id, mapping });
      return { data: { subjectId: id, externalRefs: [] } };
    },
  };

  // Dry run must NOT mutate DB or push mappings
  const dry = await runMigration(db, mockAks, { apply: false });
  assert.equal(dry.animeInfo.matched, 1);
  assert.equal(dry.collection.rewritten, 2);
  assert.equal(dry.collection.migratedMikanani, 1);
  assert.equal(dry.keywords.rewritten, 1);
  assert.equal(dry.tasks.rewritten, 1);
  assert.equal(dry.pinnedMappings.length, 2);
  assert.equal(pinnedCalls.length, 0);
  assert.equal(db.data.anime_info[0].id, legacyHostSubject);

  // Apply rewrites DB strictly to AKS IDs and drops statusType=67
  const applied = await runMigration(db, mockAks, { apply: true });
  assert.equal(applied.mode, 'APPLY');
  assert.equal(pinnedCalls.length, 2);
  assert.equal(db.data.anime_info[0].aksSubjectId, aksSubjectId);
  assert.equal(db.data.anime_info[0].preferredFileName, 'JJK');
  assert.equal(db.data.anime_collection_status.length, 2);
  assert.equal(db.data.anime_collection_status[1].contentId, aksEpisodeId);
  assert.equal(db.data.anime_collection_status[1].refId, aksSubjectId);
  assert.equal(db.data.anime_file_keywords[0].animeId, aksSubjectId);
  assert.equal(db.data.anime_tasks[0].animeId, aksSubjectId);
  assert.equal(db.data.anime_tasks[0].episodeId, aksEpisodeId);
});

test('AnimeData and AnimeEpisode map pure AKS DTOs cleanly', () => {
  const anime = new AnimeData();
  anime.initFromAKSSubject({
    id: 'aks_subj_cccccccccccccccccccccccccc',
    workId: 'aks_work_dddddddddddddddddddddddddd',
    mediaType: 'ANIME',
    format: 'TV',
    names: { original: '呪術廻戦 第2期', zh: '咒术回战 第二季', en: 'Jujutsu Kaisen Season 2', aliases: ['JJK S2'] },
    airDate: '2023-07-06',
    totalEpisodes: 23,
    score: 8.1,
    images: { large: 'https://img/jjk-s2.jpg' },
    externalRefs: [
      { provider: 'bangumi', entityType: 'subject', externalId: '369304', url: 'https://bgm.tv/subject/369304' },
      { provider: 'tmdb', entityType: 'tv', externalId: '95479', url: 'https://www.themoviedb.org/tv/95479', seasonNumber: 2, episodeOffset: 24, meta: { originalName: 'JUJUTSU KAISEN', startYear: 2020 } },
      { provider: 'mikanani', entityType: 'bangumi', externalId: '2278', url: 'https://mikanani.me/Home/Bangumi/2278' },
    ],
    episodes: [
      { id: 'aks_ep_eeeeeeeeeeeeeeeeeeeeeeeeee', episodeType: 'MAIN', sort: 25, epNumber: 1, names: { original: '懐玉', zh: '怀玉' }, airDate: '2023-07-06', durationSec: 1440 },
    ],
  });
  anime.initFromHostPrefs({ preferredFileName: 'JJK', preferredFolderPath: '/anime/jjk/s2', nsfwFolder: false });

  const json = anime.toJSON();
  assert.equal(json.id, 'aks_subj_cccccccccccccccccccccccccc');
  assert.equal(json.tmdbId, '95479');
  assert.equal(json.tmdbSeasonId, 2);
  assert.equal(json.tmdbEpisodeOffset, 24);
  assert.equal(json.mikananiId, '2278');
  assert.equal(json.externalLinks.bangumi, 'https://bgm.tv/subject/369304');
  assert.equal(json.fullFileName, 'JJK (2020) S02E');
  assert.equal(json.episodes[0].id, 'aks_ep_eeeeeeeeeeeeeeeeeeeeeeeeee');
  assert.equal(json.episodes[0].type, 0);

  const ep = new AnimeEpisode({ id: 'aks_ep_1', episodeType: 'SP', sort: 1, names: { original: 'OVA' } });
  assert.equal(ep.type, 1);
  assert.equal(ep.id, 'aks_ep_1');
});
