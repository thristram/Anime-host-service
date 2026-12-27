#!/usr/bin/env node
/**
 * STRICTLY READ-ONLY Shadow Mode Comparison Script.
 *
 * Compares legacy AnimeHostService response shapes (read from existing MongoDB collections)
 * against the refactored AKS-backed response shapes (read from a running AKS instance)
 * WITHOUT writing a single byte to MongoDB or AKS.
 *
 * Usage:
 *   node scripts/shadow-compare.js --aks-url http://127.0.0.1:4320 [--aks-token <tok>] [--mongo-uri <uri>] [--limit 0] [--out shadow-report.json]
 */
import fs from 'node:fs/promises';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { AKSHttpClient } from '../http_callers/AKSHttpClient.js';
import AnimeData from '../lib/data_models/AnimeData.js';
import { formatDurationSeconds } from '../lib/data_models/AnimeEpisode.js';

dotenv.config();

const COMPARED_SCALAR_FIELDS = [
  'originalName',
  'localizedName',
  'displayName',
  'score',
  'totalEpisodes',
  'airDate',
  'images',
  'tmdbId',
  'tmdbSeasonId',
  'tmdbEpisodeOffset',
  'tmdbStartYear',
  'tmdbOriginalName',
  'mikananiId',
  'preferredFileName',
  'preferredFolderPath',
  'nsfwFolder',
  'fullFileName',
];

function parseArgs(argv) {
  const args = {
    aksUrl: process.env.AKS_BASE_URL || 'http://127.0.0.1:4320',
    aksToken: process.env.AKS_AUTH_TOKEN || '',
    mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/anime_data',
    limit: 0,
    out: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--aks-url') args.aksUrl = argv[++i] || args.aksUrl;
    else if (flag === '--aks-token') args.aksToken = argv[++i] || '';
    else if (flag === '--mongo-uri') args.mongoUri = argv[++i] || args.mongoUri;
    else if (flag === '--limit') args.limit = Math.max(0, parseInt(argv[++i], 10) || 0);
    else if (flag === '--out') args.out = argv[++i] || '';
  }
  return args;
}

function normalizeVal(field, value) {
  if (value === undefined || value === null) return '';
  if (field === 'score') return Number(value) ? Number(Number(value).toFixed(2)) : 0;
  if (field === 'totalEpisodes' || field === 'tmdbSeasonId' || field === 'tmdbEpisodeOffset' || field === 'tmdbStartYear') {
    return Number(value) || 0;
  }
  if (field === 'nsfwFolder') return Boolean(value);
  return String(value).trim();
}

function normalizeEpisodeDuration(duration) {
  if (duration === null || duration === undefined) return '';
  if (typeof duration === 'number') return formatDurationSeconds(duration);
  const str = String(duration).trim();
  // Normalize "00:24:00" -> "24:00" if hours == 00
  const m = str.match(/^00:(\d{2}:\d{2})$/);
  if (m) return m[1];
  return str;
}

/**
 * Compare a legacy AnimeData.toJSON() payload with a new AKS-backed AnimeData.toJSON() payload.
 */
export function compareLegacyAndNewAnime(legacyJson, newJson) {
  const fieldDiffs = [];
  for (const field of COMPARED_SCALAR_FIELDS) {
    const a = normalizeVal(field, legacyJson?.[field]);
    const b = normalizeVal(field, newJson?.[field]);
    if (a !== b) {
      fieldDiffs.push({ field, legacy: a, current: b });
    }
  }

  const legacyEps = [...(legacyJson?.episodes || [])]
    .filter((ep) => [0, 1, 2, 3, 4, 5, 6].includes(Number(ep.type)))
    .sort((x, y) => Number(x.type) - Number(y.type) || Number(x.sort) - Number(y.sort));
  const newEps = [...(newJson?.episodes || [])]
    .filter((ep) => [0, 1, 2, 3, 4, 5, 6].includes(Number(ep.type)))
    .sort((x, y) => Number(x.type) - Number(y.type) || Number(x.sort) - Number(y.sort));

  const episodeDiffs = [];
  if (legacyEps.length !== newEps.length) {
    episodeDiffs.push({
      kind: 'COUNT_MISMATCH',
      legacyCount: legacyEps.length,
      currentCount: newEps.length,
    });
  } else {
    for (let i = 0; i < legacyEps.length; i += 1) {
      const le = legacyEps[i];
      const ne = newEps[i];
      const checks = [
        ['type', Number(le.type), Number(ne.type)],
        ['sort', Number(le.sort), Number(ne.sort)],
        ['name', String(le.name || '').trim(), String(ne.name || '').trim()],
        ['localizedName', String(le.localizedName ?? le.name_cn ?? '').trim(), String(ne.localizedName || '').trim()],
        ['duration', normalizeEpisodeDuration(le.duration), normalizeEpisodeDuration(ne.duration)],
      ];
      for (const [field, lv, nv] of checks) {
        if (lv !== nv) {
          episodeDiffs.push({
            kind: 'FIELD_MISMATCH',
            index: i,
            sort: Number(le.sort),
            field,
            legacy: lv,
            current: nv,
          });
        }
      }
    }
  }

  return {
    exactMatch: fieldDiffs.length === 0 && episodeDiffs.length === 0,
    fieldDiffs,
    episodeDiffs,
  };
}

function legacyFormatAirDate(rawDate) {
  if (!rawDate) return '';
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
}

function legacyFullFileName(animeDoc) {
  const prefix = animeDoc.preferredFileName || animeDoc.tmdbOriginalName || '';
  const seasonId = Number(animeDoc.tmdbSeasonId ?? 1);
  const seasonStr = Number.isFinite(seasonId) ? String(seasonId).padStart(2, '0') : String(animeDoc.tmdbSeasonId ?? 1);
  return `${prefix} (${animeDoc.tmdbStartYear ?? 0}) S${seasonStr}E`;
}

/**
 * Run a strictly read-only shadow replay across all (or limited) anime_info docs in MongoDB.
 */
export async function runShadowCompare(db, aksClient, { limit = 0 } = {}) {
  const animeDocsAll = await db.collection('anime_info').find({}).toArray();
  const animeDocs = limit > 0 ? animeDocsAll.slice(0, limit) : animeDocsAll;
  const bgmDocs = await db.collection('anime_bgm_subject').find({}).toArray();
  const epDocs = await db.collection('anime_bgm_episode').find({}).toArray();
  const colDocs = await db.collection('anime_collection_status').find({ contentType: 2, statusType: 67 }).toArray();

  const bgmById = new Map(bgmDocs.map((d) => [String(d.id), d]));
  const epsBySubject = new Map();
  for (const ep of epDocs) {
    const key = String(ep.subject_id);
    if (!epsBySubject.has(key)) epsBySubject.set(key, []);
    epsBySubject.get(key).push(ep);
  }
  const mikananiByLegacyId = new Map(colDocs.map((c) => [String(c.refId), String(c.context || '').trim()]));

  const resolveInputs = animeDocs
    .filter((d) => d.bgmId)
    .map((d) => ({ provider: 'bangumi', entityType: 'subject', externalId: String(d.bgmId) }));

  const bgmToAks = new Map();
  for (let i = 0; i < resolveInputs.length; i += 200) {
    const resp = await aksClient.resolveExternal(resolveInputs.slice(i, i + 200), { fallback: 'local', autoCreate: false });
    for (const item of resp?.data?.resolved || []) {
      if (item.aksId) bgmToAks.set(String(item.input.externalId), item.aksId);
    }
  }

  const aksIds = [...new Set([...bgmToAks.values()])];
  const batchResp = await aksClient.batchSubjects(aksIds, { include: ['episodes', 'work'], refresh: 'none' });
  const aksSubjectsById = batchResp?.data?.items || {};

  const report = {
    checkedAt: new Date().toISOString(),
    readOnly: true,
    totalChecked: animeDocs.length,
    exactMatches: 0,
    missingInAks: [],
    withDiffs: [],
    fullFileNameDiffs: [],
    episodeDiffCount: 0,
  };

  for (const doc of animeDocs) {
    const bgmId = String(doc.bgmId || '');
    const aksId = bgmToAks.get(bgmId);
    const aksSubject = aksId ? aksSubjectsById[aksId] : null;
    if (!aksId || !aksSubject) {
      report.missingInAks.push({ legacyId: doc.id, bgmId, name: doc.name });
      continue;
    }

    const bgm = bgmById.get(bgmId) || {};
    const legacyMikanani = mikananiByLegacyId.get(String(doc.id)) || '';
    const legacyJson = {
      originalName: bgm.name || doc.name || '',
      localizedName: bgm.name_cn || '',
      displayName: bgm.name_cn || bgm.name || doc.name || 'Unknown',
      score: bgm.score ?? doc.score ?? 0,
      totalEpisodes: doc.totalEpisodes ?? 0,
      airDate: legacyFormatAirDate(bgm.date || doc.date),
      images: doc.images?.large || null,
      tmdbId: Number(doc.tmdbId) > 0 ? String(doc.tmdbId) : '',
      tmdbSeasonId: doc.tmdbSeasonId ?? 1,
      tmdbEpisodeOffset: doc.tmdbEpisodeOffset ?? 0,
      tmdbStartYear: doc.tmdbStartYear ?? 0,
      tmdbOriginalName: doc.tmdbOriginalName || '',
      mikananiId: legacyMikanani,
      preferredFileName: doc.preferredFileName || '',
      preferredFolderPath: doc.preferredFolderPath || '',
      nsfwFolder: Boolean(doc.nsfwFolder),
      fullFileName: legacyFullFileName(doc),
      episodes: epsBySubject.get(bgmId) || [],
    };

    // Simulate post-migration in-memory overlay WITHOUT mutating AKS or MongoDB.
    const anime = new AnimeData();
    anime.initFromAKSSubject(aksSubject);
    const simulatedRefs = [...(aksSubject.externalRefs || [])];
    if (Number(doc.tmdbId) > 0) {
      const idx = simulatedRefs.findIndex((r) => r.provider === 'tmdb');
      const pinnedTmdb = {
        provider: 'tmdb',
        entityType: aksSubject.format === 'MOVIE' ? 'movie' : 'tv',
        externalId: String(doc.tmdbId),
        seasonNumber: doc.tmdbSeasonId ?? 1,
        episodeOffset: doc.tmdbEpisodeOffset ?? 0,
        meta: {
          originalName: doc.tmdbOriginalName || undefined,
          startYear: doc.tmdbStartYear || undefined,
        },
        mappingStatus: 'MANUAL_PINNED',
      };
      if (idx >= 0) simulatedRefs[idx] = pinnedTmdb;
      else simulatedRefs.push(pinnedTmdb);
    }
    if (legacyMikanani) {
      const idx = simulatedRefs.findIndex((r) => r.provider === 'mikanani');
      const pinnedMikan = {
        provider: 'mikanani',
        entityType: 'bangumi',
        externalId: legacyMikanani,
        url: `https://mikanani.me/Home/Bangumi/${legacyMikanani}`,
        mappingStatus: 'MANUAL_PINNED',
      };
      if (idx >= 0) simulatedRefs[idx] = pinnedMikan;
      else simulatedRefs.push(pinnedMikan);
    }
    anime.applyExternalRefs(simulatedRefs);
    anime.initFromHostPrefs(doc);

    const diff = compareLegacyAndNewAnime(legacyJson, anime.toJSON());
    if (diff.exactMatch) {
      report.exactMatches += 1;
    } else {
      report.withDiffs.push({
        legacyId: doc.id,
        bgmId,
        aksId,
        name: legacyJson.displayName,
        fieldDiffs: diff.fieldDiffs,
        episodeDiffs: diff.episodeDiffs,
      });
      if (diff.fieldDiffs.some((d) => d.field === 'fullFileName')) {
        report.fullFileNameDiffs.push({
          bgmId,
          legacy: legacyJson.fullFileName,
          current: anime.toJSON().fullFileName,
        });
      }
      if (diff.episodeDiffs.length > 0) {
        report.episodeDiffCount += 1;
      }
    }
  }

  return report;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await mongoose.connect(args.mongoUri);
  const db = mongoose.connection.db;
  try {
    const aksClient = new AKSHttpClient({ baseUrl: args.aksUrl, token: args.aksToken });
    const report = await runShadowCompare(db, aksClient, { limit: args.limit });
    const output = JSON.stringify(report, null, 2);
    if (args.out) {
      await fs.writeFile(args.out, output);
      console.log(`Shadow report written to ${args.out}`);
    }
    console.log(output);
  } finally {
    await mongoose.disconnect();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('Shadow compare failed:', err);
    process.exit(1);
  });
}
