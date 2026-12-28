class FileHelper {
  appendZeroPadding(number, padding) {
    return String(number).padStart(padding, '0');
  }

  /**
   * Deterministically hash a string into a short, safe object key.
   * Uses 64-bit FNV-1a over UTF-8 bytes so Unicode titles stay stable.
   *
   * @param {string} str
   * @returns {string}
   */
  generateKeyFromString(str) {
    if (str === undefined || str === null) return 'k_0';
    const input = String(str);

    const FNV_OFFSET = 0xcbf29ce484222325n;
    const FNV_PRIME = 0x100000001b3n;
    const MASK_64 = 0xffffffffffffffffn;

    const bytes = new TextEncoder().encode(input);
    let hash = FNV_OFFSET;
    for (let i = 0; i < bytes.length; i++) {
      hash ^= BigInt(bytes[i]);
      hash = (hash * FNV_PRIME) & MASK_64;
    }

    return `k_${hash.toString(36)}`;
  }

  /**
   * Extract episode number from common anime release filename conventions.
   * @param {string} filename
   * @returns {number|null}
   */
  getEpisodeNumberFromFileName(filename) {
    if (!filename || typeof filename !== 'string') return null;

    const name = filename.replace(/\.[^.]+$/, '');

    // 1. SxxEyy (e.g. S01E07)
    let match = name.match(/[Ss]\d{1,2}[Ee](\d{1,3})/);
    if (match) return parseInt(match[1], 10);

    // 2. 第NN集 / 第NN话 / 第NN話 / 第NN回
    match = name.match(/第\s*([零〇一二三四五六七八九十百千两\d]+)\s*[集话話回]/);
    if (match) {
      const n = this.parseChineseNumber(match[1]);
      if (n !== null) return n;
    }

    // 3. Bracketed number like [05] / [05v2] / 【05】
    match = name.match(/[\[【]\s*(\d{1,3})(?:v\d+)?\s*[\]】]/);
    if (match) return parseInt(match[1], 10);

    // 4. Star/separator wrapped: ★06★ (also ☆ ・ ‧)
    match = name.match(/[★☆・‧]\s*(\d{1,3})(?:v\d+)?\s*[★☆・‧]/);
    if (match) return parseInt(match[1], 10);

    // 5. Dash separated: " - 09" / " - 09v2"
    match = name.match(/[-–—]\s*(\d{1,3})(?:v\d+)?(?=[\s\[\(【]|$)/);
    if (match) return parseInt(match[1], 10);

    // 6. EP / E / Ep prefix
    match = name.match(/\b(?:EP|Ep|ep|E)\s*(\d{1,3})\b/);
    if (match) return parseInt(match[1], 10);

    // 7. Trailing episode number (e.g. "标题 05")
    match = name.match(/[\s_\-](\d{1,3})(?:v\d+)?$/);
    if (match) return parseInt(match[1], 10);

    return null;
  }

  /**
   * Parse Arabic digits or Chinese numerals into a number.
   * @param {string|number} str
   * @returns {number|null}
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

export default new FileHelper();
