#!/usr/bin/env node
/**
 * One-shot migration script:
 *   Merge `anime_info` (preferredFileName, preferredFolderPath, nsfwFolder)
 *   + `anime_collection_status` subtitle rows (contentType=2, statusType=66)
 *   into `anime_preferences` keyed strictly by `aksSubjectId`.
 *
 * Defaults to DRY-RUN. Pass --apply to write backups, upsert `anime_preferences`,
 * and remove migrated statusType=66 rows from `anime_collection_status`.
 */
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

function parseArgs(argv) {
  const args = {
    apply: false,
    dropLegacy: false,
    mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/anime_data',
    backupDir: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--dry-run') args.apply = false;
    else if (arg === '--drop-legacy') args.dropLegacy = true;
    else if (arg === '--mongo-uri') args.mongoUri = argv[++i];
    else if (arg === '--backup-dir') args.backupDir = argv[++i];
  }
  return args;
}

function toTimestamp(val) {
  if (!val) return 0;
  const ms = new Date(val).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export async function migrateAnimePreferences(db, { apply = false, dropLegacy = false, backupDir = null } = {}) {
  const animeInfoCol = db.collection('anime_info');
  const collectionCol = db.collection('anime_collection_status');
  const prefCol = db.collection('anime_preferences');

  const [animeInfoDocs, subtitleRows] = await Promise.all([
    animeInfoCol.find({}).toArray(),
    collectionCol.find({ contentType: 2, statusType: 66 }).toArray(),
  ]);

  // Pick the latest non-empty subtitle row per aksSubjectId.
  const latestSubtitleById = new Map();
  const unmatchedSubtitles = [];
  for (const row of subtitleRows) {
    const id = String(row.refId || row.contentId || '').trim();
    if (!id) {
      unmatchedSubtitles.push(row);
      continue;
    }
    const text = String(row.context || '').trim();
    const ts = toTimestamp(row.date);
    const prev = latestSubtitleById.get(id);
    if (!prev) {
      latestSubtitleById.set(id, { text, ts });
    } else if (text && (!prev.text || ts >= prev.ts)) {
      latestSubtitleById.set(id, { text, ts });
    } else if (!text && !prev.text && ts >= prev.ts) {
      latestSubtitleById.set(id, { text, ts });
    }
  }

  const mergedById = new Map();
  const missingAksId = [];
  for (const doc of animeInfoDocs) {
    const id = String(doc.aksSubjectId || '').trim();
    if (!id) {
      missingAksId.push({ _id: doc._id, id: doc.id });
      continue;
    }
    const subEntry = latestSubtitleById.get(id);
    mergedById.set(id, {
      aksSubjectId: id,
      preferredFileName: doc.preferredFileName ? String(doc.preferredFileName) : '',
      preferredFolderPath: doc.preferredFolderPath ? String(doc.preferredFolderPath) : '',
      nsfwFolder: Boolean(doc.nsfwFolder),
      preferredSubtitle: subEntry ? subEntry.text : '',
    });
  }

  // Ensure any anime that only had a subtitle row (and no anime_info doc) is also preserved.
  const subtitleOnlyIds = [];
  for (const [id, subEntry] of latestSubtitleById.entries()) {
    if (!mergedById.has(id)) {
      subtitleOnlyIds.push(id);
      mergedById.set(id, {
        aksSubjectId: id,
        preferredFileName: '',
        preferredFolderPath: '',
        nsfwFolder: false,
        preferredSubtitle: subEntry.text,
      });
    }
  }

  const mergedDocs = [...mergedById.values()];
  const report = {
    mode: apply ? 'APPLY' : 'DRY-RUN',
    animeInfoDocs: animeInfoDocs.length,
    missingAksId: missingAksId.length,
    subtitleRows: subtitleRows.length,
    unmatchedSubtitles: unmatchedSubtitles.length,
    subtitleOnlyIds: subtitleOnlyIds.length,
    mergedPreferences: mergedDocs.length,
    withCustomFileOrFolder: mergedDocs.filter(
      (d) => d.preferredFileName || d.preferredFolderPath || d.nsfwFolder
    ).length,
    withSubtitle: mergedDocs.filter((d) => d.preferredSubtitle).length,
    backupPath: null,
    deletedSubtitleRows: 0,
    droppedLegacyAnimeInfo: false,
  };

  if (apply) {
    if (backupDir) {
      await fs.mkdir(backupDir, { recursive: true });
      await fs.writeFile(
        path.join(backupDir, 'anime_info.json'),
        JSON.stringify(animeInfoDocs, null, 2),
        'utf8'
      );
      await fs.writeFile(
        path.join(backupDir, 'anime_collection_status_type66.json'),
        JSON.stringify(subtitleRows, null, 2),
        'utf8'
      );
      report.backupPath = backupDir;
    }

    const now = new Date();
    if (typeof prefCol.bulkWrite === 'function') {
      if (mergedDocs.length > 0) {
        await prefCol.bulkWrite(
          mergedDocs.map((doc) => ({
            updateOne: {
              filter: { aksSubjectId: doc.aksSubjectId },
              update: {
                $set: {
                  preferredFileName: doc.preferredFileName,
                  preferredFolderPath: doc.preferredFolderPath,
                  nsfwFolder: doc.nsfwFolder,
                  preferredSubtitle: doc.preferredSubtitle,
                  updatedAt: now,
                },
                $setOnInsert: {
                  aksSubjectId: doc.aksSubjectId,
                  createdAt: now,
                },
              },
              upsert: true,
            },
          })),
          { ordered: false }
        );
      }
    } else {
      await prefCol.deleteMany({});
      if (mergedDocs.length > 0) {
        await prefCol.insertMany(mergedDocs.map((doc) => ({ ...doc, createdAt: now, updatedAt: now })));
      }
    }

    if (typeof prefCol.createIndex === 'function') {
      await prefCol.createIndex({ aksSubjectId: 1 }, { unique: true, name: 'aksSubjectId_1' });
    }

    const delResult = await collectionCol.deleteMany({ contentType: 2, statusType: 66 });
    report.deletedSubtitleRows = delResult?.deletedCount ?? subtitleRows.length;

    if (dropLegacy && typeof animeInfoCol.drop === 'function') {
      await animeInfoCol.drop().catch(() => {});
      report.droppedLegacyAnimeInfo = true;
    }
  }

  return { report, mergedDocs, missingAksId, subtitleOnlyIds };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = args.backupDir || path.join(process.cwd(), 'backups', `${timestamp}-anime-preferences`);

  await mongoose.connect(args.mongoUri);
  try {
    const { report } = await migrateAnimePreferences(mongoose.connection.db, {
      apply: args.apply,
      dropLegacy: args.dropLegacy,
      backupDir: args.apply ? backupDir : null,
    });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
