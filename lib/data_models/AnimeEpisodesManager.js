import AnimeEpisode from './AnimeEpisode.js';

class AnimeEpisodesManager {
  constructor() {
    this.subjectId = null;
    this.isInitialized = false;
    this.ep = [];
  }

  initAnimeEpisode(subjectId) {
    if (!this.isInitialized) {
      this.subjectId = subjectId;
      this.isInitialized = true;
    }
  }

  setEpisodes(episodes = []) {
    this.ep = episodes.map((ep) => new AnimeEpisode(ep));
  }

  addEpisode(episode) {
    this.ep.push(new AnimeEpisode(episode));
  }

  getEpisodeByTMDBEpisodeNumberAndOffset(tmdbEpisodeNumber, offset = 0) {
    const targetSort = Number(tmdbEpisodeNumber) + Number(offset || 0);
    return this.ep.find((episode) => episode.sort === targetSort && episode.type === 0)
      || this.ep.find((episode) => episode.epNumber === Number(tmdbEpisodeNumber) && episode.type === 0)
      || null;
  }

  exportEpisodesToJSON() {
    return this.ep.filter((episode) => [0, 1, 2, 3, 4, 5, 6].includes(episode.type));
  }
}

export default AnimeEpisodesManager;
