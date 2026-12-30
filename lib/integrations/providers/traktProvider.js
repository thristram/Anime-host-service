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
      const t0 = Date.now();
      const traktHeaders = {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'trakt-api-version': '2',
        'trakt-api-key': clientId,
      };

      // 1. Fetch watched shows (?extended=progress + pagination) AND in-progress playback episodes in parallel.
      const playbackPromise = fetchImpl(`${TRAKT_API_BASE}/sync/playback/episodes`, { headers: traktHeaders })
        .then(async (r) => (r.ok ? await r.json() : []))
        .catch(() => []);

      const traktShows = [];
      let page = 1;
      const MAX_SHOW_PAGES = 10;
      while (page <= MAX_SHOW_PAGES) {
        const url = `${TRAKT_API_BASE}/sync/watched/shows?extended=progress&page=${page}&limit=250`;
        const resp = await fetchImpl(url, { headers: traktHeaders });
        if (!resp.ok) {
          throw new Error(`Trakt pull watched shows failed (${resp.status})`);
        }
        const batch = await resp.json();
        if (!Array.isArray(batch) || batch.length === 0) break;
        traktShows.push(...batch);
        const pageCount = Number.parseInt(resp.headers?.get?.('x-pagination-page-count') || '1', 10);
        if (!Number.isFinite(pageCount) || page >= pageCount) break;
        page += 1;
      }

      const rawPlayback = await playbackPromise;
      const playbackItems = Array.isArray(rawPlayback) ? rawPlayback : [];

      if (traktShows.length === 0 && playbackItems.length === 0) {
        console.log(`🔄 Trakt pull: 0 watched shows & 0 playback items (${Date.now() - t0}ms)`);
        return [];
      }

      // 2. Fallback: if Trakt still omitted `seasons` on /sync/watched/shows, pull paginated
      //    /sync/history/episodes?limit=1000 and reconstruct per-show seasons/episodes directly.
      const hasAnySeasons = traktShows.some((s) => Array.isArray(s?.seasons) && s.seasons.length > 0);
      let effectiveShows = traktShows;
      let sourceEndpoint = 'watched/shows?extended=progress';

      if (traktShows.length > 0 && !hasAnySeasons) {
        sourceEndpoint = 'history/episodes';
        const showMap = new Map();
        let hPage = 1;
        const MAX_HIST_PAGES = 10;
        while (hPage <= MAX_HIST_PAGES) {
          const hUrl = `${TRAKT_API_BASE}/sync/history/episodes?page=${hPage}&limit=1000`;
          const hResp = await fetchImpl(hUrl, { headers: traktHeaders });
          if (!hResp.ok) {
            throw new Error(`Trakt pull episode history failed (${hResp.status})`);
          }
          const hBatch = await hResp.json();
          if (!Array.isArray(hBatch) || hBatch.length === 0) break;
          for (const row of hBatch) {
            const tmdbId = row?.show?.ids?.tmdb;
            const sNum = row?.episode?.season;
            const eNum = row?.episode?.number;
            if (!tmdbId || sNum == null || eNum == null) continue;
            const key = String(tmdbId);
            if (!showMap.has(key)) {
              showMap.set(key, {
                show: row.show,
                last_watched_at: row.watched_at,
                _seasonMap: new Map(),
              });
            }
            const entry = showMap.get(key);
            const sKey = Number(sNum);
            if (!entry._seasonMap.has(sKey)) {
              entry._seasonMap.set(sKey, new Map());
            }
            const epMap = entry._seasonMap.get(sKey);
            const eKey = Number(eNum);
            const prevAt = epMap.get(eKey)?.last_watched_at;
            if (!prevAt || (row.watched_at && row.watched_at > prevAt)) {
              epMap.set(eKey, { number: eKey, last_watched_at: row.watched_at });
            }
          }
          const totalPages = Number.parseInt(hResp.headers?.get?.('x-pagination-page-count') || '1', 10);
          if (!Number.isFinite(totalPages) || hPage >= totalPages) break;
          hPage += 1;
        }
        effectiveShows = [...showMap.values()].map((entry) => ({
          show: entry.show,
          last_watched_at: entry.last_watched_at,
          seasons: [...entry._seasonMap.entries()].map(([number, epMap]) => ({
            number,
            episodes: [...epMap.values()],
          })),
        }));
      }

      const uniqueTmdbIds = new Set();
      for (const entry of effectiveShows) {
        const id = entry?.show?.ids?.tmdb;
        if (Number.isFinite(Number(id))) uniqueTmdbIds.add(String(id));
      }
      for (const pb of playbackItems) {
        const id = pb?.show?.ids?.tmdb;
        if (Number.isFinite(Number(id))) uniqueTmdbIds.add(String(id));
      }
      const refs = [...uniqueTmdbIds].map((id) => ({ provider: 'tmdb', entityType: 'subject', externalId: id }));

      if (refs.length === 0) return [];

      // Chunk external resolutions in parallel to stay well under AKS payload limits and serverless timeout
      const resolveChunks = [];
      for (let i = 0; i < refs.length; i += 80) {
        resolveChunks.push(refs.slice(i, i + 80));
      }
      const resolvedBatches = await Promise.all(
        resolveChunks.map((chunk) => aksClient.resolveExternal(chunk, { bearerToken: aksBearerToken }))
      );
      const resolvedItems = resolvedBatches.flatMap((r) => r?.data?.resolved || r?.data?.items || []);

      const tmdbToAksIds = new Map();
      const seedAksIds = [];
      for (const item of resolvedItems) {
        const aksId = item?.aksId || item?.subjectId;
        const extId = item?.input?.externalId ?? item?.externalId;
        if (!aksId || !extId) continue;
        const tId = String(extId);
        if (!tmdbToAksIds.has(tId)) tmdbToAksIds.set(tId, new Set());
        tmdbToAksIds.get(tId).add(aksId);
        seedAksIds.push(aksId);
      }

      if (seedAksIds.length === 0) {
        console.log(`🔄 Trakt pull (${sourceEndpoint}): ${effectiveShows.length} shows, 0 matched in AKS (${Date.now() - t0}ms)`);
        return [];
      }

      // Expand works so one TMDB show spanning multiple AKS seasons (e.g. Oshi no Ko S1/S2/S3) resolves every season accurately
      const seedBatch = await aksClient.batchSubjects(seedAksIds, { include: ['episodes', 'work'], refresh: 'snapshot', bearerToken: aksBearerToken });
      const allSubjectsById = { ...(seedBatch?.data?.items || {}) };
      const workIds = [...new Set(Object.values(allSubjectsById).map((s) => s?.workId).filter(Boolean))];
      const siblingIdsToFetch = [];

      // Bounded parallel work expansion (8 at a time instead of serial N+1 HTTP waterfall)
      const WORK_CONCURRENCY = 8;
      for (let i = 0; i < workIds.length; i += WORK_CONCURRENCY) {
        const slice = workIds.slice(i, i + WORK_CONCURRENCY);
        const workResults = await Promise.all(
          slice.map((workId) =>
            aksClient.getWork(workId, { bearerToken: aksBearerToken }).catch(() => null)
          )
        );
        for (const workResp of workResults) {
          for (const member of workResp?.data?.members || []) {
            if (member.mediaType === 'ANIME' && member.subjectId && !allSubjectsById[member.subjectId]) {
              siblingIdsToFetch.push(member.subjectId);
            }
          }
        }
      }

      if (siblingIdsToFetch.length > 0) {
        const siblingBatch = await aksClient.batchSubjects(siblingIdsToFetch, { include: ['episodes'], refresh: 'snapshot', bearerToken: aksBearerToken });
        Object.assign(allSubjectsById, siblingBatch?.data?.items || {});
      }

      // Index every AKS subject by its TMDB ID for exact (season, episodeOffset) matching
      const candidatesByTmdb = new Map();
      const addCandidate = (tmdbKey, subject, mapping) => {
        if (!candidatesByTmdb.has(tmdbKey)) candidatesByTmdb.set(tmdbKey, []);
        const list = candidatesByTmdb.get(tmdbKey);
        if (!list.some((c) => c.subject.id === subject.id)) {
          list.push({ subject, mapping });
        }
      };

      for (const subj of Object.values(allSubjectsById)) {
        const mapping = extractTmdbMapping(subj);
        if (!mapping) continue;
        addCandidate(String(mapping.tmdbId), subj, mapping);
      }

      // Fallback: if resolveExternal matched a seed subject whose externalRefs lacked an explicit tmdb entry,
      // still register it under its resolved TMDB ID with default season 1 / offset 0.
      for (const [tId, aksIdSet] of tmdbToAksIds.entries()) {
        for (const aksId of aksIdSet) {
          const subj = allSubjectsById[aksId];
          if (!subj) continue;
          const tmdbNum = Number.parseInt(tId, 10);
          if (!Number.isFinite(tmdbNum)) continue;
          addCandidate(tId, subj, { tmdbId: tmdbNum, seasonNumber: 1, episodeOffset: 0 });
        }
      }

      function matchTraktEpisodeToAks(candidates, sNum, eNum) {
        let hadSeasonMatch = false;
        // Pass 1: exact match on (seasonNumber, eNum - episodeOffset === epNumber || sort)
        for (const { subject, mapping } of candidates) {
          if (mapping.seasonNumber !== sNum) continue;
          hadSeasonMatch = true;
          const canonicalEpNum = eNum - mapping.episodeOffset;
          if (canonicalEpNum <= 0) continue;
          const mainEps = (subject.episodes || []).filter(
            (ep) => !ep.episodeType || String(ep.episodeType).toUpperCase() === 'MAIN' || ep.type === 0
          );
          const matchedEp = mainEps.find((ep) => Number(ep.epNumber ?? ep.sort) === canonicalEpNum);
          if (matchedEp) {
            return { subject, matchedEp, canonicalEpNum, hadSeasonMatch };
          }
        }
        // Pass 2: ordinal fallback for Season 2+ subjects whose Bangumi `sort` continues from previous season (e.g. 13..24)
        if (sNum > 1) {
          for (const { subject, mapping } of candidates) {
            if (mapping.seasonNumber !== sNum || mapping.episodeOffset !== 0) continue;
            const mainEps = (subject.episodes || [])
              .filter((ep) => !ep.episodeType || String(ep.episodeType).toUpperCase() === 'MAIN' || ep.type === 0)
              .sort((a, b) => Number(a.epNumber ?? a.sort ?? 0) - Number(b.epNumber ?? b.sort ?? 0));
            const firstSort = Number(mainEps[0]?.epNumber ?? mainEps[0]?.sort ?? 0);
            if (firstSort > 1 && eNum >= 1 && eNum <= mainEps.length) {
              return { subject, matchedEp: mainEps[eNum - 1], canonicalEpNum: eNum, hadSeasonMatch: true };
            }
          }
        }
        return { subject: null, matchedEp: null, canonicalEpNum: null, hadSeasonMatch };
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      function buildSubjectMeta(subj) {
        const mainEps = (subj.episodes || []).filter(
          (ep) => !ep.episodeType || String(ep.episodeType).toUpperCase() === 'MAIN' || ep.type === 0
        );
        const totalEpisodes = Number(subj.totalEpisodes || mainEps.length || 0);
        const airedCount = mainEps.filter((ep) => {
          const air = String(ep.airDate || ep.airdate || '').slice(0, 10);
          return air && air <= todayIso;
        }).length;
        const airStr = String(subj.airDate || '').slice(0, 10);
        const isFinished =
          subj.broadcast?.isOngoing === false &&
          (!airStr || airStr <= todayIso) &&
          (totalEpisodes === 0 || airedCount >= totalEpisodes);
        return {
          totalEpisodes,
          airedEpisodes: totalEpisodes > 0 ? Math.min(airedCount, totalEpisodes) : airedCount,
          finishedAir: isFinished,
        };
      }

      const reconciledEvents = [];
      const watchedEpisodeKeys = new Set();
      let totalTraktEps = 0;
      let missNoCand = 0;
      let missSeason = 0;
      let missEp = 0;
      let playbackMatched = 0;

      for (const entry of effectiveShows) {
        const tmdbId = entry?.show?.ids?.tmdb;
        if (!tmdbId) continue;
        const candidates = candidatesByTmdb.get(String(tmdbId)) || [];
        if (candidates.length === 0) {
          missNoCand += 1;
          continue;
        }

        for (const traktSeason of entry.seasons || []) {
          const sNum = Number(traktSeason.number);
          for (const traktEp of traktSeason.episodes || []) {
            totalTraktEps += 1;
            const eNum = Number(traktEp.number);
            const watchedAt = traktEp.last_watched_at || entry.last_watched_at || new Date().toISOString();

            const { subject, matchedEp, canonicalEpNum, hadSeasonMatch } = matchTraktEpisodeToAks(candidates, sNum, eNum);
            if (subject && matchedEp) {
              const epKey = `${subject.id}:${String(matchedEp.id)}`;
              watchedEpisodeKeys.add(epKey);
              reconciledEvents.push({
                aksSubjectId: subject.id,
                aksEpisodeId: String(matchedEp.id),
                episodeNumber: canonicalEpNum,
                watched: true,
                progress: 100,
                watchedAt,
                subjectMeta: buildSubjectMeta(subject),
              });
            } else if (hadSeasonMatch) {
              missEp += 1;
            } else {
              missSeason += 1;
            }
          }
        }
      }

      // 3. Reconcile in-progress / paused playback episodes (0 < progress < 100) without overriding fully-watched episodes
      for (const pb of playbackItems) {
        const tmdbId = pb?.show?.ids?.tmdb;
        const sNum = pb?.episode?.season;
        const eNum = pb?.episode?.number;
        const rawProgress = Number(pb?.progress);
        if (!tmdbId || sNum == null || eNum == null || !Number.isFinite(rawProgress) || rawProgress <= 0) continue;
        const candidates = candidatesByTmdb.get(String(tmdbId)) || [];
        if (candidates.length === 0) continue;

        const { subject, matchedEp, canonicalEpNum } = matchTraktEpisodeToAks(candidates, Number(sNum), Number(eNum));
        if (!subject || !matchedEp) continue;
        const epKey = `${subject.id}:${String(matchedEp.id)}`;
        if (watchedEpisodeKeys.has(epKey)) continue;

        const pct = Math.min(99, Math.max(1, Math.round(rawProgress * 10) / 10));
        playbackMatched += 1;
        reconciledEvents.push({
          aksSubjectId: subject.id,
          aksEpisodeId: String(matchedEp.id),
          episodeNumber: canonicalEpNum,
          watched: false,
          progress: pct,
          watchedAt: pb.paused_at || new Date().toISOString(),
          subjectMeta: buildSubjectMeta(subject),
        });
      }

      console.log(
        `🔄 Trakt pull stats (${sourceEndpoint}): shows=${effectiveShows.length} seeds=${seedAksIds.length} works=${workIds.length} siblings=${siblingIdsToFetch.length} indexedTmdb=${candidatesByTmdb.size} traktEps=${totalTraktEps} matched=${reconciledEvents.length} (playback=${playbackMatched}) miss={noCand:${missNoCand},season:${missSeason},ep:${missEp}} in ${Date.now() - t0}ms`
      );
      return reconciledEvents;
    },
  };
}

export default createTraktProvider;
