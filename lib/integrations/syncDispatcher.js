import ExternalIntegration from '../../models/ExternalIntegration.js';
import SyncOutbox from '../../models/SyncOutbox.js';
import defaultAksClient from '../aks/aksClient.js';
import CustomerCollectionManager, { normalizeStoredCustomerId } from '../data_manager/CustomerCollectionManager.js';
import defaultOAuthEngine from './oauthEngine.js';

const MAX_ATTEMPTS = 5;

export function createSyncDispatcher({
  oauthEngine = defaultOAuthEngine,
  aksClient = defaultAksClient,
  integrationModel = ExternalIntegration,
  outboxModel = SyncOutbox,
  collectionManagerFactory = () => new CustomerCollectionManager(),
} = {}) {
  async function getActiveIntegrations(customerId) {
    return integrationModel.find({ customerId: String(customerId), status: 'active' }).lean();
  }

  async function processSingleJob(job, { aksBearerToken } = {}) {
    const provider = oauthEngine.registry.get(job.provider);
    if (!provider || !oauthEngine.registry.isConfigured(job.provider)) {
      await outboxModel.updateOne({ _id: job._id }, { $set: { status: 'dead', lastError: 'Provider unavailable' } });
      return false;
    }

    try {
      const tokenCtx = await oauthEngine.getValidAccessToken(job.customerId, job.provider);
      if (!tokenCtx) {
        await outboxModel.updateOne({ _id: job._id }, { $set: { status: 'dead', lastError: 'Integration disconnected' } });
        return false;
      }

      const ctx = { ...tokenCtx, aksClient, aksBearerToken };
      if (job.eventType === 'episode_watch' && provider.capabilities.supportsEpisodeWatch) {
        await provider.pushEpisodeProgress(ctx, job.payload);
      } else if (job.eventType === 'season_status' && provider.capabilities.supportsSeasonStatus) {
        await provider.pushSeasonStatus(ctx, job.payload);
      }

      await outboxModel.updateOne({ _id: job._id }, { $set: { status: 'done', lastError: null } });
      await integrationModel.updateOne(
        { customerId: job.customerId, provider: job.provider },
        { $set: { lastPushAt: new Date(), lastError: null } }
      );
      return true;
    } catch (err) {
      const attempts = Number(job.attempts || 0) + 1;
      const dead = attempts >= MAX_ATTEMPTS;
      const backoffMs = Math.min(60 * 60 * 1000, Math.pow(2, attempts) * 15 * 1000);
      await outboxModel.updateOne(
        { _id: job._id },
        {
          $set: {
            status: dead ? 'dead' : 'pending',
            attempts,
            nextRetryAt: new Date(Date.now() + backoffMs),
            lastError: err.message,
          },
        }
      );
      return false;
    }
  }

  return {
    async enqueueEpisodeWatch(customerId, payload, { aksBearerToken } = {}) {
      const active = await getActiveIntegrations(customerId);
      if (!active.length) return 0;

      const tsBucket = Math.floor(Date.now() / 1000);
      let count = 0;
      const jobsToRun = [];
      for (const integ of active) {
        const provider = oauthEngine.registry.get(integ.provider);
        if (!provider?.capabilities?.supportsEpisodeWatch) continue;
        const idempotencyKey = `${customerId}:${integ.provider}:ep:${payload.aksEpisodeId}:${payload.watched ? 1 : 0}:${tsBucket}`;
        const job = await outboxModel.findOneAndUpdate(
          { idempotencyKey },
          {
            $setOnInsert: {
              idempotencyKey,
              customerId: String(customerId),
              provider: integ.provider,
              eventType: 'episode_watch',
              payload,
              status: 'pending',
              attempts: 0,
              nextRetryAt: new Date(),
            },
          },
          { upsert: true, new: true }
        );
        count += 1;
        jobsToRun.push(job);
      }
      // Await outbound push with a 2.5s budget so Vercel serverless doesn't freeze it before Trakt responds
      if (jobsToRun.length > 0) {
        await Promise.race([
          Promise.allSettled(jobsToRun.map((job) => processSingleJob(job, { aksBearerToken }))),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
      return count;
    },

    async enqueueSeasonStatus(customerId, payload, { aksBearerToken } = {}) {
      const active = await getActiveIntegrations(customerId);
      if (!active.length) return 0;

      const tsBucket = Math.floor(Date.now() / 1000);
      let count = 0;
      const jobsToRun = [];
      for (const integ of active) {
        const provider = oauthEngine.registry.get(integ.provider);
        if (!provider?.capabilities?.supportsSeasonStatus) continue;
        const idempotencyKey = `${customerId}:${integ.provider}:season:${payload.aksSubjectId}:${payload.watchStatus}:${tsBucket}`;
        const job = await outboxModel.findOneAndUpdate(
          { idempotencyKey },
          {
            $setOnInsert: {
              idempotencyKey,
              customerId: String(customerId),
              provider: integ.provider,
              eventType: 'season_status',
              payload,
              status: 'pending',
              attempts: 0,
              nextRetryAt: new Date(),
            },
          },
          { upsert: true, new: true }
        );
        count += 1;
        jobsToRun.push(job);
      }
      if (jobsToRun.length > 0) {
        await Promise.race([
          Promise.allSettled(jobsToRun.map((job) => processSingleJob(job, { aksBearerToken }))),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
      return count;
    },

    async flushOutbox(customerId, { aksBearerToken } = {}) {
      const query = {
        status: 'pending',
        nextRetryAt: { $lte: new Date() },
        ...(customerId ? { customerId: String(customerId) } : {}),
      };
      const jobs = await outboxModel.find(query).limit(50);
      let succeeded = 0;
      for (const job of jobs) {
        const ok = await processSingleJob(job, { aksBearerToken });
        if (ok) succeeded += 1;
      }
      return { attempted: jobs.length, succeeded };
    },

    async pullFromProvider(customerId, providerId, { aksBearerToken } = {}) {
      const provider = oauthEngine.registry.get(providerId);
      if (!provider || !provider.capabilities.supportsBidirectionalPull) {
        return { provider: providerId, importedEpisodes: 0, skipped: true };
      }
      const tokenCtx = await oauthEngine.getValidAccessToken(customerId, provider.id);
      if (!tokenCtx) {
        const err = new Error(`Provider ${provider.id} is not connected`);
        err.status = 400;
        throw err;
      }

      const events = await provider.pullWatchedHistory({ ...tokenCtx, aksClient, aksBearerToken });
      if (events.length > 0) {
        const storedCustomerId = normalizeStoredCustomerId(customerId);
        const manager = collectionManagerFactory();
        const existingMap = typeof manager.getCustomerWatchCollection === 'function'
          ? await manager.getCustomerWatchCollection(customerId)
          : {};
        const ops = [];
        const touchedSubjects = new Map(); // subjectId -> { watchedIds: Set, inProgressIds: Set, meta, latestDate }

        for (const ev of events) {
          const subjectId = String(ev.aksSubjectId);
          const epId = String(ev.aksEpisodeId);
          const isWatched = Boolean(ev.watched);
          const pct = Number(ev.progress || 0);
          const evDate = ev.watchedAt ? new Date(ev.watchedAt) : new Date();
          const safeDate = Number.isNaN(evDate.valueOf()) ? new Date() : evDate;

          if (isWatched) {
            ops.push({
              contentType: 7,
              contentId: epId,
              refId: subjectId,
              customerId: storedCustomerId,
              statusType: 52,
              status: 1,
              context: '',
              date: safeDate,
            });
          } else if (pct > 0) {
            ops.push({
              contentType: 7,
              contentId: epId,
              refId: subjectId,
              customerId: storedCustomerId,
              statusType: 52,
              status: 2,
              context: JSON.stringify({ progress: Math.min(99, Math.max(1, pct)) }),
              date: safeDate,
            });
          } else {
            ops.push({
              contentType: 7,
              contentId: epId,
              refId: subjectId,
              customerId: storedCustomerId,
              statusType: 52,
              status: 0,
              context: '',
              date: safeDate,
            });
          }

          if (isWatched || pct > 0) {
            if (!touchedSubjects.has(subjectId)) {
              touchedSubjects.set(subjectId, {
                watchedIds: new Set(),
                inProgressIds: new Set(),
                meta: ev.subjectMeta || null,
                latestDate: safeDate,
              });
            }
            const bucket = touchedSubjects.get(subjectId);
            if (isWatched) bucket.watchedIds.add(epId);
            else if (pct > 0) bucket.inProgressIds.add(epId);
            if (ev.subjectMeta && !bucket.meta) bucket.meta = ev.subjectMeta;
            if (safeDate.getTime() > bucket.latestDate.getTime()) bucket.latestDate = safeDate;
          }
        }

        // Auto-collect brand-new Trakt subjects (statusType=65) while respecting explicit soft-uncollects (collected === false),
        // and unify watchStatus (statusType=50):
        // - Respect explicit Dropped (-1)
        // - All episodes watched (totalEpisodes > 0 && watchedCount >= totalEpisodes) -> Watched (1)
        // - Partial episodes watched/in-progress -> Finished anime: Catch-up (3), Airing anime: Following (2)
        for (const [subjectId, bucket] of touchedSubjects.entries()) {
          const existing = existingMap[subjectId];
          if (existing?.collected !== false) {
            ops.push({
              contentType: 2,
              contentId: subjectId,
              refId: subjectId,
              customerId: storedCustomerId,
              statusType: 65,
              status: 1,
              date: bucket.latestDate,
            });
          }

          const explicitStatus = typeof existing?.watchStatus === 'number' ? existing.watchStatus : 0;
          if (explicitStatus === -1) continue;

          // Merge previously watched episode IDs in DB with newly synced ones
          const mergedWatched = new Set(bucket.watchedIds);
          for (const [epId, epState] of Object.entries(existing?.ep || {})) {
            if (epState?.watched) mergedWatched.add(epId);
          }
          const totalEps = Number(bucket.meta?.totalEpisodes || 0);
          const finishedAir = Boolean(bucket.meta?.finishedAir);
          let nextStatus = explicitStatus;

          if (totalEps > 0 && mergedWatched.size >= totalEps) {
            nextStatus = 1; // Watched
          } else if (mergedWatched.size > 0 || bucket.inProgressIds.size > 0) {
            if (explicitStatus === 0 || explicitStatus === 1) {
              nextStatus = finishedAir ? 3 : 2; // Catch-up (补番中) vs Following (追更中)
            }
          }

          if (nextStatus !== explicitStatus) {
            ops.push({
              contentType: 2,
              contentId: subjectId,
              refId: subjectId,
              customerId: storedCustomerId,
              statusType: 50,
              status: nextStatus,
              date: bucket.latestDate,
            });
          }
        }

        await manager.updateCustomerCollection(ops);
        console.log(`🔄 Synced ${events.length} episodes across ${touchedSubjects.size} subjects from ${provider.id}`);
      }

      await integrationModel.updateOne(
        { customerId: String(customerId), provider: provider.id },
        { $set: { lastPullAt: new Date(), lastError: null } }
      );

      return { provider: provider.id, importedEpisodes: events.length };
    },

    async pullAllConnected(customerId, { aksBearerToken } = {}) {
      const active = await getActiveIntegrations(customerId);
      const results = [];
      for (const integ of active) {
        try {
          const r = await this.pullFromProvider(customerId, integ.provider, { aksBearerToken });
          results.push(r);
        } catch (err) {
          results.push({ provider: integ.provider, error: err.message });
        }
      }
      await this.flushOutbox(customerId, { aksBearerToken });
      return results;
    },
  };
}

export default createSyncDispatcher();
