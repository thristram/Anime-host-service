//Libraries
import fs from "fs/promises";
import { createReadStream } from "fs";
import path from "path";

class FileHelper {
    constructor() {
        
    }
    /**
     * Check whether the given path exists and is a directory.
     * @param {string} dirPath
     * @returns {Promise<boolean>}
     */
    async folderExists(dirPath){
        
        
        if (!dirPath || typeof dirPath !== 'string') return false;
        try {
            const stat = await fs.stat(dirPath);
            return stat.isDirectory();
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
            console.error(`FileManager.folderExists: cannot stat ${dirPath}`, error.message);
            return false;
        }
    }

    appendZeroPadding(number, padding){
        return String(number).padStart(padding, '0');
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
     * 【4月】一脸嫌弃表情的妹子给你看胖次R 05.mp4 return 5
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

        // 7. Trailing episode number (e.g. "标题 05", "标题 R 05") — not 【4月】 (no closing bracket after digits)
        match = name.match(/[\s_\-](\d{1,3})(?:v\d+)?$/);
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

    /**
     * Validate whether a string looks like a Unix/Linux local path.
     * @param {string} pathStr
     * @returns {boolean}
     */
    isValidPath(pathStr) {
        if (!pathStr || typeof pathStr !== 'string') return false;
        if (pathStr.includes('\0')) return false;
        if (/^[a-zA-Z]:[\\/]/.test(pathStr)) return false;
        if (pathStr.includes('\\')) return false;

        const normalized = path.posix.normalize(pathStr.trim());
        if (!normalized || normalized === '.') return false;

        const segments = normalized.split('/');
        for (const segment of segments) {
            if (segment.length > 255) return false;
        }

        return true;
    }

    /**
     * Check whether a file exists at the given path.
     * @param {string} filePath
     * @returns {Promise<boolean>}
     */
    async fileExist(filePath) {
        if (!this.isValidPath(filePath)) return false;
        try {
            const stat = await fs.stat(filePath);
            return stat.isFile();
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
            console.error(`FileHelper.fileExist: cannot stat ${filePath}`, error.message);
            return false;
        }
    }

    /**
     * Compare two files by size and XOR hash.
     * @param {string} sourcePath
     * @param {string} destinationPath
     * @returns {Promise<{ isSame: boolean, source: object|null, destination: object|null }>}
     */
    async fileSame(sourcePath, destinationPath) {
        const emptyResult = { isSame: false, source: null, destination: null };

        if (!this.isValidPath(sourcePath) || !this.isValidPath(destinationPath)) {
            return emptyResult;
        }

        let source;
        let destination;
        try {
            source = await this.getFileMetadata(sourcePath);
        } catch (error) {
            console.error(`FileHelper.fileSame: cannot read source ${sourcePath}`, error.message);
            return emptyResult;
        }

        try {
            destination = await this.getFileMetadata(destinationPath);
        } catch (error) {
            console.error(`FileHelper.fileSame: cannot read destination ${destinationPath}`, error.message);
            return { isSame: false, source, destination: null };
        }

        const isSame = source.size === destination.size;
        return { isSame, source, destination };
    }

    async getFileMetadata(filePath) {
        const stat = await fs.stat(filePath);
        if (!stat.isFile()) {
            throw new Error(`${filePath} is not a file`);
        }

        return {
            name: path.basename(filePath),
            fullPath: filePath,
            extension: path.extname(filePath).toLowerCase(),
            size: stat.size,
            modifiedAt: stat.mtime,
        };
    }

    async computeXORHash(filePath) {
        return new Promise((resolve, reject) => {
            let hash = 0;
            const stream = createReadStream(filePath);

            stream.on('data', (chunk) => {
                for (let i = 0; i < chunk.length; i++) {
                    hash ^= chunk[i];
                }
            });

            stream.on('end', () => resolve(hash.toString(16).padStart(2, '0')));
            stream.on('error', reject);
        });
    }
}

export default new FileHelper();