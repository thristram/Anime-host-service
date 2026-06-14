import uniqueIdHelper from '../helpers/uniqueIdHelper.js';

class AnimeEpisode {
    
    constructor(episode) {
        this.id = uniqueIdHelper.reverseNumericId(episode.id);
        this.name = episode.name;
        this.localizedName = episode.name_cn;
        this.description = episode.description;
        this.airdate = new Date(episode.airdate);
        this.duration = episode.duration;
        this.sort = Number(episode.sort);
        this.episodeNumber = episode.episodeNumber;
        this.type = episode.type; //0表示正篇，1表示特别篇，2表示OP，3表示ED，4表示Trailer，5表示MAD，6表示其他
    }

    
}

export default AnimeEpisode;