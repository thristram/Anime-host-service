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

}

let keywordHelper = new KeywordHelper();
export default keywordHelper;