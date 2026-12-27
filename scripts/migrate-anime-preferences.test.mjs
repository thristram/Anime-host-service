import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrateAnimePreferences } from './migrate-anime-preferences.js';

function makeMockDb(seed) {
  const data = structuredClone(seed);
  return {
    data,
    collection(name) {
      if (!data[name]) data[name] = [];
      const matchesFilter = (doc, filter = {}) =>
        Object.entries(filter).every(([k, v]) => doc[k] === v);
      return {
        find(filter = {}) {
          return {
            async toArray() {
              return structuredClone(data[name].filter((doc) => matchesFilter(doc, filter)));
            },
          };
        },
        async deleteMany(filter = {}) {
          const before = data[name].length;
          data[name] = data[name].filter((doc) => !matchesFilter(doc, filter));
          return { deletedCount: before - data[name].length };
        },
        async insertMany(docs) {
          data[name].push(...structuredClone(docs));
          return { insertedCount: docs.length };
        },
        async createIndex() {
          return 'aksSubjectId_1';
        },
      };
    },
  };
}

test('migrateAnimePreferences merges anime_info and statusType=66 subtitles cleanly', async () => {
  const db = makeMockDb({
    anime_info: [
      {
        aksSubjectId: 'aks_subj_1',
        preferredFileName: 'Frieren',
        preferredFolderPath: '/anime/frieren',
        nsfwFolder: false,
      },
      {
        aksSubjectId: 'aks_subj_2',
        preferredFileName: '',
        preferredFolderPath: '/anime/nsfw',
        nsfwFolder: true,
      },
    ],
    anime_collection_status: [
      { contentType: 2, contentId: 'aks_subj_1', refId: 'aks_subj_1', customerId: 60000215, statusType: 65, status: 1, context: '' },
      { contentType: 2, contentId: 'aks_subj_1', refId: 'aks_subj_1', customerId: 60000215, statusType: 66, status: 1, context: 'OldSub', date: new Date('2025-01-01') },
      { contentType: 2, contentId: 'aks_subj_1', refId: 'aks_subj_1', customerId: 60000215, statusType: 66, status: 1, context: 'LoliHouse', date: new Date('2026-01-01') },
      { contentType: 2, contentId: 'aks_subj_3', refId: 'aks_subj_3', customerId: 60000215, statusType: 66, status: 1, context: 'Sakurato', date: new Date('2026-02-01') },
      { contentType: 2, contentId: 'aks_subj_2', refId: 'aks_subj_2', customerId: 60000215, statusType: 50, status: 2, context: '' },
    ],
  });

  // Dry run must NOT modify DB
  const dry = await migrateAnimePreferences(db, { apply: false });
  assert.equal(dry.report.mode, 'DRY-RUN');
  assert.equal(dry.report.animeInfoDocs, 2);
  assert.equal(dry.report.subtitleRows, 3);
  assert.equal(dry.report.subtitleOnlyIds, 1);
  assert.equal(dry.report.mergedPreferences, 3);
  assert.equal(dry.report.withCustomFileOrFolder, 2);
  assert.equal(dry.report.withSubtitle, 2);
  assert.equal(db.data.anime_preferences.length, 0);
  assert.equal(db.data.anime_collection_status.length, 5);

  // Apply creates merged docs and deletes only statusType=66 rows
  const applied = await migrateAnimePreferences(db, { apply: true });
  assert.equal(applied.report.mode, 'APPLY');
  assert.equal(applied.report.deletedSubtitleRows, 3);
  assert.equal(db.data.anime_collection_status.length, 2);
  assert.equal(db.data.anime_preferences.length, 3);

  const byId = new Map(db.data.anime_preferences.map((d) => [d.aksSubjectId, d]));
  assert.equal(byId.get('aks_subj_1').preferredFileName, 'Frieren');
  assert.equal(byId.get('aks_subj_1').preferredSubtitle, 'LoliHouse');
  assert.equal(byId.get('aks_subj_2').nsfwFolder, true);
  assert.equal(byId.get('aks_subj_2').preferredSubtitle, '');
  assert.equal(byId.get('aks_subj_3').preferredSubtitle, 'Sakurato');
  // Legacy anime_info stays untouched unless dropLegacy is requested
  assert.equal(db.data.anime_info.length, 2);
});
