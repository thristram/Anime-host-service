#!/usr/bin/env node
import 'dotenv/config';
import mongoose from 'mongoose';
import Collection from '../models/Collection.js';
import AnimePreference from '../models/AnimePreference.js';
import { customerIdQuery, normalizeStoredCustomerId } from '../lib/data_manager/CustomerCollectionManager.js';

function parseArgs(argv) {
  const args = {
    apply: false,
    includeConfiguredPrefs: true,
    customerId: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--apply') args.apply = true;
    else if (token === '--dry-run') args.apply = false;
    else if (token === '--no-prefs') args.includeConfiguredPrefs = false;
    else if (token === '--customer-id' && argv[i + 1]) {
      args.customerId = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

export async function planBackfill({
  collectionModel = Collection,
  preferenceModel = AnimePreference,
  includeConfiguredPrefs = true,
  customerId = null,
} = {}) {
  // 1. Find all (customerId, refId) pairs present in anime_collection_status
  const grouped = await collectionModel.aggregate([
    ...(customerId ? [{ $match: { customerId: customerIdQuery(customerId) } }] : []),
    {
      $group: {
        _id: { customerId: '$customerId', refId: '$refId' },
        statusTypes: { $addToSet: '$statusType' },
        minDate: { $min: '$date' },
      },
    },
  ]);

  const ops = [];
  const existingKeys = new Set();
  const distinctCustomerIds = new Set();

  for (const row of grouped) {
    const cid = row._id.customerId;
    const refId = String(row._id.refId || '').trim();
    if (!cid || !refId) continue;
    distinctCustomerIds.add(String(cid));
    existingKeys.add(`${cid}::${refId}`);

    // Skip if a statusType=65 row ALREADY exists (including explicit status=0 soft-uncollects)
    if (row.statusTypes.includes(65)) continue;

    ops.push({
      source: 'collection_status',
      customerId: normalizeStoredCustomerId(cid),
      refId,
      date: row.minDate || new Date(),
    });
  }

  // 2. Optionally include configured anime_preferences (non-empty folder/filename) missing from collection_status
  const targetCustomerId = customerId || (distinctCustomerIds.size === 1 ? [...distinctCustomerIds][0] : null);
  const prefAdditions = [];
  if (includeConfiguredPrefs && targetCustomerId) {
    const configuredPrefs = await preferenceModel
      .find({
        $or: [
          { preferredFolderPath: { $nin: ['', null] } },
          { preferredFileName: { $nin: ['', null] } },
        ],
      })
      .select({ aksSubjectId: 1, preferredFolderPath: 1, preferredFileName: 1, createdAt: 1, updatedAt: 1 })
      .lean();

    for (const pref of configuredPrefs) {
      const refId = String(pref.aksSubjectId || '').trim();
      if (!refId) continue;
      if (existingKeys.has(`${targetCustomerId}::${refId}`)) continue;
      prefAdditions.push({
        source: 'anime_preferences',
        customerId: normalizeStoredCustomerId(targetCustomerId),
        refId,
        label: pref.preferredFolderPath || pref.preferredFileName,
        date: pref.createdAt || pref.updatedAt || new Date(),
      });
    }
  }

  return {
    totalExistingPairs: grouped.length,
    missingFromCollectionStatus: ops,
    missingFromConfiguredPrefs: prefAdditions,
    allAdditions: [...ops, ...prefAdditions],
  };
}

export async function executeBackfill(plan, { collectionModel = Collection, apply = false } = {}) {
  if (!apply || plan.allAdditions.length === 0) {
    return { applied: false, upsertedCount: 0, matchedCount: 0 };
  }

  const bulkOps = plan.allAdditions.map((item) => ({
    updateOne: {
      filter: {
        contentType: 2,
        contentId: item.refId,
        refId: item.refId,
        customerId: customerIdQuery(item.customerId),
        statusType: 65,
      },
      update: {
        $setOnInsert: {
          contentType: 2,
          contentId: item.refId,
          refId: item.refId,
          customerId: item.customerId,
          statusType: 65,
          status: 1,
          context: `backfill:${item.source}`,
          date: item.date,
        },
      },
      upsert: true,
    },
  }));

  const result = await collectionModel.bulkWrite(bulkOps, { ordered: false });
  return {
    applied: true,
    upsertedCount: result.upsertedCount ?? 0,
    matchedCount: result.matchedCount ?? 0,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is required');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const plan = await planBackfill({
      includeConfiguredPrefs: args.includeConfiguredPrefs,
      customerId: args.customerId,
    });
    console.log(JSON.stringify({
      mode: args.apply ? 'APPLY' : 'DRY_RUN',
      totalExistingPairs: plan.totalExistingPairs,
      missingFromCollectionStatus: plan.missingFromCollectionStatus.length,
      missingFromConfiguredPrefs: plan.missingFromConfiguredPrefs.map((p) => ({ refId: p.refId, label: p.label })),
      totalToInsert: plan.allAdditions.length,
    }, null, 2));

    if (args.apply) {
      const res = await executeBackfill(plan, { apply: true });
      console.log('Backfill result:', res);
    } else {
      console.log('Dry run complete. Re-run with --apply to write to MongoDB.');
    }
  } finally {
    await mongoose.disconnect();
  }
}
