//DB Models
import BGMAnime from '../../models/BGMAnime.js';
import Anime from '../../models/Anime.js';
import AnimeFileKeywords from '../../models/AnimeFileKeywords.js';

//Data Models
import AnimeData from '../data_models/AnimeData.js';
import BGMEpisode from '../../models/BGMEpisode.js';

//Helpers
import uniqueIdHelper from '../helpers/uniqueIdHelper.js';
import keywordHelper from '../helpers/keywordHelper.js';

//HTTP Callers
import bgmHttpClient from '../../http_callers/BGMHttpClient.js';
import tmdbHttpClient from '../../http_callers/TMDBHttpClient.js';

class AnimeManager {
  constructor() {
    this.animeDataList = {}; // key is bgmId, value is AnimeData
    
  }
  async getAnimeByLocalizedId(localizedAnimmeId, locale = "ZH_CN"){
    let animeData = await this.getAnimebyLocalizedIds([localizedAnimmeId], locale);
    if(Array.isArray(animeData) && animeData.length === 1){
        return animeData[0];
    }
    return null;
  }
  async getAnimeById(animeId){
    let animeData = await this.getAnimeByAnimeIds([animeId], "ZH_CN");
    if(Array.isArray(animeData) && animeData.length === 1){
        return animeData[0];
    }
    return null;
  }
  async getKeyedAnimeByIds(animeIds){
    let animeDataList = await this.getAnimeByAnimeIds(animeIds);
    let result = {}
    for(let id in animeDataList){
      result[animeDataList[id].id + ""] = animeDataList[id];
    }
    return result;
  }
  async getAnimeByAnimeIds(animeIds, locale = "ZH_CN"){
    let localizedAnimeIds = animeIds.map(id => uniqueIdHelper.reverseNumericId(id));
    return await this.getAnimebyLocalizedIds(localizedAnimeIds, locale);
  }
  async getAnimebyLocalizedIds(animeIds, locale = "ZH_CN"){
    const animes = await Anime.find({ bgmId: { $in: animeIds } });
    for(const animeObject of animes){
        let anime = new AnimeData();
        anime.initFromAnimeDB(animeObject);
        this.addAnimeDataToAnimeDataList(anime);
    }
    await this.getLocalizedAnimeData(animeIds, locale);
    for(let id in this.animeDataList){
        let animeData = this.getAnimeFromAnimeDataListById(id);
        if(animeData && animeData.isInitialized && !animeData.hasImages()){
            console.log('animeData', animeData.bgmId);
            let images = await this.getAnimeImagesByBGMIDs(animeData.bgmId);
            animeData.setAnimeImages(images);
            await animeData.updateBGMImagesToAnime();
        }
        if(animeData && animeData.isInitialized){
          // await this.updateAnimeTMDBInfo(animeData);
        }
    }
    await this.getAnimeEpisodesByBGMIDs(animeIds);
    return this.exportAnimeDataList();
  }
  async getSingleAnimeByLocalizedId(localizedAnimmeId, locale = "ZH_CN"){
    let animeData = await this.getAnimebyLocalizedIds([localizedAnimmeId], locale);
    console.log('animeData', animeData.length);
    if(Array.isArray(animeData) && animeData.length === 1){
        return animeData[0];
    }
    return null;
  }
  

  async getLocalizedAnimeData(localizedAnimmeIds, locale){
    
    if(Array.isArray(localizedAnimmeIds) && localizedAnimmeIds.length > 0){
        if(locale === "ZH_CN"){
            const animes = await BGMAnime.find({ id: { $in: localizedAnimmeIds } });
            for(const anime of animes){
                let animeData = this.getAnimeFromAnimeDataListbyBGMId(anime.id);
                if(!animeData){
                    animeData = new AnimeData();
                    animeData.initFromBGMDB(anime);
                    this.addAnimeDataToAnimeDataList(animeData);
                    await this.addBGMAnimeToDatabase(animeData);
                }
                // console.log('animeData', animeData);
                animeData.initFromBGMDB(anime);

            }

            
        }
    }
  }

  async getAnimeEpisodesByBGMIDs(localizedId){
    const episodes = await BGMEpisode.find({ subject_id: localizedId });
    for(let episode of episodes){
        let animeData = this.getAnimeFromAnimeDataListbyBGMId(episode.subject_id);
        if(animeData){
            animeData.setAnimeEpisode(episode);
        }
    }
  }
  async getTMDBAnimeByAnimeName(name){
    const tmdbId = await tmdbHttpClient.getTMDBIdByAnimeName(name);
    return tmdbId;
  }

  async getAnimeImagesByBGMIDs(bgmId){
    const response = await bgmHttpClient.getAnimeInfo(bgmId);
    
    if(response.success && response.data && response.data.images){
      return response.data.images;
    } else {
      console.error('Error initializing anime from BGM:', response.message);
      return null;
    }
  }
  async addBGMAnimeToDatabase(animeDatatoAdd){
    const anime = await Anime.create(animeDatatoAdd.toAnimeDB());
    return anime;
  }
  async updateAnime(animeId, info, searchKeywords){
    let animeData = await this.getAnimeById(animeId);
    if(!animeData){
      throw new Error(`Anime not found for id: ${animeId}`);
    }

    console.log('updateAnime', info);

    //update TMDB info
    animeData = await this.updateAnimeTMDBInfo(animeData, info.tmdbId, info.tmdbSeasonId, info.tmdbEpisodeOffset);

    //update file keywords
    animeData = await this.updateAnimeFileKeywords(animeData, searchKeywords);

    //update preferred file name
    animeData = await this.updateAnimePreferredFileName(animeData, info.preferredFileName, info.preferredFolderPath, info.nsfwFolder);

    return animeData;
  }
  async updateAnimePreferredFileName(animeData, preferredFileName, preferredFolderPath, nsfwFolder){
    console.log('updateAnimePreferredFileName', preferredFileName);
    animeData.preferredFileName = preferredFileName;
    animeData.preferredFolderPath = preferredFolderPath;
    animeData.nsfwFolder = nsfwFolder;
    await animeData.updatePreferredFileInfoToAnime();
    return animeData;
  }
  async updateAnimeFileKeywords(animeData, searchKeywords){
    if(searchKeywords && Array.isArray(searchKeywords) && searchKeywords.length > 0){
      let queryToUpdate = []
      for(let query of searchKeywords){
        queryToUpdate.push({
          keyword: query.keyword,
          animeId: animeData.id,
          offset: query.offset,
          isPreferred: query.isPreferred || false,
        });

      }
      await animeData.updateFileKeywordsToAnime(queryToUpdate);
      
    }
    return animeData;
  }
  
  async updateAnimeTMDBInfo(animeData, tmdbId, tmdbSeasonId, tmdbEpisodeOffset){
    console.log('Updating anime TMDB info for tmdbId:', tmdbId);
    if(tmdbId && tmdbId !== animeData.tmdbId){
      try {
        console.log('Updating anime TMDB info for tmdbId:', tmdbId);
        animeData.tmdbId = tmdbId;
        let { tmdbStartYear, tmdbOriginalName } = await tmdbHttpClient.getTMDBInfoByTMDBId(tmdbId);
        animeData.tmdbStartYear = tmdbStartYear;
        animeData.tmdbOriginalName = tmdbOriginalName;
        animeData.tmdbSeasonId = tmdbSeasonId;
        animeData.tmdbEpisodeOffset = tmdbEpisodeOffset;
        await animeData.updateTMDBInfoToAnime();
        return animeData;
      } catch (error) {
        throw new Error('Error updating anime TMDB info:', error);
      }
      return;
    }

    if(!animeData.tmdbId || tmdbId !== animeData.tmdbId || !animeData.tmdbStartYear){
      try {
        console.log('Updating anime TMDB info for name:' + animeData.getNormalizedName());
        let { tmdbId, tmdbStartYear, tmdbOriginalName } = await this.getTMDBAnimeByAnimeName(animeData.getNormalizedName());
        animeData.tmdbId = tmdbId;
        animeData.tmdbStartYear = tmdbStartYear;
        animeData.tmdbOriginalName = tmdbOriginalName;
        animeData.tmdbEpisodeOffset = tmdbEpisodeOffset;
        await animeData.updateTMDBInfoToAnime();
        return animeData;
      } catch (error) {
        await this.getTMDBAnimeByAnimeName(animeData.getNormalizedName());
      }
    }
  }

  getAnimeFromAnimeDataListbyBGMId(localizedAnimmeId){
    let id = uniqueIdHelper.generateNumericIdBaseOnId(Number(localizedAnimmeId));
    return this.getAnimeFromAnimeDataListById(id);
  }
  getAnimeFromAnimeDataListById(id){
    return this.animeDataList.hasOwnProperty(id + "") ? this.animeDataList[id + ""] : null ;
  }
  addAnimeDataToAnimeDataList(animeData){
    this.animeDataList[animeData.id + ""] = animeData;
  }
  async getAnimeFileKeywordsById(id){
    let keywords = await AnimeFileKeywords.find({ animeId: id });
    let animeData = await this.getAnimeById(id);
    return keywords.map(keyword => {
      return {
        keyword: keyword.keyword, 
        offset: keyword.offset, 
        fullFileName: animeData.getPreferredFileName(),
        isPreferred: keyword.isPreferred || false,
      }
    });
  }
  exportAnimeDataList(){
    
    let list = Object.values(this.animeDataList).filter(animeData => animeData.isInitialized);
    return list
  }
}

export default AnimeManager;