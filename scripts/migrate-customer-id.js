/**
 * Safely migrate a legacy customerId (e.g. numeric 60000215) to a persistent
 * provider-agnostic string customerId (`usr_<24-hex>`) across
 * `anime_collection_status` and `identity_links`.
 *
 * Usage:
 *   node scripts/migrate-customer-id.js --from 60000215 --dry-run
 *   node scripts/migrate-customer-id.js --from 60000215 --apply
 *   node scripts/migrate-customer-id.js --from 60000215 --to usr_... --apply
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { generateCustomerId } from '../middleware/oidcAuth.js';

dotenv.config();

function buildCustomerIdFilter(customerId) {
  const s = String(customerId ?? '').trim();
  if (!s) throw new Error('customerId cannot be empty');
  if (/^\d+$/.test(s)) {
    return { customerId: { $in: [Number(s), s] } };
  }
  return { customerId: s };
}

export async function migrateCustomerId(
  db,
  { fromCustomerId = '60000215', toCustomerId = generateCustomerId(), apply = false, backupDir = null } = {}
) {
  const fromStr = String(fromCustomerId).trim();
  const toStr = String(toCustomerId).trim();
  if (!fromStr || !toStr) {
    throw new Error('Both fromCustomerId and toCustomerId are required');
  }
  if (fromStr === toStr) {
    throw new Error('fromCustomerId and toCustomerId must differ');
  }

  const filter = buildCustomerIdFilter(fromStr);
  const collectionCol = db.collection('anime_collection_status');
  const identityCol = db.collection('identity_links');

  const [collectionDocs, identityDocs] = await Promise.all([
    collectionCol.find(filter).toArray(),
    identityCol.find(filter).toArray(),
  ]);

  const report = {
    mode: apply ? 'APPLY' : 'DRY-RUN',
    fromCustomerId: fromStr,
    toCustomerId: toStr,
    matchedCollectionRows: collectionDocs.length,
    matchedIdentityLinks: identityDocs.length,
    modifiedCollectionRows: 0,
    modifiedIdentityLinks: 0,
    remainingOldCollectionRows: collectionDocs.length,
    remainingOldIdentityLinks: identityDocs.length,
    backupDir: null,
  };

  if (!apply) {
    return report;
  }

  if (backupDir) {
    await fs.mkdir(backupDir, { recursive: true });
    await fs.writeFile(
      path.join(backupDir, 'anime_collection_status.json'),
      JSON.stringify(collectionDocs, null, 2)
    );
    await fs.writeFile(
      path.join(backupDir, 'identity_links.json'),
      JSON.stringify(identityDocs, null, 2)
    );
    report.backupDir = backupDir;
  }

  if (collectionDocs.length > 0) {
    const colRes = await collectionCol.updateMany(filter, { $set: { customerId: toStr } });
    report.modifiedCollectionRows = colRes.modifiedCount ?? 0;
  }
  if (identityDocs.length > 0) {
    const idRes = await identityCol.updateMany(filter, { $set: { customerId: toStr } });
    report.modifiedIdentityLinks = idRes.modifiedCount ?? 0;
  }

  const [remCol, remId] = await Promise.all([
    collectionCol.find(filter).toArray(),
    identityCol.find(filter).toArray(),
  ]);
  report.remainingOldCollectionRows = remCol.length;
  report.remainingOldIdentityLinks = remId.length;

  return report;
}

function parseArgs(argv) {
  const args = {
    from: '60000215',
    to: '',
    apply: false,
    backupDir: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--from') args.from = argv[++i] || args.from;
    else if (flag === '--to') args.to = argv[++i] || '';
    else if (flag === '--apply') args.apply = true;
    else if (flag === '--dry-run') args.apply = false;
    else if (flag === '--backup-dir') args.backupDir = argv[++i] || '';
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/anime_data';
  const toCustomerId = args.to || generateCustomerId();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = args.backupDir || path.resolve('./backups', `${stamp}-customer-id-migration`);

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
  try {
    const report = await migrateCustomerId(mongoose.connection.db, {
      fromCustomerId: args.from,
      toCustomerId,
      apply: args.apply,
      backupDir: args.apply ? backupDir : null,
    });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Migration failed:', err.message);
    process.exit(1);
  });
}
