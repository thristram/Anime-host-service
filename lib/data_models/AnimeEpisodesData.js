import uniqueIdHelper from '../helpers/uniqueIdHelper.js';

class AnimeEpisodesData {
  constructor() {
    this.locale = "";
    this.localizedId = null;
    this.isInitialized = false;

    this.ep = [];
  }

  initAnimeEpisode(localizedId){
    if(!this.isInitialized){
        this.localizedId = localizedId;
        this.isInitialized = true;
    }
  }
  setLocale(locale){
    this.locale = locale;
  }
  addEpisode(episode){
    if(episode.subject_id.toString() === this.localizedId.toString()){
        let episodeData = {
            id: uniqueIdHelper.reverseNumericId(episode.id),
            name: episode.name,
            localizedName: episode.name_cn,
            description: episode.description,
            airdate: new Date(episode.airdate),
            duration: episode.duration,
            sort: episode.sort,
            episodeNumber: episode.episodeNumber,
            type: episode.type, //0表示正篇，1表示特别篇，2表示OP，3表示ED，4表示Trailer，5表示MAD，6表示其他
        }
        this.ep.push(episodeData);
        
    }
    
  }
  exportEpisodesToJSON(){
    return this.ep.filter(episode => [0,1,2,3,4,5,6].includes(episode.type));
  }
}
export default AnimeEpisodesData;