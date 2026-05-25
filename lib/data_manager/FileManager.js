import fs from "fs/promises";
import path from "path";
import keywordHelper from "../helpers/keywordHelper.js";

class FileManager {
    constructor() {
        this.fileList = {};
        this.sourcePath = "";
        this.destinationPath = "";
        this.remotePath = "";

        this.videoExtension = [".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm"];
        this.subtitleExtension = [".srt", ".ass", ".vtt", ".ssa", ".sup", ".sub"];
        this.audioExtension = [".mp3", ".aac", ".flac", ".m4a", ".ogg", ".wav", ".wma"];
        this.imageExtension = [".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp"];
        this.documentExtension = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"];
        this.otherExtension = [".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".iso", ".dmg", ".exe", ".msi", ".deb", ".rpm", ".jar", ".war", ".ear"];
    }

    async listFiles(dirPath){
        return 1;
    }

    /**
     * Recursively list all video files under sourcePath (or a provided directory).
     * @param {string} [dirPath] Optional override; defaults to this.sourcePath.
     * @param {{ recursive?: boolean }} [options]
     * @returns {Promise<Array<{ name: string, fullPath: string, extension: string, size: number, modifiedAt: Date }>>}
     */
    async listVideoFiles(dirPath = this.sourcePath, { recursive = true } = {}){
        if (!dirPath) {
            throw new Error("FileManager.listVideoFiles: sourcePath is not set");
        }

        const videoExts = new Set(this.videoExtension.map((ext) => ext.toLowerCase()));
        const results = [];

        const walk = async (currentDir) => {
            let entries;
            try {
                entries = await fs.readdir(currentDir, { withFileTypes: true });
            } catch (error) {
                console.error(`FileManager.listVideoFiles: cannot read ${currentDir}`, error.message);
                return;
            }

            for (const entry of entries) {
                const fullPath = path.join(currentDir, entry.name);

                if (entry.isDirectory()) {
                    if (recursive) await walk(fullPath);
                    continue;
                }

                if (!entry.isFile()) continue;

                const ext = path.extname(entry.name).toLowerCase();
                if (!videoExts.has(ext)) continue;

                try {
                    const stat = await fs.stat(fullPath);
                    results.push({
                        name: entry.name,
                        fullPath,
                        extension: ext,
                        size: stat.size,
                        modifiedAt: stat.mtime,
                        episodeNumber: keywordHelper.getEpisodeNumberFromFileName(entry.name),
                    });
                } catch (error) {
                    console.error(`FileManager.listVideoFiles: cannot stat ${fullPath}`, error.message);
                }
            }
        };

        await walk(dirPath);
        return results;
    }
}

export default FileManager;