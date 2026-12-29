const TRAKT_API_BASE = 'https://api.trakt.tv';

function extractTmdbMapping(subject) {
  const refs = Array.isArray(subject?.externalRefs) ? subject.externalRefs : [];
  const tmdbRef = refs.find((r) => r && String(r.provider || '').toLowerCase() === 'tmdb' && r.externalId);
  if (!tmdbRef) return null;
  const tmdbId = Number.parseInt(String(tmdbRef.externalId), 10);
  if (!Number.isFinite(tmdbId)) return null;
  return {
    tmdbId,
    seasonNumber: tmdbRef.seasonNumber != null && Number.isFinite(Number(tmdbRef.seasonNumber)) ? Number(tmdbRef.seasonNumber) : 1,
    episodeOffset: tmdbRef.episodeOffset != null && Number.isFinite(Number(tmdbRef.episodeOffset)) ? Number(tmdbRef.episodeOffset) : 0,
  };
}

export function createTraktProvider({ fetchImpl = fetch } = {}) {
  return {
    id: 'trakt',
    displayName: 'Trakt',
    oauth: {
      authorizeUrl: 'https://trakt.tv/oauth/authorize',
      tokenUrl: `${TRAKT_API_BASE}/oauth/token`,
      revokeUrl: `${TRAKT_API_BASE}/oauth/revoke`,
      clientIdEnv: 'TRAKT_CLIENT_ID',
      clientSecretEnv: 'TRAKT_CLIENT_SECRET',
      scopes: [],
      usePkce: true,
      tokenAuthMethod: 'body',
      extraAuthorizeParams: {},
      extraHeaders(clientId) {
        return {
          'trakt-api-version': '2',
          'trakt-api-key': clientId,
        };
      },
    },
    capabilities: {
      externalIdProvider: 'tmdb',
      supportsEpisodeWatch: true,
      supportsSeasonStatus: true,
      supportsBidirectionalPull: true,
      supportsWebhooks: false,
    },

    async fetchProfile({ accessToken, clientId }) {
      const resp = await fetchImpl(`${TRAKT_API_BASE}/users/settings`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'trakt-api-version': '2',
          'trakt-api-key': clientId,
        },
      });
      if (!resp.ok) {
        throw new Error(`Trakt profile fetch failed (${resp.status})`);
      }
      const doc = await resp.json();
      const user = doc?.user || {};
      return {
        externalUserId: String(user.ids?.slug || user.username || ''),
        externalUsername: String(user.username || user.name || ''),
      };
    },

    async pushEpisodeProgress({ accessToken, clientId, aksClient, aksBearerToken }, event) {
      const subjResp = await aksClient.getSubject(event.aksSubjectId, { include: ['episodes'], refresh: 'snapshot', bearerToken: aksBearerToken });
      const subject = subjResp?.data;
      const mapping = extractTmdbMapping(subject);
      if (!mapping) {
        return { skipped: true, reason: 'NO_TMDB_MAPPING' };
      }

      let epNumber = event.episodeNumber;
      if (epNumber == null && event.aksEpisodeId && Array.isArray(subject?.episodes)) {
        const found = subject.episodes.find((e) => String(e.id) === String(event.aksEpisodeId));
        epNumber = found?.epNumber ?? found?.sort ?? null;
      }
      if (!Number.isFinite(Number(epNumber))) {
        return { skipped: true, reason: 'NO_EPISODE_NUMBER' };
      }

      const traktEpNumber = Number(epNumber) + mapping.episodeOffset;
      if (traktEpNumber <= 0) {
        return { skipped: true, reason: 'INVALID_MAPPED_EPISODE' };
      }

      const endpoint = event.watched ? `${TRAKT_API_BASE}/sync/history` : `${TRAKT_API_BASE}/sync/history/remove`;
      const epPayload = event.watched
        ? { number: traktEpNumber, watched_at: new Date(event.occurredAt || Date.now()).toISOString() }
        : { number: traktEpNumber };

      const resp = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'trakt-api-version': '2',
          'trakt-api-key': clientId,
        },
        body: JSON.stringify({
          shows: [
            {
              ids: { tmdb: mapping.tmdbId },
              seasons: [{ number: mapping.seasonNumber, episodes: [epPayload] }],
            },
          ],
        }),
      });
      if (!resp.ok) {
        throw new Error(`Trakt history sync failed (${resp.status})`);
      }
      return { synced: true, tmdbId: mapping.tmdbId, season: mapping.seasonNumber, episode: traktEpNumber };
    },

    async pushSeasonStatus({ accessToken, clientId, aksClient, aksBearerToken }, event) {
      // Only push watched history to Trakt when marking a whole season Watched (status === 1)
      if (event.watchStatus !== 1) {
        return { skipped: true, reason: 'NON_WATCHED_SEASON_STATUS' };
      }
      const subjResp = await aksClient.getSubject(event.aksSubjectId, { include: ['episodes'], refresh: 'snapshot', bearerToken: aksBearerToken });
      const subject = subjResp?.data;
      const mapping = extractTmdbMapping(subject);
      if (!mapping) {
        return { skipped: true, reason: 'NO_TMDB_MAPPING' };
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      const mainEps = (subject?.episodes || []).filter((e) => {
        const isMain = !e.episodeType || String(e.episodeType).toUpperCase() === 'MAIN' || e.type === 0;
        if (!isMain) return false;
        const air = e.airDate || e.airdate;
        return !air || String(air).slice(0, 10) <= todayIso;
      });
      const watchedAt = new Date(event.occurredAt || Date.now()).toISOString();
      const episodes = mainEps
        .map((e) => Number(e.epNumber ?? e.sort))
        .filter((n) => Number.isFinite(n) && n + mapping.episodeOffset > 0)
        .map((n) => ({ number: n + mapping.episodeOffset, watched_at: watchedAt }));

      if (episodes.length === 0) {
        return { skipped: true, reason: 'NO_EPISODES_TO_PUSH' };
      }

      const resp = await fetchImpl(`${TRAKT_API_BASE}/sync/history`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'trakt-api-version': '2',
          'trakt-api-key': clientId,
        },
        body: JSON.stringify({
          shows: [
            {
              ids: { tmdb: mapping.tmdbId },
              seasons: [{ number: mapping.seasonNumber, episodes }],
            },
          ],
        }),
      });
      if (!resp.ok) {
        throw new Error(`Trakt season sync failed (${resp.status})`);
      }
      return { synced: true, count: episodes.length };
    },

    async pullWatchedHistory({ accessToken, clientId, aksClient, aksBearerToken }) {
      const resp = await fetchImpl(`${TRAKT_API_BASE}/sync/watched/shows`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'trakt-api-version': '2',
          'trakt-api-key': clientId,
        },
      });
      if (!resp.ok) {
        throw new Error(`Trakt pull watched shows failed (${resp.status})`);
      }
      const traktShows = await resp.json();
      if (!Array.isArray(traktShows) || traktShows.length === 0) {
        return [];
      }

      const refs = traktShows
        .map((entry) => entry?.show?.ids?.tmdb)
        .filter((id) => Number.isFinite(Number(id)))
        .map((id) => ({ provider: 'tmdb', entityType: 'subject', externalId: String(id) }));

      if (refs.length === 0) return [];

      // Chunk external resolutions to stay well under AKS payload limits
      const resolvedItems = [];
      for (let i = 0; i < refs.length; i += 80) {
        const chunk = refs.slice(i, i + 80);
        const resolvedResp = await aksClient.resolveExternal(chunk, { bearerToken: aksBearerToken });
        const batch = resolvedResp?.data?.resolved || resolvedResp?.data?.items || [];
        resolvedItems.push(...batch);
      }

      const tmdbToAksIds = new Map();
      const seedAksIds = [];
      for (const item of resolvedItems) {
        if (!item?.aksId || !item?.input?.externalId) continue;
        const tId = String(item.input.externalId);
        if (!tmdbToAksIds.has(tId)) tmdbToAksIds.set(tId, new Set());
        tmdbToAksIds.get(tId).add(item.aksId);
        seedAksIds.push(item.aksId);
      }

      if (seedAksIds.length === 0) return [];

      // Expand works so one TMDB show spanning multiple AKS seasons (e.g. Oshi no Ko S1/S2/S3) resolves every season accurately
      const seedBatch = await aksClient.batchSubjects(seedAksIds, { include: ['episodes', 'work'], refresh: 'snapshot', bearerToken: aksBearerToken });
      const allSubjectsById = { ...(seedBatch?.data?.items || {}) };
      const workIds = [...new Set(Object.values(allSubjectsById).map((s) => s?.workId).filter(Boolean))];
      const siblingIdsToFetch = [];

      for (const workId of workIds) {
        try {
          const workResp = await aksClient.getWork(workId, { bearerToken: aksBearerToken });
          for (const member of workResp?.data?.members || []) {
            if (member.mediaType === 'ANIME' && member.subjectId && !allSubjectsById[member.subjectId]) {
              siblingIdsToFetch.push(member.subjectId);
            }
          }
        } catch {
          // Best-effort sibling expansion
        }
      }

      if (siblingIdsToFetch.length > 0) {
        const siblingBatch = await aksClient.batchSubjects(siblingIdsToFetch, { include: ['episodes'], refresh: 'snapshot', bearerToken: aksBearerToken });
        Object.assign(allSubjectsById, siblingBatch?.data?.items || {});
      }

      // Index every AKS subject by its TMDB ID for exact (season, episodeOffset) matching
      const candidatesByTmdb = new Map();
      for (const subj of Object.values(allSubjectsById)) {
        const mapping = extractTmdbMapping(subj);
        if (!mapping) continue;
        const key = String(mapping.tmdbId);
        if (!candidatesByTmdb.has(key)) candidatesByTmdb.set(key, []);
        candidatesByTmdb.get(key).push({ subject: subj, mapping });
      }

      const reconciledEvents = [];
      for (const entry of traktShows) {
        const tmdbId = entry?.show?.ids?.tmdb;
        if (!tmdbId) continue;
        const candidates = candidatesByTmdb.get(String(tmdbId)) || [];
        if (candidates.length === 0) continue;

        for (const traktSeason of entry.seasons || []) {
          const sNum = Number(traktSeason.number);
          for (const traktEp of traktSeason.episodes || []) {
            const eNum = Number(traktEp.number);
            const watchedAt = traktEp.last_watched_at || entry.last_watched_at || new Date().toISOString();

            // Match candidate subject whose (seasonNumber, episodeOffset) maps eNum onto a real MAIN episode
            for (const { subject, mapping } of candidates) {
              if (mapping.seasonNumber !== sNum) continue;
              const canonicalEpNum = eNum - mapping.episodeOffset;
              if (canonicalEpNum <= 0) continue;
              const matchedEp = (subject.episodes || []).find((ep) => {
                const isMain = !ep.episodeType || String(ep.episodeType).toUpperCase() === 'MAIN' || ep.type === 0;
                return isMain && Number(ep.epNumber ?? ep.sort) === canonicalEpNum;
              });
              if (matchedEp) {
                reconciledEvents.push({
                  aksSubjectId: subject.id,
                  aksEpisodeId: String(matchedEp.id),
                  episodeNumber: canonicalEpNum,
                  watched: true,
                  watchedAt,
                });
                break;
              }
            }
          }
        }
      }

      return reconciledEvents;
    },
  };
}

export default createTraktProvider;
