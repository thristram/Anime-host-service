//Libraries
import fs from "fs/promises";
import path from "path";

//Helpers
import keywordHelper from "../helpers/keywordHelper.js";
import uniqueIdHelper from "../helpers/uniqueIdHelper.js";
import fileHelper from "../helpers/fileHelper.js";

//DB Models
import Anime from "../../models/Anime.js";
import AnimeFileKeywords from "../../models/AnimeFileKeywords.js";
import AnimeFile from "../data_models/AnimeFile.js";

//Data Managers
import AnimeManager from "./AnimeManager.js";

class FileManager {
    constructor(pathList) {
        this.fileList = {};
        this.pathList = pathList;

        for(let key in this.pathList){
            if(!fileHelper.isValidPath(this.pathList[key])){
                throw new Error(`FileManager: Invalid path ${this.pathList[key]}`);
            }
        }

        this.videoExtension = [".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm"];
        this.subtitleExtension = [".srt", ".ass", ".vtt", ".ssa", ".sup", ".sub"];
        this.audioExtension = [".mp3", ".aac", ".flac", ".m4a", ".ogg", ".wav", ".wma"];
        this.imageExtension = [".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp"];
        this.documentExtension = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"];
        this.otherExtension = [".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".iso", ".dmg", ".exe", ".msi", ".deb", ".rpm", ".jar", ".war", ".ear"];

        this.animeFileList = [];
        this.animeFiles = {};
    }

    initForIcomingAnime(){
        const pathRequired = ["sourcePath", "remotePath", "storagePath", "archivePath", "storageNSFWPath", "remoteIncomingPath", "remoteTempPath", "archiveTempPath"];
        
        for(let pathKey of pathRequired){
            if(!this.pathList[pathKey]){
                throw new Error(`FileManager.initForIcomingAnime: Path ${pathKey} not found`);
            }
        }

    }

    getPath(pathKey){
        if(!this.pathList[pathKey]){
            throw new Error(`FileManager.getPath: Path ${pathKey} not found`);
        }
        return this.pathList[pathKey];
    }

    getStoragePath(animeData){
        return animeData.nsfwFolder ? this.getPath("storageNSFWPath") : this.getPath("storagePath");
    }
    

    async getPreferredFileNameFromPath(dirPath){
        // list all files in the directory
        let files = await this.listVideoFiles(dirPath);
        let fileNameArray = Object.keys(files).map(key => files[key].name);

        // get anime id from file name
        let animeNameToId = await this.getAnimeIdFromFileName(fileNameArray);
        let animeIds = Object.values(animeNameToId).map(item => item.animeId);

        // get anime data by anime ids
        let animeManager = new AnimeManager();
        await animeManager.getAnimeByAnimeIds(animeIds);
        let animeDataList = animeManager.animeDataList;

        for(let key in files){
            if(animeNameToId.hasOwnProperty(key)){
                // Init AnimeFile Object
                const animeFile = new AnimeFile();
                animeFile.setDownloadPaths({
                    sourcePath: this.getPath("sourcePath"),
                    remotePath: this.getPath("remotePath"),
                    storagePath: this.getPath("storagePath"),
                    archivePath: this.getPath("archivePath"),
                    storageNSFWPath: this.getPath("storageNSFWPath"),
                    remoteIncomingPath: this.getPath("remoteIncomingPath"),
                    remoteTempPath: this.getPath("remoteTempPath"),
                    archiveTempPath: this.getPath("archiveTempPath")
                });
                animeFile.initFromKeywordSearch(
                    key, 
                    animeNameToId[key].animeId, 
                    animeNameToId[key].offset, 
                    animeNameToId[key].isPreferred,
                    animeDataList[animeNameToId[key].animeId]
                );
                animeFile.initFromFileInfo(
                    files[key].name, 
                    files[key].fullPath, 
                    files[key].extension, 
                    files[key].size, 
                    files[key].modifiedAt
                );

                // Add AnimeFile Object to List and Dictionary
                this.animeFileList.push(key)
                this.animeFiles[key] = animeFile;

                // Add Tasks
                await animeFile.addTask("storage");
                await animeFile.addTask("archive");
                await animeFile.addTask("remote");
            

            }
        }
        let pathExist = {}
        for(let key in this.pathList){
            pathExist[key] = await fileHelper.folderExists(this.pathList[key]);
        }

        return {pathExist: pathExist, files: this.exportFilesJSON()};

    }
    async validatePathList(){
        let pathExist = {}
        for(let key in this.pathList){
            pathExist[key] = {
                path: this.pathList[key],
                exist: await fileHelper.folderExists(this.pathList[key])
            } 
        }
        return pathExist;
    }

    exportFilesJSON(){
        return Object.values(this.animeFiles).map(file => file.toJSON());
    }

    /**
     * Recursively list all video files under sourcePath (or a provided directory).
     * @param {string} [dirPath] Optional override; defaults to this.sourcePath.
     * @param {{ recursive?: boolean }} [options]
     * @returns {Promise<Array<{ name: string, fullPath: string, extension: string, size: number, modifiedAt: Date }>>}
     */
    async listVideoFiles(dirPath = this.getPath("sourcePath"), { recursive = true } = {}){
        if (!dirPath) {
            throw new Error("FileManager.listVideoFiles: sourcePath is not set");
        }

        const videoExts = new Set(this.videoExtension.map((ext) => ext.toLowerCase()));
        const results = {};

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
                    let key = uniqueIdHelper.generateKeyFromString(entry.name);
                    results[key] = {
                        name: entry.name,
                        fullPath,
                        extension: ext,
                        size: stat.size,
                        modifiedAt: stat.mtime,
                    };
                    

                } catch (error) {
                    console.error(`FileManager.listVideoFiles: cannot stat ${fullPath}`, error.message);
                }
            }
        };

        await walk(dirPath);
        return results;
    }

    async getAnimeIdFromFileName(filenames){
        // 1. 修改查询写法
        const matchedDocs = await AnimeFileKeywords.find({
            $expr: {
                $anyElementTrue: {
                    $map: {
                        input: filenames,
                        as: "fname",
                        in: { 
                            $gt: [ { $indexOfCP: [ "$$fname", "$keyword" ] }, -1 ] 
                        }
                    }
                }
            }
        })
        .select({ keyword: 1, animeId: 1, offset: 1, isPreferred: 1 }) // 用 select 代替 project
        .lean(); // 用 lean() 代替 toArray()，直接返回纯 JS 对象，速度极快

        // 【一个小优化点】：把查出来的关键词按长度“从长到短”排序
        // 这样能防止短关键词错误地优先匹配（例如文件名有 "火影忍者疾风传"，应该匹配 "火影忍者疾风传" 而不是 "火影"）
        const sortedDocs = matchedDocs.sort((a, b) => b.keyword.length - a.keyword.length);
        
        // 2. 回到 JS 中做最后的分组归类
        const results = {};
        for (const name of filenames) {
            // 找到哪一个数据库关键词被包含在了当前文件名里
            const matched = sortedDocs.find(doc => name.includes(doc.keyword));
            const key = uniqueIdHelper.generateKeyFromString(name);
            if(matched){
                results[key] = {
                    animeId : matched ? matched.animeId : null,
                    offset : matched ? matched.offset : 0,
                    isPreferred : matched ? matched.isPreferred : false,
                }
            }
        }
        return results;
    }
}

export default FileManager;