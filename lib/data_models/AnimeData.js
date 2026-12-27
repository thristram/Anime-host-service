import Anime from '../../models/Anime.js';
import AnimeEpisodesManager from './AnimeEpisodesManager.js';
import AnimeFileKeywords from '../../models/AnimeFileKeywords.js';
import keywordHelper from '../helpers/keywordHelper.js';

class AnimeData {
  constructor() {
    // AKS-canonical identity
    this.id = '';
    this.aksSubjectId = '';
    this.workId = null;
    this.mediaType = 'ANIME';
    this.format = 'OTHER';

    // Public metadata (from AKS)
    this.originalName = '';
    this.localizedName = '';
    this.englishName = '';
    this.displayName = '';
    this.nameAlias = [];
    this.images = null;
    this.airDate = '';
    this.airDateIso = '';
    this.date = null;
    this.duration = '';
    this.officialWebsite = '';
    this.totalEpisodes = 0;
    this.score = 0;
    this.rank = null;
    this.nsfw = false;
    this.summary = '';
    this.tags = [];

    // External references & links (from AKS)
    this.externalRefs = [];
    this.externalLinks = {
      bangumi: null,
      tmdb: null,
      mikanani: null,
      mal: null,
      anilist: null,
    };

    // Convenience fields derived from AKS externalRefs (for download rename / UI)
    this.tmdbId = '';
    this.tmdbSeasonId = 1;
    this.tmdbEpisodeOffset = 0;
    this.tmdbStartYear = 0;
    this.tmdbOriginalName = '';
    this.mikananiId = '';

    // Personal preferences (stored in Host MongoDB)
    this.preferredFileName = '';
    this.preferredFolderPath = '';
    this.nsfwFolder = false;
    this.keywordQuery = [];

    this.episodes = new AnimeEpisodesManager();
    this.isInitialized = false;
  }

  initFromAKSSubject(aksSubject) {
    if (!aksSubject || !aksSubject.id) return;
    this.isInitialized = true;
    this.id = aksSubject.id;
    this.aksSubjectId = aksSubject.id;
    this.workId = aksSubject.workId || null;
    this.mediaType = aksSubject.mediaType || 'ANIME';
    this.format = aksSubject.format || 'OTHER';

    this.originalName = aksSubject.names?.original || '';
    this.localizedName = aksSubject.names?.zh || '';
    this.englishName = aksSubject.names?.en || '';
    this.nameAlias = Array.isArray(aksSubject.names?.aliases) ? aksSubject.names.aliases : [];
    this.displayName = this.localizedName || this.englishName || this.originalName || 'Unknown';

    this.airDateIso = aksSubject.airDate || '';
    this.date = aksSubject.airDate ? new Date(aksSubject.airDate) : null;
    this.airDate = this.formatAirDate();
    this.duration = aksSubject.duration || '';
    this.officialWebsite = aksSubject.officialWebsite || '';
    this.totalEpisodes = Number(aksSubject.totalEpisodes || 0);
    this.score = Number(aksSubject.score || 0);
    this.rank = aksSubject.rank ?? null;
    this.nsfw = Boolean(aksSubject.nsfw);
    this.summary = aksSubject.summary || '';
    this.tags = Array.isArray(aksSubject.tags) ? aksSubject.tags : [];
    this.images = aksSubject.images || null;

    this.externalRefs = Array.isArray(aksSubject.externalRefs) ? aksSubject.externalRefs : [];
    this.applyExternalRefs(this.externalRefs);

    this.episodes.initAnimeEpisode(this.aksSubjectId);
    if (Array.isArray(aksSubject.episodes)) {
      this.episodes.setEpisodes(aksSubject.episodes);
    }
  }

  applyExternalRefs(refs = []) {
    this.externalRefs = refs;
    this.externalLinks = {
      bangumi: null,
      tmdb: null,
      mikanani: null,
      mal: null,
      anilist: null,
    };
    this.tmdbId = '';
    this.mikananiId = '';

    for (const ref of refs) {
      if (!ref || !ref.provider) continue;
      if (ref.provider in this.externalLinks && ref.url) {
        this.externalLinks[ref.provider] = ref.url;
      }
      if (ref.provider === 'tmdb') {
        this.tmdbId = ref.externalId || '';
        this.tmdbSeasonId = ref.seasonNumber ?? this.tmdbSeasonId ?? 1;
        this.tmdbEpisodeOffset = ref.episodeOffset ?? this.tmdbEpisodeOffset ?? 0;
        if (ref.meta?.originalName) this.tmdbOriginalName = ref.meta.originalName;
        if (ref.meta?.startYear) this.tmdbStartYear = ref.meta.startYear;
      }
      if (ref.provider === 'mikanani') {
        this.mikananiId = ref.externalId || '';
      }
    }
  }

  initFromHostPrefs(prefs) {
    if (!prefs) return;
    this.preferredFileName = prefs.preferredFileName || '';
    this.preferredFolderPath = prefs.preferredFolderPath || '';
    this.nsfwFolder = Boolean(prefs.nsfwFolder);
  }

  formatAirDate() {
    if (!this.date || Number.isNaN(this.date.getTime())) return '';
    return this.date.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  getNormalizedName() {
    return keywordHelper.getKeywordFromName(this.displayName || this.originalName);
  }

  getPreferredFileName() {
    const prefix = this.preferredFileName || this.tmdbOriginalName || this.englishName || this.originalName;
    const seasonId = Number(this.tmdbSeasonId);
    const seasonStr = Number.isFinite(seasonId)
      ? String(seasonId).padStart(2, '0')
      : String(this.tmdbSeasonId || '01');
    const year = this.tmdbStartYear || (this.date && !Number.isNaN(this.date.getTime()) ? this.date.getFullYear() : '');
    return year ? `${prefix} (${year}) S${seasonStr}E` : `${prefix} S${seasonStr}E`;
  }

  async updatePreferredFileInfoToAnime() {
    await Anime.findOneAndUpdate(
      { aksSubjectId: this.aksSubjectId },
      {
        $set: {
          preferredFileName: this.preferredFileName || '',
          preferredFolderPath: this.preferredFolderPath || '',
          nsfwFolder: Boolean(this.nsfwFolder),
        },
      },
      { upsert: true, new: true }
    );
  }

  async updateFileKeywordsToAnime(queryToUpdate) {
    await AnimeFileKeywords.deleteMany({ animeId: this.aksSubjectId });
    if (queryToUpdate.length > 0) {
      await AnimeFileKeywords.insertMany(queryToUpdate);
    }
    this.keywordQuery = queryToUpdate;
  }

  getImageUrl() {
    if (typeof this.images === 'string' && this.images) return this.images;
    if (this.images && typeof this.images === 'object') {
      const url = this.images.large || this.images.medium || this.images.small;
      if (url) return url;
    }
    const bgmRef = (this.externalRefs || []).find(
      (ref) => ref && ref.provider === 'bangumi' && ref.entityType === 'subject' && ref.externalId
    );
    if (bgmRef) {
      return `https://api.bgm.tv/v0/subjects/${encodeURIComponent(String(bgmRef.externalId))}/image?type=medium`;
    }
    return null;
  }

  toJSON() {
    return {
      id: this.aksSubjectId,
      aksSubjectId: this.aksSubjectId,
      workId: this.workId,
      mediaType: this.mediaType,
      format: this.format,
      originalName: this.originalName,
      localizedName: this.localizedName,
      englishName: this.englishName,
      displayName: this.displayName,
      nameAlias: this.nameAlias,
      airDate: this.airDate,
      airDateIso: this.airDateIso,
      date: this.date,
      duration: this.duration,
      officialWebsite: this.officialWebsite,
      totalEpisodes: this.totalEpisodes,
      score: this.score,
      rank: this.rank,
      nsfw: this.nsfw,
      summary: this.summary,
      tags: this.tags,
      images: this.getImageUrl(),
      imageSet: this.images,
      externalRefs: this.externalRefs,
      externalLinks: this.externalLinks,
      episodes: this.episodes.exportEpisodesToJSON(),
      tmdbId: this.tmdbId,
      tmdbStartYear: this.tmdbStartYear,
      tmdbEpisodeOffset: this.tmdbEpisodeOffset,
      tmdbSeasonId: this.tmdbSeasonId,
      tmdbOriginalName: this.tmdbOriginalName,
      mikananiId: this.mikananiId,
      preferredFileName: this.preferredFileName,
      preferredFolderPath: this.preferredFolderPath,
      nsfwFolder: this.nsfwFolder,
      fullFileName: this.getPreferredFileName(),
    };
  }
}

export default AnimeData;
