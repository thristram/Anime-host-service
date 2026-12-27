#!/usr/bin/env node
/**
 * Safe backup + migration script: AnimeHostService legacy MongoDB -> pure AKS IDs.
 *
 * Defaults to --dry-run. Refuses to --apply unless --backup-dir backup succeeds first.
 * NEVER run --apply without reviewing the dry-run report.
 *
 * Usage:
 *   node scripts/migrate-to-aks.js --backup-dir ./backups --dry-run
 *   node scripts/migrate-to-aks.js --backup-dir ./backups --apply
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { AKSHttpClient } from '../http_callers/AKSHttpClient.js';

dotenv.config();

const COLLECTIONS = [
  'anime_info',
  'anime_collection_status',
  'anime_file_keywords',
  'anime_tasks',
];

function parseArgs(argv) {
  const args = {
    backupDir: '',
    aksUrl: process.env.AKS_BASE_URL || 'http://127.0.0.1:4320',
    aksToken: process.env.AKS_AUTH_TOKEN || '',
    mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/anime_data',
    apply: false,
    dryRun: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--backup-dir') args.backupDir = argv[++i] || '';
    else if (flag === '--aks-url') args.aksUrl = argv[++i] || args.aksUrl;
    else if (flag === '--aks-token') args.aksToken = argv[++i] || '';
    else if (flag === '--mongo-uri') args.mongoUri = argv[++i] || args.mongoUri;
    else if (flag === '--apply') {
      args.apply = true;
      args.dryRun = false;
    } else if (flag === '--dry-run') {
      args.dryRun = true;
      args.apply = false;
    }
  }
  return args;
}

export async function backupCollections(db, backupDir) {
  if (!backupDir) {
    throw new Error('--backup-dir is required');
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(backupDir, stamp);
  await fs.mkdir(outDir, { recursive: true });
  const counts = {};

  for (const name of COLLECTIONS) {
    const docs = await db.collection(name).find({}).toArray();
    await fs.writeFile(path.join(outDir, `${name}.json`), JSON.stringify(docs, null, 2));
    counts[name] = docs.length;
  }
  return { outDir, counts };
}

function isAksId(value) {
  return typeof value === 'string' && value.startsWith('aks_');
}

/**
 * Core migration logic decoupled from Mongoose so it can be unit-tested with mock collections.
 */
export async function runMigration(db, aksClient, { apply = false } = {}) {
  const report = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    animeInfo: { total: 0, matched: 0, skippedAlreadyAks: 0, unmatched: [] },
    collection: { total: 0, rewritten: 0, migratedMikanani: 0, unmatched: [] },
    keywords: { total: 0, rewritten: 0, unmatched: [] },
    tasks: { total: 0, rewritten: 0, unmatched: [] },
    pinnedMappings: [],
    mappingErrors: [],
  };

  const animeDocs = await db.collection('anime_info').find({}).toArray();
  const collectionDocs = await db.collection('anime_collection_status').find({}).toArray();
  const keywordDocs = await db.collection('anime_file_keywords').find({}).toArray();
  const taskDocs = await db.collection('anime_tasks').find({}).toArray();

  // 1. Collect all external refs to resolve in batches.
  const refsToResolve = [];
  const refKey = (provider, entityType, externalId) => `${provider}:${entityType || ''}:${String(externalId)}`;
  const queued = new Set();
  const enqueue = (provider, externalId, entityType) => {
    if (externalId === undefined || externalId === null || externalId === '' || isAksId(externalId)) return;
    const key = refKey(provider, entityType, externalId);
    if (queued.has(key)) return;
    queued.add(key);
    refsToResolve.push({ provider, externalId: String(externalId), ...(entityType ? { entityType } : {}) });
  };

  for (const doc of animeDocs) {
    if (doc.aksSubjectId && isAksId(doc.aksSubjectId)) continue;
    if (doc.bgmId) enqueue('bangumi', doc.bgmId, 'subject');
    if (doc.id !== undefined && doc.id !== null) enqueue('legacy_host_subject', doc.id);
  }
  for (const doc of collectionDocs) {
    if (Number(doc.contentType) === 2) {
      enqueue('legacy_host_subject', doc.contentId);
      enqueue('legacy_host_subject', doc.refId);
    } else if (Number(doc.contentType) === 7) {
      enqueue('legacy_host_subject', doc.refId);
      enqueue('legacy_host_episode', doc.contentId);
    }
  }
  for (const doc of keywordDocs) enqueue('legacy_host_subject', doc.animeId);
  for (const doc of taskDocs) {
    if (doc.animeId) enqueue('legacy_host_subject', doc.animeId);
    if (doc.episodeId) enqueue('legacy_host_episode', doc.episodeId);
  }

  const resolvedMap = new Map();
  for (let i = 0; i < refsToResolve.length; i += 200) {
    const chunk = refsToResolve.slice(i, i + 200);
    const resp = await aksClient.resolveExternal(chunk, { fallback: 'local', autoCreate: false });
    for (const item of resp?.data?.resolved || []) {
      if (item.aksId) {
        resolvedMap.set(
          refKey(item.input.provider, item.input.entityType, item.input.externalId),
          item.aksId
        );
      }
    }
  }

  const resolveSubject = (legacyId, bgmId) => {
    if (isAksId(legacyId)) return legacyId;
    if (bgmId && resolvedMap.has(refKey('bangumi', 'subject', bgmId))) {
      return resolvedMap.get(refKey('bangumi', 'subject', bgmId));
    }
    return resolvedMap.get(refKey('legacy_host_subject', '', legacyId)) || null;
  };
  const resolveEpisode = (legacyId) => {
    if (isAksId(legacyId)) return legacyId;
    return resolvedMap.get(refKey('legacy_host_episode', '', legacyId)) || null;
  };

  // 2. Plan anime_info rewrites + TMDB MANUAL_PINNED exports
  const newAnimeDocs = [];
  const legacyToAksSubject = new Map();
  for (const doc of animeDocs) {
    report.animeInfo.total += 1;
    if (doc.aksSubjectId && isAksId(doc.aksSubjectId)) {
      report.animeInfo.skippedAlreadyAks += 1;
      newAnimeDocs.push({
        aksSubjectId: doc.aksSubjectId,
        preferredFileName: doc.preferredFileName || '',
        preferredFolderPath: doc.preferredFolderPath || '',
        nsfwFolder: Boolean(doc.nsfwFolder),
      });
      continue;
    }
    const aksSubjectId = resolveSubject(doc.id, doc.bgmId);
    if (!aksSubjectId) {
      report.animeInfo.unmatched.push({ id: doc.id, bgmId: doc.bgmId, name: doc.name });
      continue;
    }
    report.animeInfo.matched += 1;
    legacyToAksSubject.set(String(doc.id), aksSubjectId);
    newAnimeDocs.push({
      aksSubjectId,
      preferredFileName: doc.preferredFileName || '',
      preferredFolderPath: doc.preferredFolderPath || '',
      nsfwFolder: Boolean(doc.nsfwFolder),
    });

    const tmdbNum = Number(doc.tmdbId);
    if (Number.isFinite(tmdbNum) && tmdbNum > 0) {
      report.pinnedMappings.push({
        aksSubjectId,
        mapping: {
          provider: 'tmdb',
          entityType: 'tv',
          externalId: String(tmdbNum),
          seasonNumber: doc.tmdbSeasonId !== undefined ? Number(doc.tmdbSeasonId) : 1,
          episodeOffset: doc.tmdbEpisodeOffset !== undefined ? Number(doc.tmdbEpisodeOffset) : 0,
          status: 'MANUAL_PINNED',
        },
      });
    }
  }

  // 3. Plan collection rewrites (dropping statusType=67 mikanani rows after exporting to AKS)
  const newCollectionDocs = [];
  for (const doc of collectionDocs) {
    report.collection.total += 1;
    const cType = Number(doc.contentType);
    const sType = Number(doc.statusType);

    const aksRefId = resolveSubject(doc.refId) || legacyToAksSubject.get(String(doc.refId)) || null;
    if (cType === 2 && sType === 67) {
      if (aksRefId && doc.context && String(doc.context).trim()) {
        report.collection.migratedMikanani += 1;
        report.pinnedMappings.push({
          aksSubjectId: aksRefId,
          mapping: {
            provider: 'mikanani',
            entityType: 'bangumi',
            externalId: String(doc.context).trim(),
            status: 'MANUAL_PINNED',
          },
        });
      }
      continue;
    }

    let aksContentId = null;
    if (cType === 2) {
      aksContentId = resolveSubject(doc.contentId) || legacyToAksSubject.get(String(doc.contentId)) || null;
    } else if (cType === 7) {
      aksContentId = resolveEpisode(doc.contentId);
    }

    if (!aksRefId || !aksContentId) {
      report.collection.unmatched.push({
        contentType: cType,
        contentId: doc.contentId,
        refId: doc.refId,
        statusType: sType,
      });
      continue;
    }
    report.collection.rewritten += 1;
    newCollectionDocs.push({
      contentType: cType,
      contentId: aksContentId,
      refId: aksRefId,
      customerId: Number(doc.customerId),
      statusType: sType,
      status: doc.status,
      context: doc.context || '',
      date: doc.date || new Date(),
    });
  }

  // 4. Plan anime_file_keywords rewrites
  const newKeywordDocs = [];
  for (const doc of keywordDocs) {
    report.keywords.total += 1;
    const aksSubjectId = resolveSubject(doc.animeId) || legacyToAksSubject.get(String(doc.animeId)) || null;
    if (!aksSubjectId) {
      report.keywords.unmatched.push({ keyword: doc.keyword, animeId: doc.animeId });
      continue;
    }
    report.keywords.rewritten += 1;
    newKeywordDocs.push({
      keyword: doc.keyword,
      animeId: aksSubjectId,
      offset: Number(doc.offset) || 0,
      isPreferred: Boolean(doc.isPreferred),
    });
  }

  // 5. Plan anime_tasks rewrites
  const newTaskDocs = [];
  for (const doc of taskDocs) {
    report.tasks.total += 1;
    const aksSubjectId = doc.animeId ? (resolveSubject(doc.animeId) || legacyToAksSubject.get(String(doc.animeId)) || null) : null;
    const aksEpisodeId = doc.episodeId ? resolveEpisode(doc.episodeId) : null;
    if ((doc.animeId && !aksSubjectId) || (doc.episodeId && !aksEpisodeId)) {
      report.tasks.unmatched.push({ id: doc.id, animeId: doc.animeId, episodeId: doc.episodeId });
      continue;
    }
    report.tasks.rewritten += 1;
    newTaskDocs.push({
      ...doc,
      animeId: aksSubjectId,
      episodeId: aksEpisodeId,
    });
  }

  if (apply) {
    for (const item of report.pinnedMappings) {
      try {
        await aksClient.upsertMapping(item.aksSubjectId, item.mapping);
      } catch (err) {
        report.mappingErrors.push({ ...item, error: err.message });
      }
    }
    if (report.mappingErrors.length > 0) {
      throw new Error(`Aborting DB rewrite: ${report.mappingErrors.length} AKS mapping pins failed`);
    }

    // Drop legacy unique `id_1` index on anime_info so AKS-only documents (keyed by aksSubjectId) insert cleanly.
    const animeCol = db.collection('anime_info');
    if (typeof animeCol.indexes === 'function' && typeof animeCol.dropIndex === 'function') {
      const existingIndexes = await animeCol.indexes().catch(() => []);
      for (const idx of existingIndexes) {
        if (idx.name === 'id_1' || idx.name === 'bgmId_1' || idx.name === 'title_text') {
          await animeCol.dropIndex(idx.name).catch(() => {});
        }
      }
    }

    await animeCol.deleteMany({});
    if (newAnimeDocs.length > 0) await animeCol.insertMany(newAnimeDocs);
    if (typeof animeCol.createIndex === 'function') {
      await animeCol.createIndex({ aksSubjectId: 1 }, { unique: true, name: 'aksSubjectId_1' });
    }

    await db.collection('anime_collection_status').deleteMany({});
    if (newCollectionDocs.length > 0) await db.collection('anime_collection_status').insertMany(newCollectionDocs);

    await db.collection('anime_file_keywords').deleteMany({});
    if (newKeywordDocs.length > 0) await db.collection('anime_file_keywords').insertMany(newKeywordDocs);

    await db.collection('anime_tasks').deleteMany({});
    if (newTaskDocs.length > 0) await db.collection('anime_tasks').insertMany(newTaskDocs);
  }

  return report;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.apply && !args.backupDir) {
    console.error('Refusing to run --apply without --backup-dir');
    process.exit(1);
  }

  await mongoose.connect(args.mongoUri);
  const db = mongoose.connection.db;
  try {
    let backupInfo = null;
    if (args.backupDir) {
      backupInfo = await backupCollections(db, args.backupDir);
      console.log('Backup completed:', backupInfo);
    }
    const aksClient = new AKSHttpClient({ baseUrl: args.aksUrl, token: args.aksToken });
    const report = await runMigration(db, aksClient, { apply: args.apply });
    console.log(JSON.stringify({ backup: backupInfo, report }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
