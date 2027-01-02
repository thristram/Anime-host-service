import express from 'express';
import aksDefaultClient from '../lib/aks/aksClient.js';
import AnimePreferenceManager from '../lib/data_manager/AnimePreferenceManager.js';
import CustomerCollectionManager, { normalizeStoredCustomerId } from '../lib/data_manager/CustomerCollectionManager.js';

const SEASON_KEYS = ['winter', 'spring', 'summer', 'fall'];
const SEASON_TO_AKS_MONTH = {
  winter: '01',
  spring: '04',
  summer: '07',
  fall: '10',
};
const SORT_TO_AKS = {
  rank: 'RANK_ASC',
  popularity: 'RANK_ASC',
  score: 'SCORE_DESC',
  rating: 'SCORE_DESC',
  airdate: 'AIR_DATE_DESC',
  releasedate: 'AIR_DATE_DESC',
};
const MIN_YEAR = 2010;

function toAksSeasonCode(year, seasonKey) {
  const mm = SEASON_TO_AKS_MONTH[seasonKey] || '01';
  return `${year}-${mm}`;
}

export function resolveDefaultSeason(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const quarterIdx = month <= 3 ? 0 : month <= 6 ? 1 : month <= 9 ? 2 : 3;
  const quarterEndMonth = (quarterIdx + 1) * 3;
  const endOfSeason = new Date(Date.UTC(year, quarterEndMonth, 0, 23, 59, 59));
  const daysLeft = (endOfSeason.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  if (daysLeft <= 30) {
    const nextIdx = (quarterIdx + 1) % 4;
    const nextYear = quarterIdx === 3 ? year + 1 : year;
    return { year: nextYear, season: SEASON_KEYS[nextIdx], id: `${nextYear}-${SEASON_KEYS[nextIdx]}` };
  }
  return { year, season: SEASON_KEYS[quarterIdx], id: `${year}-${SEASON_KEYS[quarterIdx]}` };
}

function normalizeHttpsUrl(url) {
  const s = String(url || '').trim();
  if (!s) return null;
  if (s.startsWith('http://')) return `https://${s.slice(7)}`;
  return s;
}

function normalizeBangumiCoverTier(url, size) {
  const httpsUrl = normalizeHttpsUrl(url);
  if (!httpsUrl) return null;
  // Bangumi legacy `/pic/cover/c/` is only 150px wide (9KB) and looks very blurry on Retina cards.
  // Normalize `lain.bgm.tv` cover paths to explicit width tiers:
  // - `common` -> `r/400/pic/cover/l/...` (400px, ~40KB, compact list strips)
  // - `medium` -> `r/800/pic/cover/l/...` (800px, ~135KB, crisp schedule & detail cards, 1 tier below original `large`)
  // - `large`  -> `r/800/pic/cover/l/...` (800px; or original when needed)
  const bgmMatch = httpsUrl.match(/^https:\/\/lain\.bgm\.tv\/(?:r\/\d+\/)?pic\/cover\/[lcmsg]\/(.+)$/i);
  if (bgmMatch) {
    const relPath = bgmMatch[1];
    const width = size === 'common' ? 400 : 800;
    return `https://lain.bgm.tv/r/${width}/pic/cover/l/${relPath}`;
  }
  return httpsUrl;
}

function resolveCoverUrl(images, externalRefs, { size = 'common' } = {}) {
  if (typeof images === 'string' && images) return normalizeBangumiCoverTier(images, size);
  if (images && typeof images === 'object') {
    const ordered = size === 'large'
      ? [images.large, images.medium, images.common, images.small]
      : size === 'medium'
        ? [images.medium, images.large, images.common, images.small]
        : [images.common, images.medium, images.large, images.small];
    const url = ordered.find((u) => typeof u === 'string' && u.trim().length > 0);
    if (url) return normalizeBangumiCoverTier(url, size);
  }
  const bgmRef = (externalRefs || []).find(
    (ref) =>
      ref &&
      String(ref.provider || '').toLowerCase() === 'bangumi' &&
      (!ref.entityType || String(ref.entityType).toLowerCase() === 'subject') &&
      ref.externalId
  );
  if (bgmRef) {
    // `common` = 400px (~40KB) for compact list strips; `medium` = 800px (~135KB, one tier below original `large`) for Schedule & Detail
    const bgmType = size === 'common' ? 'common' : 'medium';
    return `https://api.bgm.tv/v0/subjects/${encodeURIComponent(String(bgmRef.externalId))}/image?type=${bgmType}`;
  }
  return null;
}

function computeEpisodeAiredMap(episodes, { subject = null, now = new Date() } = {}) {
  const airedMap = new Map();
  if (!Array.isArray(episodes) || episodes.length === 0) return airedMap;
  const todayIso = now.toISOString().slice(0, 10);
  const main = episodes
    .filter((ep) => !ep.episodeType || String(ep.episodeType).toUpperCase() === 'MAIN' || ep.type === 0)
    .slice()
    .sort((a, b) => Number(a.epNumber ?? a.sort ?? 0) - Number(b.epNumber ?? b.sort ?? 0));

  // Determine whether the season as a whole has clearly finished airing even if some episodes lack airDate
  const subjectAir = String(subject?.airDate || '').slice(0, 10);
  const subjectStarted = Boolean(subjectAir && /^\d{4}-\d{2}-\d{2}$/.test(subjectAir) && subjectAir <= todayIso);
  let subjectOldEnoughFinished = false;
  if (subjectStarted && subject?.broadcast?.isOngoing !== true) {
    const startMs = Date.parse(`${subjectAir}T00:00:00Z`);
    if (Number.isFinite(startMs) && (now.getTime() - startMs) > 180 * 86400 * 1000) {
      subjectOldEnoughFinished = true;
    }
  }
  const seasonMarkedFinished = (subject?.broadcast?.isOngoing === false && subjectStarted) || subjectOldEnoughFinished;

  // Find the highest index with an explicit airDate <= today so earlier sparse-date episodes are treated as aired
  let lastExplicitlyAiredIdx = -1;
  main.forEach((ep, idx) => {
    const airStr = String(ep.airDate || ep.airdate || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(airStr) && airStr <= todayIso) {
      lastExplicitlyAiredIdx = idx;
    }
  });

  main.forEach((ep, idx) => {
    const epId = String(ep.id);
    const airStr = String(ep.airDate || ep.airdate || '').slice(0, 10);
    let isAired = false;
    if (/^\d{4}-\d{2}-\d{2}$/.test(airStr)) {
      isAired = airStr <= todayIso;
    } else if (seasonMarkedFinished || idx < lastExplicitlyAiredIdx) {
      isAired = true;
    }
    airedMap.set(epId, isAired);
  });

  return airedMap;
}

function computeAiredEpisodes(episodes, now = new Date(), subject = null) {
  const airedMap = computeEpisodeAiredMap(episodes, { subject, now });
  let count = 0;
  for (const v of airedMap.values()) {
    if (v) count += 1;
  }
  return count;
}

function deriveWeekday(subject) {
  const w = subject?.broadcast?.broadcastWeekday;
  if (Number.isInteger(w) && w >= 1 && w <= 7) return w;
  if (subject?.airDate) {
    const d = new Date(`${String(subject.airDate).slice(0, 10)}T00:00:00Z`);
    if (!Number.isNaN(d.valueOf())) {
      const day = d.getUTCDay();
      return day === 0 ? 7 : day;
    }
  }
  return 1;
}

function deriveSeasonGroup(airDate, debutSeason = null) {
  // Prefer AKS's cutoff-aware debutSeason (e.g. 2026-12-31 -> debutSeason "2027-01" -> "2027 · 冬季")
  const seasonSource = String(debutSeason || '').trim();
  const ds = seasonSource.match(/^(\d{4})-(\d{2})$/);
  if (ds) {
    const y = ds[1];
    const month = Number(ds[2]);
    const label = month <= 3 ? '冬季' : month <= 6 ? '春季' : month <= 9 ? '夏季' : '秋季';
    return `${y} · ${label}`;
  }
  if (!airDate) return '未知季度';
  const m = String(airDate).match(/^(\d{4})-(\d{2})/);
  if (m) {
    const y = m[1];
    const month = Number(m[2]);
    const label = month <= 3 ? '冬季' : month <= 6 ? '春季' : month <= 9 ? '夏季' : '秋季';
    return `${y} · ${label}`;
  }
  const yOnly = String(airDate).match(/^(\d{4})$/);
  if (yOnly) return `${yOnly[1]} 年`;
  return '未知季度';
}

function computeNextEpisodeSchedule(subject, episodes = [], { airStatus = 'airing', now = new Date() } = {}) {
  if (airStatus === 'finished') {
    return { nextEpisodeAirDate: null, nextEpisodeNumber: null };
  }
  if (airStatus === 'upcoming') {
    return { nextEpisodeAirDate: subject?.airDate || null, nextEpisodeNumber: 1 };
  }
  const todayIso = now.toISOString().slice(0, 10);
  const main = Array.isArray(episodes)
    ? episodes
        .filter((e) => !e.episodeType || String(e.episodeType).toUpperCase() === 'MAIN' || e.type === 0)
        .slice()
        .sort((a, b) => Number(a.epNumber ?? a.sort ?? 0) - Number(b.epNumber ?? b.sort ?? 0))
    : [];
  const nextEp = main.find((e) => {
    const airStr = String(e.airDate || e.airdate || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(airStr) && airStr >= todayIso;
  });
  if (nextEp) {
    return {
      nextEpisodeAirDate: String(nextEp.airDate || nextEp.airdate).slice(0, 10),
      nextEpisodeNumber: Number(nextEp.epNumber ?? nextEp.sort ?? 0) || null,
    };
  }
  // Fallback for airing shows without future episode dates entered yet: next occurrence of broadcastWeekday
  const wd = deriveWeekday(subject);
  if (wd >= 1 && wd <= 7) {
    const todayDay = now.getUTCDay();
    const todayIsoWd = todayDay === 0 ? 7 : todayDay;
    const delta = (wd - todayIsoWd + 7) % 7;
    const nextDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + delta));
    return {
      nextEpisodeAirDate: nextDate.toISOString().slice(0, 10),
      nextEpisodeNumber: null,
    };
  }
  return { nextEpisodeAirDate: null, nextEpisodeNumber: null };
}

export function deriveUnifiedWatchStatus({
  explicitStatus = 0,
  watchedCount = 0,
  inProgressCount = 0,
  totalEpisodes = 0,
  airStatus = 'airing',
} = {}) {
  const status = typeof explicitStatus === 'number' ? explicitStatus : 0;
  // Always honor explicit Dropped (-1)
  if (status === -1) return -1;
  // All episodes watched -> Completed (1)
  if (totalEpisodes > 0 && watchedCount >= totalEpisodes) {
    return 1;
  }
  // Has watched or half-watched episodes while still marked Not Watched (0) -> auto-promote
  if (watchedCount > 0 || inProgressCount > 0) {
    if (status === 0) {
      return airStatus === 'finished' ? 3 : 2;
    }
  }
  return status;
}

function summarizeUserProgress(colItem, episodes = []) {
  const epMap = colItem?.ep || {};
  const watchedEpisodeIds = [];
  const inProgressEpisodeIds = [];
  const downloadMap = {};
  for (const [epId, state] of Object.entries(epMap)) {
    if (state?.watched) watchedEpisodeIds.push(epId);
    else if (Number(state?.progress || 0) > 0) inProgressEpisodeIds.push(epId);
    if (state?.status !== undefined && state?.status !== null) {
      downloadMap[epId] = state.status;
    }
  }
  const mainEpisodes = Array.isArray(episodes)
    ? episodes.filter((e) => !e.episodeType || String(e.episodeType).toUpperCase() === 'MAIN' || e.type === 0)
    : [];
  const mainIdSet = new Set(mainEpisodes.map((e) => String(e.id)));
  const watchedCount = mainIdSet.size > 0
    ? watchedEpisodeIds.filter((id) => mainIdSet.has(id)).length
    : watchedEpisodeIds.length;
  const inProgressCount = mainIdSet.size > 0
    ? inProgressEpisodeIds.filter((id) => mainIdSet.has(id)).length
    : inProgressEpisodeIds.length;

  return {
    collected: Boolean(colItem?.collected),
    interested: Boolean(colItem?.interested),
    watchStatus: typeof colItem?.watchStatus === 'number' ? colItem.watchStatus : 0,
    watchedCount,
    inProgressCount,
    watchedEpisodeIds,
    downloadMap,
    lastUpdate: colItem?.lastUpdate || null,
    lastWatchedAt: colItem?.lastWatchedAt || null,
  };
}

function isYearOnlyPlaceholder(subject, episodes = [], now = new Date()) {
  const air = String(subject?.airDate || '').trim();
  if (/^\d{4}$/.test(air)) return true;
  if (!/^\d{4}-01-01$/.test(air)) return false;
  const totalEps = Number(subject?.totalEpisodes || 0);
  const hasBroadcastTime = Boolean(subject?.broadcast?.broadcastTime);
  const hasExplicitJanEpisode = Array.isArray(episodes) && episodes.some((ep) => {
    const epAir = String(ep?.airDate || ep?.airdate || '').slice(0, 10);
    return epAir.startsWith(air.slice(0, 7));
  });
  if (hasBroadcastTime || hasExplicitJanEpisode) return false;
  const todayIso = now.toISOString().slice(0, 10);
  // Announced year-only anime (e.g. "2027" normalized to "2027-01-01") with 0 episodes and no broadcast time
  return totalEps === 0 && (air > todayIso || episodes.length === 0);
}

function deriveAirStatus(subject, { totalEpisodes, mainEpisodeCount = 0, airedEpisodes, now = new Date() }) {
  // 1. Trust AKS authoritative broadcast.airStatus as source of truth whenever provided.
  const aksStatus = String(subject?.broadcast?.airStatus || '').toUpperCase();
  if (aksStatus === 'UPCOMING') return 'upcoming';
  if (aksStatus === 'FINISHED') return 'finished';
  if (aksStatus === 'AIRING') return 'airing';

  // 2. Fallback heuristic (for mocks or legacy AKS snapshots without airStatus).
  const todayIso = now.toISOString().slice(0, 10);
  const rawAir = String(subject?.airDate || '').trim();
  const air = rawAir.slice(0, 10);
  if (/^\d{4}$/.test(rawAir)) {
    const yr = Number(rawAir);
    if (yr > now.getUTCFullYear() || (yr === now.getUTCFullYear() && totalEpisodes === 0 && airedEpisodes === 0)) {
      return 'upcoming';
    }
  } else if (/^\d{4}-\d{2}$/.test(rawAir)) {
    if (rawAir > todayIso.slice(0, 7)) return 'upcoming';
  } else if (air && air > todayIso) {
    return 'upcoming';
  }

  const formatUpper = String(subject?.format || '').toUpperCase();
  const isSingleRelease = formatUpper === 'MOVIE' || formatUpper === 'OVA' || formatUpper === 'MUSIC_VIDEO';
  if (isSingleRelease && air && air <= todayIso) return 'finished';

  if (totalEpisodes === 0 && airedEpisodes === 0 && subject?.broadcast?.isOngoing === false) {
    return air && air >= todayIso.slice(0, 4) ? 'upcoming' : 'finished';
  }
  if (subject?.broadcast?.isOngoing === true && !isSingleRelease) return 'airing';

  // Respect broadcast.endDate in the past so SP-inflated totalEpisodes never marks finished anime as airing.
  const endDate = String(subject?.broadcast?.endDate || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate < todayIso) {
    return 'finished';
  }

  const effectiveTarget = mainEpisodeCount > 0 && endDate && endDate < todayIso
    ? mainEpisodeCount
    : totalEpisodes;
  if (effectiveTarget > 0 && airedEpisodes < effectiveTarget) return 'airing';
  return 'finished';
}

function shapeCard(
  subject,
  colItem,
  { episodes = [], now = new Date(), coverSize = 'common', isContinuing = false } = {}
) {
  const progress = summarizeUserProgress(colItem, episodes);
  const mainEpisodes = Array.isArray(episodes)
    ? episodes.filter((e) => !e.episodeType || String(e.episodeType).toUpperCase() === 'MAIN' || e.type === 0)
    : [];
  const mainEpisodeCount = Number(subject.mainEpisodeCount || mainEpisodes.length || 0);
  const rawTotalEpisodes = Number(subject.totalEpisodes || mainEpisodeCount || 0);
  const rawAiredEpisodes = subject.airedEpisodeCount ?? computeAiredEpisodes(episodes, now, subject);
  const airStatus = deriveAirStatus(subject, {
    totalEpisodes: rawTotalEpisodes,
    mainEpisodeCount,
    airedEpisodes: rawAiredEpisodes,
    now,
  });
  // For finished anime, prefer authoritative MAIN episode count so Bangumi SP/OVA-inflated
  // `totalEpisodes` (e.g. 11 MAIN + 1 OVA = 12, or 13 MAIN + 8 SP = 21) never prevents 100% progress.
  const totalEpisodes = airStatus === 'finished' && mainEpisodeCount > 0
    ? mainEpisodeCount
    : Math.max(rawTotalEpisodes, mainEpisodeCount);
  const airedEpisodes = airStatus === 'finished' && totalEpisodes > 0
    ? totalEpisodes
    : (totalEpisodes > 0 ? Math.min(rawAiredEpisodes, totalEpisodes) : rawAiredEpisodes);
  const isLongRunning = Boolean(
    subject?.broadcast?.runType === 'LONG_RUNNING' || subject?.broadcast?.isOngoing === true
  );
  const continuingFlag = Boolean(isContinuing && !isLongRunning);
  const { nextEpisodeAirDate, nextEpisodeNumber } = computeNextEpisodeSchedule(subject, episodes, {
    airStatus,
    now,
  });
  const displayTitle = subject.names?.zh || subject.names?.en || subject.names?.original || 'Unknown';
  const studioEdge = Array.isArray(subject.staff)
    ? subject.staff.find((s) => /动画制作|animation production|animation work|studio|anime_production/i.test(String(s.roleLabel || s.roleCode || s.role || s.position || '')))
    : null;
  const seasonGroup = isLongRunning
    ? '长篇连载'
    : continuingFlag
      ? '跨季续播'
      : deriveSeasonGroup(subject.airDate, subject?.broadcast?.debutSeason);

  return {
    id: subject.id,
    workId: subject.workId || null,
    title: displayTitle,
    originalTitle: subject.names?.original || '',
    format: subject.format || 'TV',
    originCountry: String(subject?.broadcast?.originCountry || 'UNKNOWN').toUpperCase(),
    airDate: subject.airDate || null,
    seasonGroup,
    isContinuing: continuingFlag,
    isLongRunning,
    nextEpisodeAirDate,
    nextEpisodeNumber,
    weekday: deriveWeekday(subject),
    coverUrl: resolveCoverUrl(subject.images, subject.externalRefs, { size: coverSize }),
    score: subject.score ?? null,
    rank: subject.rank ?? null,
    studio: studioEdge?.person?.names?.zh || studioEdge?.person?.names?.en || studioEdge?.person?.names?.original || studioEdge?.name || '',
    totalEpisodes,
    airedEpisodes,
    airStatus,
    finishedAir: airStatus === 'finished',
    collected: progress.collected,
    interested: progress.interested,
    watchStatus: deriveUnifiedWatchStatus({
      explicitStatus: progress.watchStatus,
      watchedCount: progress.watchedCount,
      inProgressCount: progress.inProgressCount,
      totalEpisodes,
      airStatus,
    }),
    watchedCount: progress.watchedCount,
    lastUpdate: progress.lastUpdate,
    lastWatchedAt: progress.lastWatchedAt,
  };
}

function isValidHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

const PUBLIC_EXTERNAL_SITES = [
  {
    site: 'bangumi',
    label: 'Bangumi',
    fallbackUrl: (id) => `https://bgm.tv/subject/${encodeURIComponent(id)}`,
  },
  {
    site: 'tmdb',
    label: 'TMDB',
    fallbackUrl: (id, entityType) => {
      const kind = String(entityType || '').toLowerCase() === 'movie' ? 'movie' : 'tv';
      return `https://www.themoviedb.org/${kind}/${encodeURIComponent(id)}`;
    },
  },
  {
    site: 'anilist',
    label: 'AniList',
    fallbackUrl: (id) => `https://anilist.co/anime/${encodeURIComponent(id)}`,
  },
  {
    site: 'mal',
    label: 'MyAnimeList',
    fallbackUrl: (id) => `https://myanimelist.net/anime/${encodeURIComponent(id)}`,
  },
  {
    site: 'anidb',
    label: 'AniDB',
    fallbackUrl: (id) => `https://anidb.net/anime/${encodeURIComponent(id)}`,
  },
];

const ADMIN_EXTERNAL_SITES = [
  {
    site: 'mikanani',
    label: '蜜柑计划',
    fallbackUrl: (id) => `https://mikanani.me/Home/Bangumi/${encodeURIComponent(id)}`,
  },
];

function externalRefRank(status) {
  switch (String(status || '').toUpperCase()) {
    case 'MANUAL_PINNED': return 3;
    case 'AUTO_VERIFIED': return 2;
    case 'CANDIDATE': return 1;
    default: return 1;
  }
}

export function buildExternalLinks(subject, { isAdmin = false } = {}) {
  const refs = Array.isArray(subject?.externalRefs) ? subject.externalRefs : [];
  const allowedSites = isAdmin
    ? [...PUBLIC_EXTERNAL_SITES, ...ADMIN_EXTERNAL_SITES]
    : PUBLIC_EXTERNAL_SITES;
  const bestBySite = new Map();

  for (const ref of refs) {
    if (!ref || String(ref.mappingStatus || '').toUpperCase() === 'REJECTED') continue;
    const provider = String(ref.provider || '').trim().toLowerCase();
    const spec = allowedSites.find((s) => s.site === provider);
    if (!spec) continue;

    const extId = String(ref.externalId || '').trim();
    const candidateUrl = isValidHttpUrl(ref.url)
      ? String(ref.url).trim()
      : (extId ? spec.fallbackUrl(extId, ref.entityType) : '');
    if (!isValidHttpUrl(candidateUrl)) continue;

    const rank = externalRefRank(ref.mappingStatus);
    const prev = bestBySite.get(spec.site);
    if (!prev || rank > prev.rank) {
      bestBySite.set(spec.site, {
        site: spec.site,
        label: spec.label,
        url: candidateUrl,
        rank,
      });
    }
  }

  const out = [];
  for (const spec of allowedSites) {
    const hit = bestBySite.get(spec.site);
    if (hit) {
      out.push({ site: hit.site, label: hit.label, url: hit.url });
    }
  }

  const official = String(subject?.officialWebsite || '').trim();
  if (isValidHttpUrl(official)) {
    out.push({ site: 'official', label: '官网', url: official });
  }

  return out;
}

export function createAppRouter({
  aksClient = aksDefaultClient,
  collectionManagerFactory = () => new CustomerCollectionManager(),
  preferenceManagerFactory = () => new AnimePreferenceManager(),
  syncDispatcher = null,
  nowProvider = () => new Date(),
} = {}) {
  const router = express.Router();

  function resolveCustomerId(req) {
    return String(req.customerId || req.headers['customer-id'] || '').trim();
  }

  function resolveBearerToken(req) {
    const authHeader = String(req.headers.authorization || '');
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : '';
  }

  function isAdminCaller(req) {
    return Boolean(req.auth?.isAdmin);
  }

  // GET /api/app/schedule?year=2027&season=winter
  router.get('/schedule', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const now = nowProvider();
      const defaultSeason = resolveDefaultSeason(now);
      const maxYear = now.getUTCFullYear() + 1;

      const requestedYear = req.query.year ? Number.parseInt(String(req.query.year), 10) : defaultSeason.year;
      const requestedSeason = req.query.season ? String(req.query.season).toLowerCase().trim() : defaultSeason.season;

      if (!Number.isInteger(requestedYear) || requestedYear < MIN_YEAR || requestedYear > maxYear) {
        return res.status(400).json({
          success: false,
          message: `year must be between ${MIN_YEAR} and ${maxYear}`,
        });
      }
      if (!SEASON_KEYS.includes(requestedSeason)) {
        return res.status(400).json({
          success: false,
          message: `season must be one of: ${SEASON_KEYS.join(', ')}`,
        });
      }

      const t0 = Date.now();
      const seasonCode = `${requestedYear}-${requestedSeason}`;
      const aksSeasonCode = toAksSeasonCode(requestedYear, requestedSeason);
      const sortParam = String(req.query.sortBy || 'rank').toLowerCase().trim();
      const aksSortBy = SORT_TO_AKS[sortParam] || 'RANK_ASC';
      const bearerToken = resolveBearerToken(req);
      const manager = collectionManagerFactory();
      const loadWatchCollection = typeof manager.getCustomerWatchCollection === 'function'
        ? () => manager.getCustomerWatchCollection(customerId)
        : () => manager.getCustomerAnimeCollection(customerId);

      let schedMs = 0;
      let dbMs = 0;
      const [schedResp, colMap] = await Promise.all([
        (async () => {
          const s0 = Date.now();
          const r = await aksClient.getSchedule(
            {
              seasons: [aksSeasonCode],
              formats: ['TV', 'WEB', 'MOVIE', 'OVA'],
              originCountries: ['ALL'],
              includeLongRunning: true,
              groupBy: 'WEEKDAY',
              sortBy: aksSortBy,
              includeNsfw: false,
              limit: 500,
            },
            { bearerToken }
          );
          schedMs = Date.now() - s0;
          return r;
        })(),
        (async () => {
          const d0 = Date.now();
          const r = await loadWatchCollection();
          dbMs = Date.now() - d0;
          return r;
        })(),
      ]);

      const rawItems = schedResp?.data?.items || [];
      const subjectIds = rawItems.map((it) => it?.subject?.id).filter(Boolean);
      const collectedInSeasonIds = subjectIds.filter((id) => colMap[id]?.collected);
      let hydratedMap = {};
      let collectedEpisodeMap = {};
      let batchLeanMs = 0;
      let batchEpMs = 0;

      // Fast split hydration: fetch lean rank/images (include: []) for all items (cached in aksClient),
      // and episodes ONLY for the user's collected shows in this season.
      if (subjectIds.length > 0) {
        await Promise.all([
          (async () => {
            const b0 = Date.now();
            await aksClient
              .batchSubjects(subjectIds, { include: [], refresh: 'snapshot', bearerToken })
              .then((resp) => { hydratedMap = resp?.data?.items || {}; })
              .catch((err) => { console.warn('App schedule batch rank hydration skipped:', err.message); });
            batchLeanMs = Date.now() - b0;
          })(),
          collectedInSeasonIds.length > 0
            ? (async () => {
                const e0 = Date.now();
                await aksClient
                  .batchSubjects(collectedInSeasonIds, { include: ['episodes'], refresh: 'snapshot', bearerToken })
                  .then((resp) => {
                    for (const [sid, s] of Object.entries(resp?.data?.items || {})) {
                      collectedEpisodeMap[sid] = Array.isArray(s?.episodes) ? s.episodes : [];
                    }
                  })
                  .catch((err) => { console.warn('App schedule collected episode hydration skipped:', err.message); });
                batchEpMs = Date.now() - e0;
              })()
            : Promise.resolve(),
        ]);
      }

      const totalMs = Date.now() - t0;
      res.set('Server-Timing', `sched;dur=${schedMs}, db;dur=${dbMs}, batch;dur=${batchLeanMs}, ep;dur=${batchEpMs}, total;dur=${totalMs}`);
      console.log(`⏱ GET /api/app/schedule?season=${seasonCode} total=${totalMs}ms (sched=${schedMs}ms db=${dbMs}ms batch=${batchLeanMs}ms ep=${batchEpMs}ms items=${rawItems.length})`);

      const byWeekday = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
      const items = rawItems
        .map((entry) => {
          const baseSubj = entry?.subject;
          if (!baseSubj?.id) return null;
          const rich = hydratedMap[baseSubj.id];
          const episodes = collectedEpisodeMap[baseSubj.id] || [];
          const mergedSubj = rich
            ? {
                ...baseSubj,
                rank: rich.rank ?? baseSubj.rank ?? null,
                score: rich.score ?? baseSubj.score ?? null,
                staff: rich.staff ?? baseSubj.staff,
                totalEpisodes: rich.totalEpisodes ?? baseSubj.totalEpisodes,
                images: rich.images || baseSubj.images,
                externalRefs: rich.externalRefs?.length ? rich.externalRefs : baseSubj.externalRefs,
              }
            : baseSubj;
          // Exclude year-only announced TBA entries (e.g. "2027" normalized to "2027-01-01") from Winter schedule
          if (requestedSeason === 'winter' && isYearOnlyPlaceholder(mergedSubj, episodes, now)) {
            return null;
          }
          const card = shapeCard(mergedSubj, colMap[baseSubj.id], {
            episodes,
            now,
            coverSize: 'medium',
            isContinuing: Boolean(entry?.isContinuing),
          });
          byWeekday[card.weekday]?.push(card);
          return card;
        })
        .filter(Boolean);

      return res.json({
        success: true,
        data: {
          season: { year: requestedYear, key: requestedSeason, id: seasonCode },
          defaultSeason,
          yearRange: { min: MIN_YEAR, max: maxYear },
          total: items.length,
          byWeekday,
          items,
        },
      });
    } catch (error) {
      return res.status(502).json({
        success: false,
        message: 'Failed to load seasonal schedule',
        error: error.message,
      });
    }
  });

  // GET /api/app/library
  router.get('/library', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const t0 = Date.now();
      const now = nowProvider();
      const bearerToken = resolveBearerToken(req);
      const manager = collectionManagerFactory();
      const d0 = Date.now();
      const colMap = typeof manager.getCustomerWatchCollection === 'function'
        ? await manager.getCustomerWatchCollection(customerId)
        : await manager.getCustomerAnimeCollection(customerId);
      const dbMs = Date.now() - d0;
      const collectedItems = Object.values(colMap).filter((item) => item?.collected);
      const subjectIds = collectedItems.map((item) => item.contentId).filter(Boolean);

      const b0 = Date.now();
      const batchResp = subjectIds.length > 0
        ? await aksClient.batchSubjects(subjectIds, { include: ['episodes'], refresh: 'snapshot', bearerToken })
        : { data: { items: {} } };
      const batchMs = Date.now() - b0;
      const totalMs = Date.now() - t0;
      res.set('Server-Timing', `db;dur=${dbMs}, batch;dur=${batchMs}, total;dur=${totalMs}`);
      console.log(`⏱ GET /api/app/library total=${totalMs}ms (db=${dbMs}ms batch=${batchMs}ms collected=${subjectIds.length})`);
      const subjectsById = batchResp?.data?.items || {};

      const items = collectedItems
        .map((colItem) => {
          const subj = subjectsById[colItem.contentId];
          if (!subj) return null;
          return shapeCard(subj, colItem, { episodes: subj.episodes || [], now });
        })
        .filter(Boolean);

      const summary = {
        total: items.length,
        watched: items.filter((i) => i.watchStatus === 1).length,
        following: items.filter((i) => i.watchStatus === 2).length,
        waiting: items.filter((i) => i.watchStatus === 3).length,
        withdrawn: items.filter((i) => i.watchStatus === -1).length,
        interested: items.filter((i) => i.interested).length,
      };

      return res.json({
        success: true,
        data: { summary, items },
      });
    } catch (error) {
      return res.status(502).json({
        success: false,
        message: 'Failed to load library',
        error: error.message,
      });
    }
  });

  // GET /api/app/anime/:aksSubjectId
  router.get('/anime/:aksSubjectId', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const subjectId = String(req.params.aksSubjectId || '').trim();
      if (!subjectId) {
        return res.status(400).json({ success: false, message: 'aksSubjectId is required' });
      }

      const t0 = Date.now();
      const now = nowProvider();
      const bearerToken = resolveBearerToken(req);
      const manager = collectionManagerFactory();

      // Single-subject MongoDB query (~12 rows) + single-hop AKS subject fetch (episodes, characters, staff, workMembers with externalRefs)
      const loadSubjectCollection = typeof manager.getCustomerSubjectCollection === 'function'
        ? () => manager.getCustomerSubjectCollection(customerId, subjectId)
        : () => manager.getCustomerAnimeCollection(customerId).then((m) => m[subjectId] || null);

      let subjMs = 0;
      let dbMs = 0;
      let workMs = 0;

      const [subjResp, colItem] = await Promise.all([
        (async () => {
          const s0 = Date.now();
          const r = await aksClient.getSubject(subjectId, {
            include: ['episodes', 'characters', 'staff', 'workMembers'],
            refresh: 'snapshot',
            bearerToken,
          });
          subjMs = Date.now() - s0;
          return r;
        })(),
        (async () => {
          const d0 = Date.now();
          const r = await loadSubjectCollection();
          dbMs = Date.now() - d0;
          return r;
        })(),
      ]);

      const subject = subjResp?.data;
      if (!subject?.id) {
        return res.status(404).json({ success: false, message: 'Anime not found' });
      }

      const episodes = Array.isArray(subject.episodes) ? subject.episodes : [];
      const baseCard = shapeCard(subject, colItem, { episodes, now, coverSize: 'large' });
      const admin = isAdminCaller(req);

      // Prefer inline workMembers (includes bgm_id externalRefs for instant cover URLs, 0 extra HTTP hops);
      // fall back to getWork only when talking to a legacy AKS snapshot without workMembers.
      let rawMembers = Array.isArray(subject.workMembers) ? subject.workMembers : null;
      if (!rawMembers && subject.workId) {
        try {
          const w0 = Date.now();
          const workResp = await aksClient.getWork(subject.workId, { bearerToken });
          workMs = Date.now() - w0;
          rawMembers = workResp?.data?.members || [];
        } catch (err) {
          console.warn('Work series fallback skipped:', err.message);
          rawMembers = [];
        }
      }

      const series = (rawMembers || [])
        .filter((m) => m.mediaType === 'ANIME')
        .slice(0, 12)
        .map((m) => ({
          id: m.subjectId,
          title: m.names?.zh || m.names?.en || m.names?.original || '',
          format: m.format || 'TV',
          airDate: m.airDate || null,
          coverUrl: resolveCoverUrl(m.images, m.externalRefs, { size: 'common' }),
          isCurrent: m.subjectId === subject.id,
        }));

      const totalMs = Date.now() - t0;
      res.set('Server-Timing', `subj;dur=${subjMs}, db;dur=${dbMs}, work;dur=${workMs}, total;dur=${totalMs}`);
      console.log(`⏱ GET /api/app/anime/${subjectId} total=${totalMs}ms (subj=${subjMs}ms db=${dbMs}ms work=${workMs}ms series=${series.length})`);

      const episodeAiredMap = computeEpisodeAiredMap(episodes, { subject, now });
      const mainEpisodes = episodes
        .filter((e) => !e.episodeType || String(e.episodeType).toUpperCase() === 'MAIN' || e.type === 0)
        .map((e) => {
          const epId = String(e.id);
          const epEntry = colItem?.ep?.[epId] || {};
          const watched = Boolean(epEntry.watched);
          const progress = watched ? 100 : Number(epEntry.progress || 0);
          const aired = baseCard.finishedAir ? true : Boolean(episodeAiredMap.get(epId));
          return {
            id: epId,
            number: e.epNumber ?? e.sort ?? 0,
            title: e.names?.zh || e.names?.original || '',
            airDate: e.airDate || e.airdate || null,
            aired,
            watched,
            progress,
            watchedAt: epEntry.watchedAt || null,
            ...(admin ? { downloadStatus: epEntry.status ?? 0 } : {}),
          };
        })
        .sort((a, b) => a.number - b.number);

      const characters = (subject.characters || []).slice(0, 12).map((edge) => {
        const actor = edge.voiceActors?.[0] || edge.actors?.[0];
        return {
          id: edge.character?.id || edge.characterId || null,
          name: edge.character?.names?.zh || edge.character?.names?.en || edge.character?.names?.original || edge.name || '',
          role: edge.roleType || edge.role || edge.relation || '',
          cv: actor?.names?.zh || actor?.names?.en || actor?.names?.original || edge.cv || '',
        };
      });

      const staff = (subject.staff || []).slice(0, 12).map((edge) => ({
        role: edge.roleLabel || edge.roleCode || edge.role || edge.position || '',
        name: edge.person?.names?.zh || edge.person?.names?.en || edge.person?.names?.original || edge.name || '',
      }));

      const externalLinks = buildExternalLinks(subject, { isAdmin: admin });

      return res.json({
        success: true,
        data: {
          ...baseCard,
          duration: subject.duration || '',
          summary: subject.summary || '',
          tags: Array.isArray(subject.tags) ? subject.tags.map((t) => (typeof t === 'string' ? t : t.name)).filter(Boolean).slice(0, 12) : [],
          characters,
          staff,
          series,
          episodes: mainEpisodes,
          externalLinks,
          canViewDownloadProgress: admin,
        },
      });
    } catch (error) {
      return res.status(502).json({
        success: false,
        message: 'Failed to load anime detail',
        error: error.message,
      });
    }
  });

  // GET /api/app/search/trending (6h cached dynamic seasonal hot anime & studios from AKS)
  const TRENDING_TTL_MS = 6 * 60 * 60 * 1000;
  let trendingCache = { expiresAt: 0, data: null };

  function compactTrendingTitle(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    // Keep concise display titles for compact search chips (trim subtitles after full-width colon / Season suffixes)
    const primary = s.split(/[：:～~]/)[0].trim();
    const cleaned = primary.replace(/\s+(?:第[一二三四五六七八九十\d]+[季期部]|Season\s*\d+|Part\s*\d+).*$/i, '').trim();
    const chosen = cleaned.length >= 2 ? cleaned : primary;
    return chosen.length > 14 ? `${chosen.slice(0, 14)}` : chosen;
  }

  router.get('/search/trending', async (req, res) => {
    try {
      const now = nowProvider();
      if (trendingCache.data && now.getTime() < trendingCache.expiresAt) {
        res.set('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
        return res.json({ success: true, data: trendingCache.data });
      }
      const bearerToken = resolveBearerToken(req);
      const season = resolveDefaultSeason(now);
      const aksSeasonCode = toAksSeasonCode(season.year, season.season);
      const schedResp = await aksClient.getSchedule(
        {
          seasons: [aksSeasonCode],
          formats: ['TV', 'WEB'],
          originCountries: ['JP'],
          includeLongRunning: false,
          includeNsfw: false,
          sortBy: 'RANK_ASC',
          limit: 20,
        },
        { bearerToken }
      );
      const rawItems = schedResp?.data?.items || [];
      const seen = new Set();
      const terms = [];
      for (const entry of rawItems) {
        const subj = entry?.subject;
        if (!subj) continue;
        const label = compactTrendingTitle(subj.names?.zh || subj.names?.en || subj.names?.original);
        if (label && !seen.has(label.toLowerCase())) {
          seen.add(label.toLowerCase());
          terms.push(label);
        }
        if (terms.length >= 6) break;
      }
      for (const studio of ['MAPPA', 'MADHOUSE', 'A-1 Pictures', 'CloverWorks']) {
        if (terms.length >= 9) break;
        if (!seen.has(studio.toLowerCase())) {
          seen.add(studio.toLowerCase());
          terms.push(studio);
        }
      }
      const payload = {
        season: season.id,
        updatedAt: now.toISOString(),
        ttlSeconds: Math.floor(TRENDING_TTL_MS / 1000),
        terms,
      };
      trendingCache = { expiresAt: now.getTime() + TRENDING_TTL_MS, data: payload };
      res.set('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
      return res.json({ success: true, data: payload });
    } catch (error) {
      return res.json({
        success: true,
        data: {
          season: resolveDefaultSeason(nowProvider()).id,
          updatedAt: nowProvider().toISOString(),
          ttlSeconds: 3600,
          terms: ['葬送的芙莉莲', '药屋少女', '咒术回战', 'MAPPA', 'MADHOUSE'],
        },
      });
    }
  });

  // GET /api/app/search?q=&scope=all|anime|character|person&year=&season=
  router.get('/search', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const q = String(req.query.q || '').trim();
      const scope = String(req.query.scope || 'all').toLowerCase();
      const year = req.query.year ? Number.parseInt(String(req.query.year), 10) : null;
      const season = req.query.season ? String(req.query.season).toLowerCase().trim() : null;
      const now = nowProvider();
      const bearerToken = resolveBearerToken(req);

      const manager = collectionManagerFactory();
      const fetchCollection = () => (
        typeof manager.getCustomerWatchCollection === 'function'
          ? manager.getCustomerWatchCollection(customerId)
          : manager.getCustomerAnimeCollection(customerId)
      );

      // Browse by year/season when no text query is entered
      if (!q && (year || season)) {
        const params = { groupBy: 'SEASON', includeNsfw: false, limit: 60 };
        if (year && season && SEASON_KEYS.includes(season)) {
          params.seasons = [toAksSeasonCode(year, season)];
        } else if (year) {
          params.years = [year];
        }
        const [colMap, schedResp] = await Promise.all([
          fetchCollection(),
          aksClient.getSchedule(params, { bearerToken }),
        ]);
        const items = (schedResp?.data?.items || [])
          .map((entry) => {
            const subj = entry?.subject;
            if (!subj) return null;
            if (season === 'winter' && isYearOnlyPlaceholder(subj, [], now)) return null;
            return shapeCard(subj, colMap[subj.id], { now });
          })
          .filter(Boolean);
        return res.json({ success: true, count: items.length, data: items });
      }

      if (!q) {
        return res.json({ success: true, count: 0, data: [] });
      }

      const entityTypes = scope === 'anime'
        ? ['SUBJECT']
        : scope === 'character'
          ? ['CHARACTER']
          : scope === 'person'
            ? ['PERSON']
            : ['SUBJECT', 'CHARACTER', 'PERSON'];

      // Parallelize MongoDB collection lookup with single-hop fast Tantivy search on AKS
      const [colMap, searchResp] = await Promise.all([
        fetchCollection(),
        aksClient.search({
          query: q,
          entityTypes,
          mediaTypes: ['ANIME'],
          limit: 25,
          fallback: 'local',
          fast: true,
          expandRelatedAnime: true,
          bearerToken,
        }),
      ]);
      const rawResults = searchResp?.data?.results || [];

      const bySubjectId = new Map();
      const addExpanded = (subj, matchType, matchLabel) => {
        if (!subj?.id) return;
        if (subj.mediaType && String(subj.mediaType).toUpperCase() !== 'ANIME') return;
        if (bySubjectId.has(subj.id)) return;
        const card = shapeCard(subj, colMap[subj.id], { now });
        if (year && card.airDate && !String(card.airDate).startsWith(String(year))) return;
        if (season && SEASON_KEYS.includes(season) && card.airDate) {
          const m = Number(String(card.airDate).slice(5, 7));
          const cardSeason = m <= 3 ? 'winter' : m <= 6 ? 'spring' : m <= 9 ? 'summer' : 'fall';
          if (cardSeason !== season) return;
        }
        bySubjectId.set(subj.id, { ...card, matchType, matchLabel });
      };

      const personHits = [];
      const characterHits = [];
      let aksExpandedInline = false;

      for (const hit of rawResults) {
        const type = String(hit.entityType || 'SUBJECT').toUpperCase();
        const reason = hit.matchReason || hit.matchLabel || null;
        if (String(hit.source || '').endsWith('_expanded') || hit.matchReason) {
          aksExpandedInline = true;
        }
        if (hit.subject?.id) {
          const inferredType = reason
            ? (reason.startsWith('角色') ? 'CHARACTER' : 'PERSON')
            : type;
          addExpanded(hit.subject, inferredType, reason);
        } else if (type === 'SUBJECT' && hit.id) {
          addExpanded(hit, 'SUBJECT', reason);
        } else if (type === 'PERSON' && (hit.person?.id || hit.id)) {
          personHits.push(hit);
        } else if (type === 'CHARACTER' && (hit.character?.id || hit.id)) {
          characterHits.push(hit);
        }
      }

      // Backwards-compatible fallback: only make extra getPerson/getCharacter calls if AKS didn't expand inline
      if (!aksExpandedInline) {
        const expandTasks = [];
        if (typeof aksClient.getPerson === 'function') {
          for (const hit of personHits.slice(0, 3)) {
            const personId = hit.person?.id || hit.id;
            const fallbackName = hit.person?.names?.zh || hit.person?.names?.en || hit.person?.names?.original || q;
            expandTasks.push(
              aksClient
                .getPerson(personId, { include: ['credits', 'voicedCharacters'], mediaTypes: ['ANIME'], limit: 25, bearerToken })
                .then((resp) => {
                  const p = resp?.data;
                  if (!p) return;
                  const pName = p.names?.zh || p.names?.en || p.names?.original || fallbackName;
                  for (const vc of p.voicedCharacters?.items || []) {
                    const charName = vc.character?.names?.zh || vc.character?.names?.original || '';
                    const label = charName ? `声优 · ${pName}（${charName}）` : `声优 · ${pName}`;
                    addExpanded(vc.subject, 'PERSON', label);
                  }
                  for (const cr of p.credits?.items || []) {
                    const role = cr.roleLabel || cr.roleCode || '制作';
                    addExpanded(cr.subject, 'PERSON', `${role} · ${pName}`);
                  }
                })
                .catch(() => {})
            );
          }
        }
        if (typeof aksClient.getCharacter === 'function') {
          for (const hit of characterHits.slice(0, 4)) {
            const charId = hit.character?.id || hit.id;
            const fallbackName = hit.character?.names?.zh || hit.character?.names?.en || hit.character?.names?.original || q;
            expandTasks.push(
              aksClient
                .getCharacter(charId, { include: ['appearances'], mediaTypes: ['ANIME'], limit: 25, bearerToken })
                .then((resp) => {
                  const ch = resp?.data;
                  if (!ch) return;
                  const cName = ch.names?.zh || ch.names?.en || ch.names?.original || fallbackName;
                  for (const app of ch.appearances?.items || []) {
                    const cv = app.voiceActors?.[0]?.names?.zh || app.voiceActors?.[0]?.names?.original || '';
                    const label = cv ? `角色 · ${cName}（CV: ${cv}）` : `角色 · ${cName}`;
                    addExpanded(app.subject, 'CHARACTER', label);
                  }
                })
                .catch(() => {})
            );
          }
        }

        if (expandTasks.length > 0) {
          await Promise.all(expandTasks);
        }
      }

      const items = [...bySubjectId.values()];
      if (scope === 'person' || scope === 'character') {
        items.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || String(b.airDate || '').localeCompare(String(a.airDate || '')));
      }

      return res.json({ success: true, count: items.length, data: items });
    } catch (error) {
      return res.status(502).json({
        success: false,
        message: 'Failed to search anime',
        error: error.message,
      });
    }
  });

  // POST /api/app/progress/episode
  router.post('/progress/episode', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const { aksSubjectId, aksEpisodeId, episodeNumber, watched = true, watchedAt } = req.body || {};
      const subjectId = String(aksSubjectId || '').trim();
      let episodeId = String(aksEpisodeId || '').trim();
      const parsedEpNum = Number.isFinite(Number(episodeNumber)) ? Number(episodeNumber) : null;
      const bearerToken = resolveBearerToken(req);

      if (!subjectId) {
        return res.status(400).json({ success: false, message: 'aksSubjectId is required' });
      }

      // Resolve real AKS episode ID when caller only knows episodeNumber (e.g. UpNext +1 check-in)
      // or sent a synthetic placeholder like "<subjectId>_ep_<n>"
      if ((!episodeId || episodeId.startsWith(`${subjectId}_ep_`)) && parsedEpNum != null) {
        try {
          const subjResp = await aksClient.getSubject(subjectId, {
            include: ['episodes'],
            refresh: 'snapshot',
            bearerToken,
          });
          const episodes = Array.isArray(subjResp?.data?.episodes) ? subjResp.data.episodes : [];
          const matched = episodes.find((e) => {
            const isMain = !e.episodeType || String(e.episodeType).toUpperCase() === 'MAIN' || e.type === 0;
            return isMain && Number(e.epNumber ?? e.sort) === parsedEpNum;
          });
          if (matched?.id) {
            episodeId = String(matched.id);
          }
        } catch (err) {
          console.warn(`Episode ID resolution failed for ${subjectId} #${parsedEpNum}:`, err.message);
        }
      }

      if (!episodeId) {
        return res.status(400).json({ success: false, message: 'aksEpisodeId or resolvable episodeNumber is required' });
      }

      const manager = collectionManagerFactory();
      const storedCustomerId = normalizeStoredCustomerId(customerId);
      const eventDate = watchedAt ? new Date(watchedAt) : new Date();
      const safeDate = Number.isNaN(eventDate.valueOf()) ? new Date() : eventDate;

      const ops = [
        {
          contentType: 7,
          contentId: episodeId,
          refId: subjectId,
          customerId: storedCustomerId,
          statusType: 52,
          status: watched ? 1 : 0,
          context: '',
          date: safeDate,
        },
      ];
      if (watched) {
        ops.push({
          contentType: 2,
          contentId: subjectId,
          refId: subjectId,
          customerId: storedCustomerId,
          statusType: 65,
          status: 1,
          date: safeDate,
        });
        await preferenceManagerFactory().ensurePreferenceRecord(subjectId, {});
      }

      await manager.updateCustomerCollection(ops);

      let syncDispatched = 0;
      if (syncDispatcher) {
        syncDispatched = await syncDispatcher.enqueueEpisodeWatch(customerId, {
          aksSubjectId: subjectId,
          aksEpisodeId: episodeId,
          episodeNumber: parsedEpNum,
          watched: Boolean(watched),
          occurredAt: safeDate,
        }, { aksBearerToken: bearerToken });
      }

      return res.status(200).json({
        success: true,
        data: {
          aksSubjectId: subjectId,
          aksEpisodeId: episodeId,
          watched: Boolean(watched),
          watchedAt: safeDate.toISOString(),
          syncDispatched,
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: 'Failed to update episode progress',
        error: error.message,
      });
    }
  });

  // POST /api/app/progress/season
  router.post('/progress/season', async (req, res) => {
    try {
      const customerId = resolveCustomerId(req);
      if (!customerId) {
        return res.status(400).json({ success: false, message: 'Customer ID is required' });
      }
      const { aksSubjectId, watchStatus, markAllAiredWatched = false, episodeIds = [] } = req.body || {};
      const subjectId = String(aksSubjectId || '').trim();
      const statusNum = Number(watchStatus);
      if (!subjectId || ![-1, 0, 1, 2, 3].includes(statusNum)) {
        return res.status(400).json({ success: false, message: 'Valid aksSubjectId and watchStatus (-1,0,1,2,3) are required' });
      }

      const manager = collectionManagerFactory();
      const storedCustomerId = normalizeStoredCustomerId(customerId);
      const now = nowProvider();
      const ops = [
        {
          contentType: 2,
          contentId: subjectId,
          refId: subjectId,
          customerId: storedCustomerId,
          statusType: 50,
          status: statusNum,
          date: now,
        },
      ];
      if (statusNum !== 0) {
        ops.push({
          contentType: 2,
          contentId: subjectId,
          refId: subjectId,
          customerId: storedCustomerId,
          statusType: 65,
          status: 1,
          date: now,
        });
        await preferenceManagerFactory().ensurePreferenceRecord(subjectId, {});
      }
      let targetEpisodeIds = Array.isArray(episodeIds)
        ? episodeIds.map((id) => String(id).trim()).filter(Boolean)
        : [];
      const shouldMarkWatched = (markAllAiredWatched || statusNum === 1) && statusNum === 1;

      // When marking a season Completed from Library view (or when client didn't have episodes loaded),
      // resolve all aired main episodes directly from AKS so every episode is marked watched in MongoDB.
      if (shouldMarkWatched && targetEpisodeIds.length === 0 && typeof aksClient.getSubject === 'function') {
        try {
          const subjResp = await aksClient.getSubject(subjectId, {
            include: ['episodes'],
            refresh: 'snapshot',
            bearerToken: resolveBearerToken(req),
          });
          const subj = subjResp?.data;
          const allEps = Array.isArray(subj?.episodes) ? subj.episodes : [];
          const airedMap = computeEpisodeAiredMap(allEps, { subject: subj, now });
          const airedIds = [];
          const allMainIds = [];
          for (const ep of allEps) {
            const isMain = !ep.episodeType || String(ep.episodeType).toUpperCase() === 'MAIN' || ep.type === 0;
            if (!isMain || !ep.id) continue;
            const idStr = String(ep.id);
            allMainIds.push(idStr);
            if (airedMap.get(idStr)) airedIds.push(idStr);
          }
          targetEpisodeIds = airedIds.length > 0 ? airedIds : allMainIds;
        } catch (err) {
          console.warn(`Season watched episode backfill skipped for ${subjectId}:`, err.message);
        }
      }

      if (shouldMarkWatched && targetEpisodeIds.length > 0) {
        for (const epId of targetEpisodeIds) {
          ops.push({
            contentType: 7,
            contentId: epId,
            refId: subjectId,
            customerId: storedCustomerId,
            statusType: 52,
            status: 1,
            context: '',
            date: now,
          });
        }
      }

      await manager.updateCustomerCollection(ops);

      let syncDispatched = 0;
      if (syncDispatcher) {
        syncDispatched = await syncDispatcher.enqueueSeasonStatus(customerId, {
          aksSubjectId: subjectId,
          watchStatus: statusNum,
          markAllAiredWatched: Boolean(markAllAiredWatched),
          occurredAt: now,
        }, { aksBearerToken: resolveBearerToken(req) });
      }

      return res.status(200).json({
        success: true,
        data: { aksSubjectId: subjectId, watchStatus: statusNum, syncDispatched },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: 'Failed to update season status',
        error: error.message,
      });
    }
  });

  // POST /api/app/progress/download (Admin-only ADH download statusType=51)
  router.post('/progress/download', async (req, res) => {
    try {
      if (!isAdminCaller(req)) {
        return res.status(403).json({
          success: false,
          code: 'ADMIN_REQUIRED',
          message: 'Admin role is required to update download progress',
        });
      }
      const customerId = resolveCustomerId(req);
      const { aksSubjectId, aksEpisodeId, status } = req.body || {};
      const subjectId = String(aksSubjectId || '').trim();
      const episodeId = String(aksEpisodeId || '').trim();
      const statusNum = Number(status);
      if (!customerId || !subjectId || !episodeId || ![0, 1, 4].includes(statusNum)) {
        return res.status(400).json({ success: false, message: 'Valid aksSubjectId, aksEpisodeId, and status (0|1|4) are required' });
      }

      const manager = collectionManagerFactory();
      await manager.updateCustomerCollection([
        {
          contentType: 7,
          contentId: episodeId,
          refId: subjectId,
          customerId: normalizeStoredCustomerId(customerId),
          statusType: 51,
          status: statusNum,
          date: nowProvider(),
        },
      ]);

      return res.status(200).json({
        success: true,
        data: { aksSubjectId: subjectId, aksEpisodeId: episodeId, downloadStatus: statusNum },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: 'Failed to update download progress',
        error: error.message,
      });
    }
  });

  return router;
}

export default createAppRouter;
