import Anime from '../../models/Anime.js';
import AnimeFileKeywords from '../../models/AnimeFileKeywords.js';
import AnimeData from '../data_models/AnimeData.js';
import AnimeEpisode from '../data_models/AnimeEpisode.js';
import aksHttpClient from '../../http_callers/AKSHttpClient.js';

class AnimeManager {
  constructor(aksClient = aksHttpClient) {
    this.aksClient = aksClient;
    this.animeDataList = {}; // key is aksSubjectId, value is AnimeData
  }

  async searchAnime(query, options = {}) {
    const resp = await this.aksClient.search(query, {
      entityTypes: ['SUBJECT'],
      mediaTypes: ['ANIME'],
      fallback: 'live',
      limit: options.limit || 15,
    });
    const results = resp?.data?.results || [];
    return results.map((hit) => {
      const s = hit.subject || {};
      const data = new AnimeData();
      data.initFromAKSSubject({
        ...s,
        id: hit.id || s.id,
      });
      return {
        ...data.toJSON(),
        searchScore: hit.score ?? 0,
        searchSource: hit.source || 'local',
      };
    });
  }

  async getAnimeById(aksSubjectId, { include = ['episodes', 'work'], refresh = 'auto' } = {}) {
    const list = await this.getAnimeByIds([String(aksSubjectId)], { include, refresh });
    return list.length === 1 ? list[0] : null;
  }

  async getAnimeByAnimeIds(aksSubjectIds, options = {}) {
    return this.getAnimeByIds(aksSubjectIds, options);
  }

  async getAnimeByIds(aksSubjectIds, { include = ['episodes', 'work'], refresh } = {}) {
    const uniqueIds = [...new Set((aksSubjectIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
    if (uniqueIds.length === 0) return [];

    // Bulk loads default to snapshot-only so cold caches never fan out into hundreds of live HTTP calls.
    const effectiveRefresh = refresh ?? (uniqueIds.length > 1 ? 'snapshot' : 'auto');
    const batch = await this.aksClient.batchSubjects(uniqueIds, { include, refresh: effectiveRefresh });
    const items = batch?.data?.items || {};
    const redirects = batch?.data?.redirects || {};
    const canonicalIds = [...new Set(Object.keys(items))];

    const prefsDocs = canonicalIds.length > 0
      ? await Anime.find({ aksSubjectId: { $in: canonicalIds } }).lean()
      : [];
    const prefsById = new Map(prefsDocs.map((doc) => [doc.aksSubjectId, doc]));

    for (const [canonicalId, subject] of Object.entries(items)) {
      const anime = new AnimeData();
      anime.initFromAKSSubject(subject);
      if (prefsById.has(canonicalId)) {
        anime.initFromHostPrefs(prefsById.get(canonicalId));
      }
      this.addAnimeDataToAnimeDataList(anime);
    }

    // Alias redirected old IDs so in-flight lookups (e.g. from FileNameManagerBase) still resolve.
    for (const [oldId, newId] of Object.entries(redirects)) {
      if (this.animeDataList[newId] && !this.animeDataList[oldId]) {
        this.animeDataList[oldId] = this.animeDataList[newId];
      }
    }

    return this.exportAnimeDataList();
  }

  async getEpisodesBySubjectId(aksSubjectId, { types = [], refresh = 'auto' } = {}) {
    const resp = await this.aksClient.getEpisodes(String(aksSubjectId), { types, refresh });
    const rawEpisodes = resp?.data?.episodes || [];
    return rawEpisodes
      .map((ep) => new AnimeEpisode(ep))
      .filter((ep) => [0, 1, 2, 3, 4, 5, 6].includes(ep.type));
  }

  async ensureLocalPrefRecord(aksSubjectId) {
    await Anime.findOneAndUpdate(
      { aksSubjectId: String(aksSubjectId) },
      { $setOnInsert: { aksSubjectId: String(aksSubjectId), preferredFileName: '', preferredFolderPath: '', nsfwFolder: false } },
      { upsert: true, new: true }
    );
  }

  async updateAnime(aksSubjectId, info = {}, searchKeywords = []) {
    const id = String(aksSubjectId);
    const animeData = await this.getAnimeById(id, { include: ['episodes', 'work'], refresh: 'auto' });
    if (!animeData) {
      throw new Error(`Anime not found in AKS for id: ${id}`);
    }

    // 1. Push cross-source external mapping overrides to AKS as MANUAL_PINNED.
    if (info.tmdbId !== undefined && info.tmdbId !== null && String(info.tmdbId).trim() !== '') {
      const entityType = animeData.format === 'MOVIE' ? 'movie' : 'tv';
      const mappingResp = await this.aksClient.upsertMapping(id, {
        provider: 'tmdb',
        entityType,
        externalId: String(info.tmdbId).trim(),
        seasonNumber: info.tmdbSeasonId !== undefined && info.tmdbSeasonId !== '' ? Number(info.tmdbSeasonId) : undefined,
        episodeOffset: info.tmdbEpisodeOffset !== undefined && info.tmdbEpisodeOffset !== '' ? Number(info.tmdbEpisodeOffset) : undefined,
        status: 'MANUAL_PINNED',
      });
      if (mappingResp?.data?.externalRefs) {
        animeData.applyExternalRefs(mappingResp.data.externalRefs);
      }
    }

    if (info.mikananiId !== undefined && info.mikananiId !== null && String(info.mikananiId).trim() !== '') {
      const mappingResp = await this.aksClient.upsertMapping(id, {
        provider: 'mikanani',
        entityType: 'bangumi',
        externalId: String(info.mikananiId).trim(),
        status: 'MANUAL_PINNED',
      });
      if (mappingResp?.data?.externalRefs) {
        animeData.applyExternalRefs(mappingResp.data.externalRefs);
      }
    }

    // 2. Save personal file preferences in Host MongoDB.
    animeData.preferredFileName = info.preferredFileName ?? animeData.preferredFileName;
    animeData.preferredFolderPath = info.preferredFolderPath ?? animeData.preferredFolderPath;
    if (info.nsfwFolder !== undefined && info.nsfwFolder !== null) {
      animeData.nsfwFolder = Boolean(info.nsfwFolder);
    }
    await animeData.updatePreferredFileInfoToAnime();

    // 3. Save personal filename matching keywords in Host MongoDB.
    await this.updateAnimeFileKeywords(animeData, searchKeywords);

    return animeData;
  }

  async syncAnime(aksSubjectId, options = {}) {
    const resp = await this.aksClient.syncSubject(String(aksSubjectId), options);
    const subj = resp?.data?.subject;
    if (!subj) return null;
    const animeData = new AnimeData();
    animeData.initFromAKSSubject(subj);
    const prefs = await Anime.findOne({ aksSubjectId: animeData.aksSubjectId }).lean();
    if (prefs) animeData.initFromHostPrefs(prefs);
    return {
      anime: animeData,
      updatedProviders: resp?.data?.updatedProviders || [],
    };
  }

  async updateAnimeFileKeywords(animeData, searchKeywords) {
    if (Array.isArray(searchKeywords)) {
      const queryToUpdate = searchKeywords
        .filter((q) => q && String(q.keyword || '').trim() !== '')
        .map((q) => ({
          keyword: String(q.keyword).trim(),
          animeId: animeData.aksSubjectId,
          offset: Number(q.offset) || 0,
          isPreferred: Boolean(q.isPreferred),
        }));
      await animeData.updateFileKeywordsToAnime(queryToUpdate);
    }
    return animeData;
  }

  async getAllAnimeFileKeywords() {
    const keywords = await AnimeFileKeywords.find({})
      .select({ keyword: 1, animeId: 1, offset: 1, isPreferred: 1, _id: 0 })
      .lean();
    // Sort longest keyword first so clients match specific titles before shorter substrings.
    return keywords.sort((a, b) => String(b.keyword || '').length - String(a.keyword || '').length);
  }

  async getAnimeFileKeywordsById(aksSubjectId) {
    const id = String(aksSubjectId);
    const [keywords, animeData] = await Promise.all([
      AnimeFileKeywords.find({ animeId: id }).lean(),
      this.getAnimeById(id, { include: ['work'], refresh: 'none' }),
    ]);
    const fullFileName = animeData ? animeData.getPreferredFileName() : '';
    return keywords.map((keyword) => ({
      keyword: keyword.keyword,
      offset: keyword.offset,
      fullFileName,
      isPreferred: Boolean(keyword.isPreferred),
    }));
  }

  getAnimeFromAnimeDataListById(id) {
    const key = String(id);
    return Object.prototype.hasOwnProperty.call(this.animeDataList, key) ? this.animeDataList[key] : null;
  }

  addAnimeDataToAnimeDataList(animeData) {
    this.animeDataList[animeData.aksSubjectId] = animeData;
  }

  exportAnimeDataList() {
    const seen = new Set();
    return Object.values(this.animeDataList).filter((animeData) => {
      if (!animeData || !animeData.isInitialized || seen.has(animeData.aksSubjectId)) {
        return false;
      }
      seen.add(animeData.aksSubjectId);
      return true;
    });
  }
}

export default AnimeManager;
