// Libraries
import { parse2 } from '@bgm38/wiki';

// DB Models
import Anime from '../../models/Anime.js';
import AnimeEpisodesManager from './AnimeEpisodesManager.js';
import AnimeFileKeywords from '../../models/AnimeFileKeywords.js';

// Helpers
import uniqueIdHelper from '../helpers/uniqueIdHelper.js';
import keywordHelper from '../helpers/keywordHelper.js';

class AnimeData {
  constructor() {

    // Core Data

    this.id = 0;
    this.type = 1;
    this.nameAlias = [];
    this.originalName = "";
    this.images = {};
    this.origionalLocale = "JA-JP";
    

    this.duration = "";
    this.officialWebsite = "";
    this.copyright = "";
    this.totalEpisodes = 1;
    this.score = 0;
    this.date = null;
    this.series = false;

    this.platform = 1; 
    this.nsfw = false;
    this.bgmId = "";
    this.tmdbId = 0;
    this.mongoId = "";
    
    // Localized Data
    // Names
    this.localizedName = "";
    this.displayName = "";
    this.rank = null;
    this.scoreDetails = {};
    this.tags = [];
    this.metaTags = [];
    this.typeName = "";
    this.airDate = "";
    this.locale = "ZH_CN";

    // Additional properties
    this.studio = "";
    this.animeStudio = "";
    this.originalSource = "";
    this.director = "";
    this.writer = "";
    this.music = "";
    this.otherMetadata = []

     // Content information
    this.infobox = [];
    this.summary = '';
    this.episodes = new AnimeEpisodesManager();

    //TMDB Info
    this.tmdbStartYear = 0;
    this.tmdbEpisodeOffset = 0;
    this.tmdbSeasonId = 1;
    this.tmdbOriginalName = "";

    //file name info
    this.preferredFileName = "";
    this.preferredFolderPath = "";
    this.nsfwFolder = false;

    //file keywords
    this.keywordQuery = [];

    this.isInitialized = false;
    this.isLocalized = false;
    
  }
  initFromAnimeDB(dataFromDB){

    this.isInitialized = true;
    this.id = this.id || dataFromDB.id;
    this.type = dataFromDB.type;
    this.nameAlias = dataFromDB.nameAlias;
    this.originalName = dataFromDB.name;
    this.images = dataFromDB.images || {};
    this.origionalLocale = dataFromDB.locale;

    this.duration = dataFromDB.duration;
    this.officialWebsite = dataFromDB.officialWebsite;
    this.copyright = dataFromDB.copyright;
    this.totalEpisodes = dataFromDB.totalEpisodes;
    this.score = dataFromDB.score;
    this.date = new Date(dataFromDB.date);
    this.series = dataFromDB.series;

    this.platform = dataFromDB.platform; 
    this.nsfw = dataFromDB.nsfw;
    this.bgmId = dataFromDB.bgmId;

    //TMDB Info
    this.tmdbId = dataFromDB.tmdbId;
    this.tmdbStartYear = dataFromDB.tmdbStartYear;
    this.tmdbEpisodeOffset = dataFromDB.tmdbEpisodeOffset ?? 0;
    this.tmdbSeasonId = dataFromDB.tmdbSeasonId ?? 1;
    this.tmdbOriginalName = dataFromDB.tmdbOriginalName;

    //file Info
    this.preferredFileName = dataFromDB.preferredFileName;
    this.preferredFolderPath = dataFromDB.preferredFolderPath;
    this.nsfwFolder = dataFromDB.nsfwFolder;

    //Init Episodes
    this.episodes.initAnimeEpisode(dataFromDB.bgmId);

    
  }
  initFromBGMDB(dataFromDB){

    this.isLocalized = true;
    this.isInitialized = true;
    // Core identification
    this.bgmId = this.bgmId || dataFromDB.id;
    this.id = this.id || this.generateAnimeIdFromBGMId(this.bgmId);
    this.type = this.type || dataFromDB.type;

    this.nameAlias = this.nameAlias || dataFromDB.nameAlias;
    this.originalName = this.originalName || dataFromDB.name;
    this.images = this.images || dataFromDB.images;
    this.origionalLocale = this.origionalLocale || dataFromDB.locale;

    this.duration = this.duration || dataFromDB.duration;
    this.officialWebsite = dataFromDB.officialWebsite;
    this.copyright = this.copyright || dataFromDB.copyright;
    this.totalEpisodes = this.totalEpisodes || dataFromDB.totalEpisodes;
    this.score = this.score || dataFromDB.score;
    this.date = this.date || new Date(dataFromDB.date);
    this.series = this.series || dataFromDB.series;

    this.platform = this.platform || dataFromDB.platform; 
    this.nsfw = this.nsfw || dataFromDB.nsfw;
    this.bgmId = this.bgmId || dataFromDB.bgmId;
    this.locale = "ZH_CN";
    
    // Names
    this.localizedName = dataFromDB.name_cn;
    this.displayName = dataFromDB.localizedName || dataFromDB.name || 'Unknown';
    this.rank = dataFromDB.rank || null;
    
    // Score distribution
    this.scoreDetails = dataFromDB.score_details || {};
    
    // Tags processing
    this.tags = this.processTags(dataFromDB.tags || []);
    this.metaTags = dataFromDB.meta_tags || [];
    
    // Additional computed properties
    this.typeName = this.getTypeName();
    this.airDate = this.formatAirDate();

    // Additional properties

    this.originalSource = "";
    this.director = "";
    this.writer = "";
    this.music = "";
    this.studio = "";
    this.animeStudio = "";
    this.otherMetadata = []

     // Content information
    this.infobox = dataFromDB.infobox ? this.processInfobox(dataFromDB.infobox) : null;
    this.summary = dataFromDB.summary || '';

    this.episodes.initAnimeEpisode(this.bgmId);
    this.episodes.setLocale(this.locale);

  }

  processInfobox(infoboxText) {
    if (!infoboxText) return null;
    try {
      const infobox = parse2(infoboxText);
      for(let infoBoxArrayItem of infobox) {
        if (infoBoxArrayItem) {
            if (infoBoxArrayItem.type){
                this.typeSubName = infoBoxArrayItem.type;
            }
            if (infoBoxArrayItem.data){
                for(let infoBoxItemKey in infoBoxArrayItem.data) {
                    const infoBoxData = infoBoxArrayItem.data[infoBoxItemKey];
                    
                    switch(infoBoxData.key) {
                        case '中文名':
                            if (this.locale === "ZH_CN" && !this.localizedName) {
                                this.localizedName = infoBoxData.value;
                            }
                            break;
                        case '别名':
                            this.nameAlias = infoBoxData.values.map(value => value.v);
                            break;
                        case '上映年度':
                            this.airDate = new Date(infoBoxData.value);
                            break;
                        case '片长':
                            this.duration = infoBoxData.value;
                            break;
                        case '官方网站':
                            this.officialWebsite = infoBoxData.value;
                            break;
                        case 'Copyright':
                            this.copyright = infoBoxData.value;
                            break;
                        case '话数':
                            let totalEpisodes = infoBoxData.value ? parseInt(infoBoxData.value) : 0;
                            if(Number.isNaN(totalEpisodes)){
                              totalEpisodes = 0
                            }
                            break;
                        case '原作':
                            this.originalSource = infoBoxData.value;
                            break;
                        case '导演':
                            this.director = infoBoxData.value;
                            break;
                        case '编剧':
                            this.writer = infoBoxData.value;
                            break;
                        case '音乐':
                            this.music = infoBoxData.value;
                            break;
                        case '製作':
                            this.studio = infoBoxData.value;
                            break;
                        case '动画制作':
                            this.animeStudio = infoBoxData.value;
                            break;    
                        default:
                            this.otherMetadata.push({
                                key: infoBoxData.key,
                                value: infoBoxData.value
                            });
                            break;
                    }
                }
            }
        }
    }
        return infobox;
    } catch (error) {
      console.error('Error parsing infobox:', error);
      return null;
    }
  }
  
  // Process tags array
  processTags(tags) {
    return tags.map(tag => ({
      id: tag._id || tag.id,
      name: tag.name,
      count: tag.count || 0
    }));
  }
  
  // Get type name based on type number
  getTypeName() {
    const typeMap = {
      1: '漫画',
      2: '动画',
      3: '音乐',
      4: '游戏',
      6: '三次元'
    };
    return typeMap[this.type] || '未知';
  }
  
  // Format air date
  formatAirDate() {
    if (!this.date) return null;
    return this.date.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }
  
  // Get formatted summary (truncated)
  getFormattedSummary(maxLength = 200) {
    if (!this.summary) return '';
    return this.summary.length > maxLength ? 
      this.summary.substring(0, maxLength) + '...' : 
      this.summary;
  }
  getNormalizedName(){
    return keywordHelper.getKeywordFromName(this.localizedName);
  }

  getPreferredFileName(){
    let prefix = this.preferredFileName ?? this.tmdbOriginalName;
    const seasonId = Number(this.tmdbSeasonId);
    const seasonStr = Number.isFinite(seasonId)
      ? String(seasonId).padStart(2, '0')
      : this.tmdbSeasonId;
    return `${prefix} (${this.tmdbStartYear}) S${seasonStr}E`;
  }
  hasImages(){
    return this.images && Object.keys(this.images).length > 0;
  }
  
  setAnimeImages(images){
    this.images = images;
  }
  setAnimeEpisode(episode){
    this.episodes.addEpisode(episode);
  }

  async updateBGMImagesToAnime(){

    const anime = await Anime.findOne({ bgmId: this.bgmId });
    if(anime && this.hasImages()){
        console.log('updateBGMImagesToAnime', this.images);
        anime.images = this.images;
        await anime.save();
    }
  }
  async updateTMDBInfoToAnime(){
    const anime = await Anime.findOne({ bgmId: this.bgmId });
    if(anime){
        anime.tmdbId = this.tmdbId;
        anime.tmdbStartYear = this.tmdbStartYear;
        anime.tmdbOriginalName = this.tmdbOriginalName;
        if(this.tmdbSeasonId && this.tmdbSeasonId !== anime.tmdbSeasonId){
          anime.tmdbSeasonId = this.tmdbSeasonId;
        }
        if(this.tmdbEpisodeOffset !== undefined && this.tmdbEpisodeOffset !== null && this.tmdbEpisodeOffset !== anime.tmdbEpisodeOffset){
          anime.tmdbEpisodeOffset = this.tmdbEpisodeOffset;
        }
        console.log('updateTMDBInfoToAnime', this.tmdbSeasonId, this.tmdbEpisodeOffset, anime.tmdbSeasonId, anime.tmdbEpisodeOffset);
        await anime.save();
    }
  }
  async updatePreferredFileInfoToAnime(){
    const anime = await Anime.findOne({ bgmId: this.bgmId });
    const preferredFileNameChanged = this.preferredFileName && this.preferredFileName !== anime.preferredFileName;
    const preferredFolderPathChanged = this.preferredFolderPath && this.preferredFolderPath !== anime.preferredFolderPath;
    const nsfwFolderChanged = this.nsfwFolder !== undefined && this.nsfwFolder !== null && this.nsfwFolder !== anime.nsfwFolder;
    if(anime && (preferredFileNameChanged || preferredFolderPathChanged || nsfwFolderChanged)){
        if(preferredFileNameChanged){
        anime.preferredFileName = this.preferredFileName;
        }
        if(preferredFolderPathChanged){
          anime.preferredFolderPath = this.preferredFolderPath;
        }
        if(nsfwFolderChanged){
          anime.nsfwFolder = this.nsfwFolder;
        }
        await anime.save();
    }
  }
  async updateFileKeywordsToAnime(queryToUpdate){
    await AnimeFileKeywords.deleteMany({ animeId: this.id });
    await AnimeFileKeywords.insertMany(queryToUpdate);
    this.keywordQuery = queryToUpdate;
  }
  generateAnimeIdFromBGMId(id){
    this.id = uniqueIdHelper.generateNumericIdBaseOnId(Number(id));
    return this.id
  }

  toAnimeDB(){
    return {
      id: this.id,
      type: this.type,
      nameAlias: this.nameAlias,
      name: this.originalName,
      images: this.images,
      locale: this.origionalLocale,
      duration: this.duration,
      officialWebsite: this.officialWebsite,
      copyright: this.copyright,
      totalEpisodes: this.totalEpisodes,
      score: this.score,
      date: this.date,
      series: this.series,
      platform: this.platform,
      nsfw: this.nsfw,
      bgmId: this.bgmId,
      tmdbId: this.tmdbId,
      tmdbStartYear: this.tmdbStartYear,
      tmdbEpisodeOffset: this.tmdbEpisodeOffset,
      tmdbSeasonId: this.tmdbSeasonId,
      tmdbOriginalName: this.tmdbOriginalName,
      preferredFileName: this.preferredFileName,
      preferredFolderPath: this.preferredFolderPath,
      nsfwFolder: this.nsfwFolder,
    }
  }
  // Convert to JSON
  toJSON() {
    return {
      id: this.id,
      bgmId: this.bgmId,
      tmdbId: this.tmdbId,
      mongoId: this.mongoId,
      type: this.type,
      typeName: this.typeName,
      typeSubName: this.typeSubName,
      originalName: this.originalName,
      localizedName: this.localizedName,
      nameAlias: this.nameAlias,
      airDate: this.airDate,
      duration: this.duration,
      officialWebsite: this.officialWebsite,
      copyright: this.copyright,
      totalEpisodes: this.totalEpisodes,
      originalSource: this.originalSource,
      director: this.director,
      writer: this.writer,
      music: this.music,
      displayName: this.displayName,
      locale: this.locale,
      summary: this.summary,
      score: this.score,
      calculatedScore: this.calculatedScore,
      metaTags: this.metaTags,
      genres: this.genres,
      date: this.date,
      airDate: this.airDate,
      episodeCount: this.episodeCount,
      studio: this.studio,
      animeStudio: this.animeStudio,
      director: this.director,
      platform: this.platform,
      nsfw: this.nsfw,
      series: this.series,
      images: (this.images && this.images.large) ? this.images.large : null,
      episodes: this.episodes.exportEpisodesToJSON(),
      tmdbStartYear: this.tmdbStartYear,
      tmdbEpisodeOffset: this.tmdbEpisodeOffset,
      tmdbSeasonId: this.tmdbSeasonId,
      tmdbOriginalName: this.tmdbOriginalName,
      preferredFileName: this.preferredFileName,
      preferredFolderPath: this.preferredFolderPath,
      nsfwFolder: this.nsfwFolder,
      fullFileName: this.getPreferredFileName(),
    };
  }
  
  // Static method to create from database result
  static fromDB(dataFromDB) {
    return new AnimeData(dataFromDB);
  }
  
  // Static method to create array from database results
  static fromDBArray(dataArray) {
    return dataArray.map(data => new AnimeData(data));
  }
}

export default AnimeData;