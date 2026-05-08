import BGMAnime from '../../models/BGMAnime.js';
import Anime from '../../models/Anime.js';
import AnimeData from '../data_models/AnimeData.js';
import BGMEpisode from '../../models/BGMEpisode.js';
import uniqueIdHelper from '../helpers/uniqueIdHelper.js';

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
          if(!animeData.tmdbId){
            let tmdbId = await this.getTMDBAnimeByAnimeName(animeData.getNormalizedName());
            animeData.tmdbId = tmdbId;
            await animeData.updateTMDBIdToAnime();
          }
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
  exportAnimeDataList(){
    
    let list = Object.values(this.animeDataList).filter(animeData => animeData.isInitialized);
    return list
  }
}

export default AnimeManager;