import Parser from "rss-parser";
import MikananiHttpClient from "../../http_callers/MikananiHttpClient.js";
import FileNameManagerBase from "./FileNameManagerBase.js";
import fileHelper from "../helpers/fileHelper.js";
import { FILE_TASK_TYPE } from "../enum.js";
import { MIKANANI_RSS_URL } from "../defaults.js";

const mikananiRssParser = new Parser({
  customFields: {
    item: ["torrent"],
  },
});

class TorrentManager extends FileNameManagerBase {
  constructor(rssUrl) {
    super("downloadtorrent");
    this.rssUrl = rssUrl || MIKANANI_RSS_URL;
    this.animeTrackers = [
      "http://t.nyaatracker.com/announce",
      "http://tracker.kamigami.org:2710/announce",
      "http://share.camoe.cn:8080/announce",
      "http://opentracker.acgnx.se/announce",
      "http://anidex.moe:6969/announce",
      "http://t.acg.rip:6699/announce",
      "https://tr.bangumi.moe:9696/announce",
      "udp://tr.bangumi.moe:6969/announce",
      "http://open.acgtracker.com:1096/announce",
      "udp://tracker.opentrackr.org:1337/announce"
  ];
  }

  async getFileListFromMikananiRSS(){
    const response = await MikananiHttpClient.getRSS(this.rssUrl);
    if(response.success){
      let parsedRSS = await this.parseMikananiRSS(response.data);
      
      for(let item of parsedRSS){
        super.addFileToFileScan(
          item.title, 
          this.convertTorrentLinkToMagnetLink(item.torrentUrl), 
          ".mkv", 
          item.contentLength, 
          item.pubDate
        );
        
      }

      await super.getAnimeInfoFromFileInfo();
      for(let key in this.animeFiles){
        const animeFile = this.animeFiles[key];
        console.log(animeFile.fullPath);
        await animeFile.addTask(this.type, FILE_TASK_TYPE.TORRENT);
      }

      return super.exportFilesJSON();
    }
    return null;
  }

  convertTorrentLinkToMagnetLink(torrentUrl){
    // 从 enclosure 的 url 属性中提取 hash
    const hashMatch = torrentUrl.match(/[a-fA-F0-9]{40}/);
    
    if (!hashMatch) return null;
    
    const infoHash = hashMatch[0];

    // 在 JS 拼接时加上它们
    const trParams = this.animeTrackers.map(tr => `&tr=${encodeURIComponent(tr)}`).join('');
    const magnetLink = `magnet:?xt=urn:btih:${infoHash}${trParams}`;

    return magnetLink.toLowerCase();
  }

  /**
   * Parse Mikanani RSS XML into an array of torrent items.
   * @param {string} rss
   * @returns {Promise<Array<object>>}
   */
  async parseMikananiRSS(rss){
    if (!rss || typeof rss !== 'string') return [];

    const feed = await mikananiRssParser.parseString(rss);
    const items = feed.items ?? [];

    return items.map((item) => this.mapMikananiRssItem(item));
  }

  mapMikananiRssItem(item) {
    const title = item.title ?? null;
    const link = item.link ?? null;
    const description = item.content ?? item.contentSnippet ?? item.summary ?? null;
    const torrent = item.torrent ?? {};

    const contentLength = parseInt(this.pickXmlValue(torrent.contentLength) ?? '', 10);
    const torrentPubDate = this.pickXmlValue(torrent.pubDate);
    const torrentLink = this.pickXmlValue(torrent.link);
    const enclosure = item.enclosure ?? {};

    const episodeHash = link?.match(/\/Home\/Episode\/([^/?#]+)/i)?.[1] ?? null;

    return {
      guid: item.guid ?? null,
      title,
      link,
      description,
      episodeHash,
      episodeNumber: fileHelper.getEpisodeNumberFromFileName(title),
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
      pubDate: torrentPubDate ? new Date(torrentPubDate) : (item.isoDate ? new Date(item.isoDate) : null),
      torrentLink: torrentLink ?? link,
      torrentUrl: enclosure.url ?? null,
      enclosureLength: enclosure.length ? parseInt(enclosure.length, 10) : null,
      enclosureType: enclosure.type ?? null,
    };
  }

  pickXmlValue(value) {
    if (Array.isArray(value)) return value[0] ?? null;
    return value ?? null;
  }

  async listTask(){
    return 1;
  }
}


export default TorrentManager;
