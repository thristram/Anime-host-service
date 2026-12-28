import Parser from 'rss-parser';
import MikananiHttpClient from '../../http_callers/MikananiHttpClient.js';
import AnimeFileKeywords from '../../models/AnimeFileKeywords.js';
import AnimePreference from '../../models/AnimePreference.js';
import fileHelper from '../helpers/fileHelper.js';
import { MIKANANI_RSS_URL } from '../defaults.js';

const ANIME_TRACKERS = [
  'http://t.nyaatracker.com/announce',
  'http://tracker.kamigami.org:2710/announce',
  'http://share.camoe.cn:8080/announce',
  'http://opentracker.acgnx.se/announce',
  'http://anidex.moe:6969/announce',
  'http://t.acg.rip:6699/announce',
  'https://tr.bangumi.moe:9696/announce',
  'udp://tr.bangumi.moe:6969/announce',
  'http://open.acgtracker.com:1096/announce',
  'udp://tracker.opentrackr.org:1337/announce',
];

const mikananiRssParser = new Parser({
  customFields: {
    item: ['torrent'],
  },
});

class TorrentManager {
  constructor(rssUrl) {
    this.rssUrl = rssUrl || MIKANANI_RSS_URL;
  }

  /**
   * Fetch Mikanani RSS XML, match titles against MongoDB AnimeFileKeywords,
   * enrich with AnimePreference naming fields, and emit download-ready entries
   * without any runtime dependency on AKS or the local filesystem.
   */
  async getFileListFromMikananiRSS({
    rssClient = MikananiHttpClient,
    keywordModel = AnimeFileKeywords,
    preferenceModel = AnimePreference,
  } = {}) {
    const response = await rssClient.getRSS(this.rssUrl);
    if (!response?.success) {
      return null;
    }

    const parsedRSS = await this.parseMikananiRSS(response.data);
    if (parsedRSS.length === 0) {
      return [];
    }

    const keywords = await keywordModel
      .find({})
      .select({ keyword: 1, animeId: 1, offset: 1, isPreferred: 1, _id: 0 })
      .lean();
    const sortedKeywords = [...keywords].sort(
      (a, b) => String(b.keyword || '').length - String(a.keyword || '').length
    );

    const matchedEntries = [];
    const matchedAnimeIds = new Set();

    for (const item of parsedRSS) {
      if (!item.title) continue;
      const matched = sortedKeywords.find((doc) => doc.keyword && item.title.includes(doc.keyword));
      if (!matched) continue;
      const animeId = String(matched.animeId);
      matchedAnimeIds.add(animeId);
      matchedEntries.push({ item, matched, animeId });
    }

    if (matchedEntries.length === 0) {
      return [];
    }

    const prefs = await preferenceModel
      .find({ aksSubjectId: { $in: [...matchedAnimeIds] } })
      .select({ _id: 0, aksSubjectId: 1, preferredFileName: 1, preferredFolderPath: 1 })
      .lean();
    const prefsById = new Map(prefs.map((doc) => [String(doc.aksSubjectId), doc]));

    return matchedEntries.map(({ item, matched, animeId }) => {
      const id = fileHelper.generateKeyFromString(item.title);
      const magnet = this.convertTorrentLinkToMagnetLink(item.torrentUrl);
      const episodeNumber = item.episodeNumber ?? fileHelper.getEpisodeNumberFromFileName(item.title);
      const offset = Number(matched.offset) || 0;
      const adjustedEp = episodeNumber !== null ? Number(episodeNumber) + offset : null;
      const epStr = adjustedEp !== null && Number.isFinite(adjustedEp)
        ? ` ${fileHelper.appendZeroPadding(adjustedEp, 2)}`
        : '';

      const pref = prefsById.get(animeId);
      const baseName = pref?.preferredFileName || item.title;
      const preferredFileName = pref?.preferredFileName
        ? `${pref.preferredFileName}${adjustedEp !== null && Number.isFinite(adjustedEp) ? fileHelper.appendZeroPadding(adjustedEp, 2) : ''}.mkv`
        : item.title;

      const task = {
        id: `${id}-downloadtorrent-torrent`,
        type: 'torrent',
        initialized: Boolean(magnet),
        pathExist: true,
        sourcePath: magnet || '',
        destinationPath: '',
        command: magnet || '',
      };

      return {
        id,
        name: item.title,
        displayName: `${baseName}${epStr}`,
        fullPath: magnet,
        extension: '.mkv',
        size: item.contentLength || 0,
        modifiedAt: item.pubDate,
        episodeNumber,
        offset,
        animeId,
        isPreferred: Boolean(matched.isPreferred),
        preferredFileName,
        preferredFolderPath: pref?.preferredFolderPath || '',
        episodeId: null,
        tasks: [task],
        commands: magnet ? [magnet] : [],
      };
    });
  }

  convertTorrentLinkToMagnetLink(torrentUrl) {
    if (!torrentUrl || typeof torrentUrl !== 'string') return null;
    const hashMatch = torrentUrl.match(/[a-fA-F0-9]{40}/);
    if (!hashMatch) return null;

    const infoHash = hashMatch[0];
    const trParams = ANIME_TRACKERS.map((tr) => `&tr=${encodeURIComponent(tr)}`).join('');
    return `magnet:?xt=urn:btih:${infoHash}${trParams}`.toLowerCase();
  }

  /**
   * Parse Mikanani RSS XML into an array of torrent items.
   * @param {string} rss
   * @returns {Promise<Array<object>>}
   */
  async parseMikananiRSS(rss) {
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
}

export default TorrentManager;
