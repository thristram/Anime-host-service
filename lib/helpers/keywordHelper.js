class KeywordHelper {
    constructor() {
        this.keywords = [];
    }
    getBgmIdFromUrl(url){
        //lain.bgm.tv/r/400/pic/cover/l/11/05/498378_Gohth.jpg
        //https://bgm.tv/subject/498378
        if(url){
            const match = url.match(/(?:subject\/|\/)(\d+)(?:_[^\/]*)?(?:\.\w+)?$/)
            if(match){
                return match[1]
            }
        }
        return ''
    }
    getMikananiIdFromUrl(url){
        //https://mikanani.me/Home/Bangumi/3777
        if(url){
            const match = url.match(/\/Bangumi\/(\d+)/)
            if(match){
                return match[1]
            }
        }
        return ''
    }
    getKeywordFromName(name){
        return this.normalizeAnimeTitle(name)   
    }
    normalizeAnimeTitle(title) {
      return this.removeSuffixFromTitle(this.replaceSymbols(title)).trim();
    }

    removeSuffixFromTitle(title) {
      return title
      // Remove repeated spaces
      .replace(/\s+/g, " ")
      // Remove patterns like "第二季", "第三季", "第十二季"
      .replace(/第[一二三四五六七八九十百千\d]+季/g, "")
      // Remove "第2部分", "第3部"
      .replace(/第[一二三四五六七八九十百千\d]+(部分|部)/g, "")
      // Remove Arabic forms like "第2季"
      .replace(/第\d+季/g, "")
      // Remove standalone season words like "最终季" "柒" "叁之章"
      .replace(/(最终季|柒|肆|伍|陆|漆|捌|玖|拾|壹|贰|叁之章)/g, "")
      // Remove "第二季", "第三部" (without 第 prefix)
      .replace(/[一二三四五六七八九十百千\d]+季/g, "")
      .replace(/[一二三四五六七八九十百千\d]+部/g, "")
      .replace(/[一二三四五六七八九十百千\d]+部分/g, "")
      // Remove trailing "-" suffixes like "-明治剑客浪漫谭-" etc.
      .replace(/[-—–~]+\s*[^-—–~]+$/g, "")
      // Collapse spaces again
      .replace(/\s+/g, " ")
      // Trim extra space
      .trim();
    }

    replaceSymbols(str) {
      // Keep: A-Z, a-z, 0-9, CJK Unified Ideographs, Hiragana, Katakana
      // Replace everything else (including all symbols, punctuations, emoji, full-width forms)
      return str.replace(/[^\p{L}\p{N}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu, ' ');
    }

    /**
     * Remove special characters like (, ), ., ,, !, ?, brackets, punctuation, emoji, etc.
     * Keeps letters from any language (English, Japanese, Chinese, Korean, Cyrillic, etc.),
     * digits, and collapses removed runs into a single space.
     *
     * @param {string} str
     * @param {{ keepSpaces?: boolean }} [options] keepSpaces: when false, returns a string with no whitespace.
     * @returns {string}
     */
    removeSpecialCharacters(str, { keepSpaces = true } = {}) {
      if (!str || typeof str !== 'string') return '';

      // \p{L} = any letter in any script, \p{M} = combining marks (needed for diacritics/Korean), \p{N} = any number
      const cleaned = str.replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ');

      if (!keepSpaces) {
        return cleaned.replace(/\s+/g, '');
      }
      return cleaned.replace(/\s+/g, ' ').trim();
    }
      // Get filename extension from URL
    getFileExtensionFromUrl(url) {
        const filename = this.getFilenameFromUrl(url);
        if (!filename) return '';
        
        const lastDotIndex = filename.lastIndexOf('.');
        if (lastDotIndex !== -1 && lastDotIndex < filename.length - 1) {
            return filename.substring(lastDotIndex + 1).toLowerCase();
        }
        return '';
    }
    // Utility method to extract filename from URL
    getFilenameFromUrl(url) {
        if (!url || typeof url !== 'string') {
            return '';
        }
        
        try {
            // Handle URLs with query parameters or fragments
            const urlObj = new URL(url);
            const pathname = urlObj.pathname;
            
            // Split by '/' and get the last part (filename)
            const pathParts = pathname.split('/');
            const filename = pathParts[pathParts.length - 1];
            
            // Remove any URL encoding
            return decodeURIComponent(filename);
        } catch (error) {
            // If URL parsing fails, try simple string manipulation
            const lastSlashIndex = url.lastIndexOf('/');
            if (lastSlashIndex !== -1) {
                const filename = url.substring(lastSlashIndex + 1);
                // Remove query parameters and fragments
                const cleanFilename = filename.split('?')[0].split('#')[0];
                return decodeURIComponent(cleanFilename);
            }
            return '';
        }
    }

    //get episode number from filename
    /**
     * example
     * [LoliHouse] 加油！中村同学！！ / Ganbare! Nakamura-kun!! - 09 [WebRip 1080p HEVC-10bit AAC][简繁内封字幕].mkv return 9
     * [LoliHouse] 加油！中村同学！！ / Ganbare! Nakamura-kun!! - 09v2 [WebRip 1080p HEVC-10bit AAC][简繁内封字幕].mkv return 9
     * [ANi] Go for It Nakamurakun / 加油！中村同学！！ - 09 [1080P][Baha][WEB-DL][AAC AVC][CHT][MP4].mkv return 9
     * 【极影字幕·毁片党】灰原的第二轮青春新游戏 第08集 GB_CN AV1_opus 1080p.mp4 return 8
     * 六四位元字幕组★灰原同学重返过去，开启所向无敌的第二轮青春游戏 Haibara-kun no Tsuyokute Seishun New Game★06★1920x1080★AVC AAC MP4★繁体中文.mp4 return 6
     * 灰原同学重返过去，开启所向无敌的第二轮青春游戏「灰原くんの强くて青春ニューゲーム」Haibaras Teenage New Game S01E07 1080p 多国字幕.mp4 return 7
     * 【喵萌奶茶屋】★04月新番★[灰原君的青春二周目 / 灰原同学重返过去，开启所向无敌的第二轮青春游戏 / 灰原くんの强くて青春ニューゲーム / Haibara-kun no Tsuyokute Seishun New Game][05][1080p][简日双语].mp4  return 5
     * 喵萌奶茶屋】★04月新番★[灰原君的青春二周目 / 灰原同学重返过去，开启所向无敌的第二轮青春游戏 / 灰原くんの强くて青春ニューゲーム / Haibara-kun no Tsuyokute Seishun New Game][05v2][1080p][简日双语].mp4  return 5
     */
    getEpisodeNumberFromFileName(filename) {
      if (!filename || typeof filename !== 'string') return null;

      const name = filename.replace(/\.[^.]+$/, '');

      // 1. SxxEyy (e.g. S01E07)
      let match = name.match(/[Ss]\d{1,2}[Ee](\d{1,3})/);
      if (match) return parseInt(match[1], 10);

      // 2. 第NN集 / 第NN话 / 第NN話 (supports Arabic digits and Chinese numerals like 第二话)
      match = name.match(/第\s*([零〇一二三四五六七八九十百千两\d]+)\s*[集话話回]/);
      if (match) {
        const n = this.parseChineseNumber(match[1]);
        if (n !== null) return n;
      }

      // 3. Bracketed number like [05] / [05v2] / 【05】
      match = name.match(/[\[【]\s*(\d{1,3})(?:v\d+)?\s*[\]】]/);
      if (match) return parseInt(match[1], 10);

      // 4. Star/separator wrapped: ★06★ (also handle ☆ ・ ‧)
      match = name.match(/[★☆・‧]\s*(\d{1,3})(?:v\d+)?\s*[★☆・‧]/);
      if (match) return parseInt(match[1], 10);

      // 5. Dash separated: " - 09" / " - 09v2" (must be followed by space/bracket/EOL so it doesn't catch resolutions like 1080p)
      match = name.match(/[-–—]\s*(\d{1,3})(?:v\d+)?(?=[\s\[\(【]|$)/);
      if (match) return parseInt(match[1], 10);

      // 6. EP / E / Ep prefix: EP07 / E07
      match = name.match(/\b(?:EP|Ep|ep|E)\s*(\d{1,3})\b/);
      if (match) return parseInt(match[1], 10);

      return null;
    }

    /**
     * Parse a string that may contain Arabic digits or Chinese numerals into a number.
     * Supports: 一二三四五六七八九十百千零〇两 and Arabic digits.
     * Examples: "8" → 8, "二" → 2, "十二" → 12, "二十三" → 23, "一百零三" → 103
     */
    parseChineseNumber(str) {
      if (str === undefined || str === null) return null;
      const s = String(str).trim();
      if (!s) return null;

      if (/^\d+$/.test(s)) return parseInt(s, 10);

      const digitMap = {
        '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3,
        '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9,
      };

      let total = 0;
      let section = 0;
      let current = 0;
      let matched = false;

      for (const ch of s) {
        if (digitMap[ch] !== undefined) {
          current = digitMap[ch];
          matched = true;
        } else if (ch === '十') {
          section += (current || 1) * 10;
          current = 0;
          matched = true;
        } else if (ch === '百') {
          section += (current || 1) * 100;
          current = 0;
          matched = true;
        } else if (ch === '千') {
          section += (current || 1) * 1000;
          current = 0;
          matched = true;
        } else {
          return null;
        }
      }

      total += section + current;
      return matched ? total : null;
    }
}

let keywordHelper = new KeywordHelper();
export default keywordHelper;