import uniqueIdHelper from '../helpers/uniqueIdHelper.js';

class AnimeEpisodesData {
  constructor() {
    this.locale = "";
    this.localizedId = null;
    this.isInitialized = false;

    this.ep = [];
    this.sp = [];
    this.op = [];
    this.ed = [];
    this.cm = [];
    this.mad = [];
    this.other = [];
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
        }
        switch(episode.type){
            case 0:
                this.ep.push(episodeData);
                break;
            case 1:
                this.sp.push(episodeData);
                break;
            case 2:
                this.op.push(episodeData);
                break;
            case 3:
                this.ed.push(episodeData);
                break;
            case 4:
                this.cm.push(episodeData);
                break;
            case 5:
                this.mad.push(episodeData);
                break;
            case 6:
                this.other.push(episodeData);
                break;
            default:
                this.other.push(episodeData);
                break;
        }

    }
    
  }
  exportEpisodesToJSON(){
    return this.ep.sort((a, b) => a.sort - b.sort);
  }
}
export default AnimeEpisodesData;