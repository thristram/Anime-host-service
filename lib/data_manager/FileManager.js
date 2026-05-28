//Libraries
import fs from "fs/promises";
import path from "path";

//Helpers
import keywordHelper from "../helpers/keywordHelper.js";
import uniqueIdHelper from "../helpers/uniqueIdHelper.js";

//DB Models
import Anime from "../../models/Anime.js";
import AnimeFileKeywords from "../../models/AnimeFileKeywords.js";

//Data Managers
import AnimeManager from "./AnimeManager.js";

class FileManager {
    constructor({sourcePath, remotePath, storagePath, archivePath, storageNSFWPath, remoteIncomingPath, remoteTempPath, archiveTempPath}) {
        this.fileList = {};
        this.sourcePath = sourcePath;
        this.storagePath = storagePath;
        this.remotePath = remotePath;
        this.remoteIncomingPath = remoteIncomingPath || this.remotePath + "/incoming";
        this.archivePath = archivePath;
        this.storageNSFWPath = storageNSFWPath;
        this.remoteTempPath = remoteTempPath;
        this.archiveTempPath = archiveTempPath;

        this.videoExtension = [".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm"];
        this.subtitleExtension = [".srt", ".ass", ".vtt", ".ssa", ".sup", ".sub"];
        this.audioExtension = [".mp3", ".aac", ".flac", ".m4a", ".ogg", ".wav", ".wma"];
        this.imageExtension = [".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp"];
        this.documentExtension = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"];
        this.otherExtension = [".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".iso", ".dmg", ".exe", ".msi", ".deb", ".rpm", ".jar", ".war", ".ear"];
    }

    getStoragePath(animeData){
        return animeData.nsfwFolder ? this.storageNSFWPath : this.storagePath;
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
        let animeDataList = animeManager.animeDataList

        let commandList = [];

        for(let key in files){
            if(animeNameToId.hasOwnProperty(key)){
                const animeId = animeNameToId[key].animeId;
                const origionalFileName = files[key].name;
                const offset = parseInt(animeNameToId[key].offset);
                const isPreferred = animeNameToId[key].isPreferred || false;
                const animeData = animeDataList[animeId];
                const extension = files[key].extension;
                const episodeNumber = parseInt(files[key].episodeNumber);
                
                const preferredFolderPath = animeData.preferredFolderPath;
                const preferredFileName = this.assamblePreferredFileName(animeData.getPreferredFileName(), episodeNumber, offset, extension);

                files[key].animeId = animeId;
                files[key].isPreferred = isPreferred;
                files[key].preferredFileName = preferredFileName;
                files[key].preferredFolderPath = preferredFolderPath;
                files[key].offset = offset;

                files[key].steps = [
                    await this.checkPathExistsAndAssamblePath("storage", files[key], animeData),
                    await this.checkPathExistsAndAssamblePath("archive", files[key], animeData),
                    await this.checkPathExistsAndAssamblePath("remote", files[key], animeData),
                ]
                

                let outputCommands = this.processCommand(files[key]);

                files[key].steps = outputCommands.steps;
                files[key].commands = outputCommands.commands;
                commandList.push(...outputCommands.commands);

            }
        }

        return {commands: commandList, files: files};

    }
    processCommand(fileObject){
        let commands = [];
        let steps = fileObject.steps;

        for(let key in steps){
            if(steps[key].initialized && steps[key].pathExist){
                const type = steps[key].type
                const path = steps[key].path
                let command = "";
                switch(type){
                    
                    case "storage":
                        command = `cp '${fileObject.fullPath}' '${path}'`;
                        break;
                    case "archive":
                        command = `mv '${fileObject.fullPath}' '${path}'`;
                        break;
                    case "remote":
                        command = `mv '${this.remoteIncomingPath}/${fileObject.name}' '${path}'`;
                        break;
                    default:
                        break;
                }
                commands.push(command);
                fileObject.steps[key].command = command;
            }
        }
        return {steps: fileObject.steps, commands: commands};

        
    }
    

    assamblePreferredFileName(preferredFileName, episodeNumber, offset, extension){
        const totalNumber = Number(episodeNumber) + Number(offset || 0);
        const paddedNumber = Number.isFinite(totalNumber)
            ? String(totalNumber).padStart(2, '0')
            : `${episodeNumber}`;

        return `${preferredFileName}${paddedNumber}${extension}`;
    }
   
    assamblePathWithPreferredFileName(path, preferredFileName){
        return `${path}/${preferredFileName}`;
    }
    assamblePath(path, preferredFolderPath){
        return `${path}${preferredFolderPath}`;
    }
   
    async checkPathExistsAndAssamblePath(type, fileObject, animeData){

        let path = ""
        let preferredFolderPath = fileObject.preferredFolderPath;
        let preferredFileName = fileObject.preferredFileName;
        let result = {
            initialized: false,
            pathExist: false,
            type: type,
            path: undefined,
            intendedPath: undefined
        }

        switch(type){
            case "storage":
                path = this.getStoragePath(animeData);
                break;
            case "archive":
                path = this.archivePath;
                break;
            case "remote":
                path = this.remotePath;
                preferredFileName = fileObject.name;
                break;
            default:
                return result
        }
        

        if(!path || !preferredFolderPath || !preferredFileName){
            result.initialized = false;
            return result;

        }
        // split the preferred path and remove the empty strings
        const preferredPath = preferredFolderPath.split("/").filter(Boolean);
        result.intendedPath = this.assamblePath(path, preferredFolderPath)


        if(type === "remote" && !fileObject.isPreferred){
            result.intendedPath = this.remoteTempPath;
        }   else if(type === "archive" && !fileObject.isPreferred){
            result.intendedPath = this.archiveTempPath;
        }

        
        if(preferredPath.length < 1){
            return result;
        }   else if (preferredPath.length < 2){
            if(await this.folderExists(result.intendedPath)){
                result.initialized = true;
                result.pathExist = true;
                result.path = this.assamblePathWithPreferredFileName(result.intendedPath, preferredFileName)
                return result;
            }
        }   else    {
            const pathWithEpisode = this.assamblePath(path, `/${preferredPath[preferredPath.length - 1]}`)

            const pathWithSeasonExist = await this.folderExists(result.intendedPath);
            const pathWithEpisodeExist = await this.folderExists(pathWithEpisode);

            if(pathWithSeasonExist || pathWithEpisodeExist){
                result.initialized = true;
                result.pathExist = true;
                result.path = result.path = this.assamblePathWithPreferredFileName(pathWithEpisodeExist ? pathWithEpisode : result.intendedPath, preferredFileName)
                return result;

            }   else    {
                return result
            }
        }
        return result
        
        
        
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
                        episodeNumber: keywordHelper.getEpisodeNumberFromFileName(entry.name),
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