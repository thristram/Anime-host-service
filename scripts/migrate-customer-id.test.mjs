import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { migrateCustomerId } from './migrate-customer-id.js';

function makeMockDb(seed) {
  const data = structuredClone(seed);
  function matches(doc, filter = {}) {
    return Object.entries(filter).every(([key, cond]) => {
      if (cond && typeof cond === 'object' && Array.isArray(cond.$in)) {
        return cond.$in.some((v) => doc[key] === v);
      }
      return doc[key] === cond;
    });
  }
  return {
    data,
    collection(name) {
      if (!data[name]) data[name] = [];
      return {
        find(filter = {}) {
          return {
            async toArray() {
              return structuredClone(data[name].filter((doc) => matches(doc, filter)));
            },
          };
        },
        async updateMany(filter, update) {
          let modifiedCount = 0;
          for (const doc of data[name]) {
            if (matches(doc, filter)) {
              Object.assign(doc, update.$set || {});
              modifiedCount++;
            }
          }
          return { modifiedCount };
        },
      };
    },
  };
}

test('migrateCustomerId migrates numeric and string legacy IDs safely with backup', async () => {
  const db = makeMockDb({
    anime_collection_status: [
      { contentType: 2, contentId: 'aks_subj_1', refId: 'aks_subj_1', customerId: 60000215, statusType: 65, status: 1 },
      { contentType: 7, contentId: 'aks_ep_1', refId: 'aks_subj_1', customerId: '60000215', statusType: 51, status: 1 },
      { contentType: 2, contentId: 'aks_subj_2', refId: 'aks_subj_2', customerId: 'usr_other', statusType: 65, status: 1 },
    ],
    identity_links: [
      { issuer: 'https://auth.example.com/api/auth', subject: 'sub-owner', customerId: '60000215', email: 'a@example.com' },
      { issuer: 'https://auth.example.com/api/auth', subject: 'sub-other', customerId: 'usr_other', email: 'b@example.com' },
    ],
  });

  // Dry run must NOT modify DB
  const dry = await migrateCustomerId(db, {
    fromCustomerId: '60000215',
    toCustomerId: 'usr_newpermanentid00000001',
    apply: false,
  });
  assert.equal(dry.mode, 'DRY-RUN');
  assert.equal(dry.matchedCollectionRows, 2);
  assert.equal(dry.matchedIdentityLinks, 1);
  assert.equal(db.data.anime_collection_status[0].customerId, 60000215);

  // Apply backs up and migrates both numeric and string rows cleanly
  const backupDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ahs-cid-backup-'));
  try {
    const applied = await migrateCustomerId(db, {
      fromCustomerId: '60000215',
      toCustomerId: 'usr_newpermanentid00000001',
      apply: true,
      backupDir,
    });
    assert.equal(applied.mode, 'APPLY');
    assert.equal(applied.modifiedCollectionRows, 2);
    assert.equal(applied.modifiedIdentityLinks, 1);
    assert.equal(applied.remainingOldCollectionRows, 0);
    assert.equal(applied.remainingOldIdentityLinks, 0);

    assert.equal(db.data.anime_collection_status[0].customerId, 'usr_newpermanentid00000001');
    assert.equal(db.data.anime_collection_status[1].customerId, 'usr_newpermanentid00000001');
    assert.equal(db.data.anime_collection_status[2].customerId, 'usr_other');
    assert.equal(db.data.identity_links[0].customerId, 'usr_newpermanentid00000001');
    assert.equal(db.data.identity_links[1].customerId, 'usr_other');

    const colBackup = JSON.parse(await fs.readFile(path.join(backupDir, 'anime_collection_status.json'), 'utf8'));
    assert.equal(colBackup.length, 2);
  } finally {
    await fs.rm(backupDir, { recursive: true, force: true });
  }
});
