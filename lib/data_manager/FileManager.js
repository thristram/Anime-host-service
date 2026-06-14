//Libraries
import fs from "fs/promises";
import path from "path";

// Manager Base
import FileNameManagerBase from "./FileNameManagerBase.js";

//Helpers
import keywordHelper from "../helpers/keywordHelper.js";
import uniqueIdHelper from "../helpers/uniqueIdHelper.js";
import fileHelper from "../helpers/fileHelper.js";

//DB Models
import Anime from "../../models/Anime.js";
import AnimeFileKeywords from "../../models/AnimeFileKeywords.js";
import AnimeScan from "../../models/AnimeScan.js";
import AnimeTasks from "../../models/AnimeTasks.js";
import AnimeFile from "../data_models/AnimeFile.js";

//Data Managers
import AnimeManager from "./AnimeManager.js";

//Enums
import { FILE_MANAGER_TYPE, FILE_MANAGER_STATUS, FILE_TASK_TYPE } from "../enum.js";

class FileManager extends FileNameManagerBase {
    constructor(type, dirPath = "", pathConfig = {}) {
        super(type);
        this.id = uniqueIdHelper.generateUUId();
        this.pathConfig = pathConfig;
        this.dirPath = dirPath;

        
        this.videoExtension = [".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm"];
        this.subtitleExtension = [".srt", ".ass", ".vtt", ".ssa", ".sup", ".sub"];
        this.audioExtension = [".mp3", ".aac", ".flac", ".m4a", ".ogg", ".wav", ".wma"];
        this.imageExtension = [".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp"];
        this.documentExtension = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"];
        this.otherExtension = [".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".iso", ".dmg", ".exe", ".msi", ".deb", ".rpm", ".jar", ".war", ".ear"];

        
        this.deletedFileManagerIds = [];

        this.validatePathConfig();
    }

    async initFromLatestFileManagerWithType(type){
        const animeScan = await AnimeScan.findOne({ type: type ?? this.type }).sort({ timestamp: -1 }).lean();
        if(animeScan){
            this.initFromDB(animeScan.dirPath, animeScan.pathConfig);
        }   else {
            throw new Error(`FileManager.initFromLatestFileManagerWithType: No file manager found for type ${type ?? this.type}`);
        }


    }

    initFromDB(pathConfig, dirPath){
        this.pathConfig = pathConfig;
        this.dirPath = dirPath;
        this.validatePathConfig();
    }

    initForIcomingAnime(){
        const pathRequired = ["sourcePath", "remotePath", "storagePath", "archivePath", "storageNSFWPath", "remoteIncomingPath", "remoteTempPath", "archiveTempPath"];
        
        for(let pathKey of pathRequired){
            if(!this.pathConfig[pathKey]){
                throw new Error(`FileManager.initForIcomingAnime: Path ${pathKey} not found`);
            }
        }

    }

    validatePathConfig(){
        for(let key in this.pathConfig){
            if(!fileHelper.isValidPath(this.pathConfig[key])){
                throw new Error(`FileManager: Invalid path ${this.pathConfig[key]}`);
            }
        }
    }

    getPath(pathKey){
        if(!this.pathConfig[pathKey]){
            throw new Error(`FileManager.getPath: Path ${pathKey} not found`);
        }
        return this.pathConfig[pathKey];
    }

    getStoragePath(animeData){
        return animeData.nsfwFolder ? this.getPath("storageNSFWPath") : this.getPath("storagePath");
    }

    async addFileMangerToDB(){
        this.deletedFileManagerIds = [];

        if (this.type === FILE_MANAGER_TYPE.CHECK) {
            return
        }

        // Check for stale scans and tasks
        const staleFilter = {
            type: this.type,
            status: FILE_MANAGER_STATUS.PENDING,
            timestamp: { $lt: new Date() },
        };

        const staleScans = await AnimeScan.find(staleFilter).select('id').lean();
        this.deletedFileManagerIds = staleScans.map((scan) => scan.id);

        if (this.deletedFileManagerIds.length > 0) {
            await AnimeScan.deleteMany({ id: { $in: this.deletedFileManagerIds } });
            await AnimeTasks.deleteMany({
                fileManagerId: { $in: this.deletedFileManagerIds },
            });

        }

        const record = await AnimeScan.create(this.exportDBObject());



        // Add tasks to DB
        let tasks = []
        for(let key in this.animeFiles){
            tasks.push(...this.animeFiles[key].exportDBObject());
        }
        console.log(tasks);
        await AnimeTasks.insertMany(tasks);

        return record;
    }
    
    

    async getPreferredFileNameFromPath(){
        
        await super.getAnimeInfoFromFileInfo();

        for(let key in this.animeFiles){
            const animeFile = this.animeFiles[key];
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

            // Add Tasks
            await animeFile.addTask(this.type, FILE_TASK_TYPE.STORAGE);
            await animeFile.addTask(this.type, FILE_TASK_TYPE.ARCHIVE);
            await animeFile.addTask(this.type, FILE_TASK_TYPE.REMOTE);
        }

        let pathExist = []
        for(let key in this.pathConfig){
            pathExist.push({
                pathId: key,
                path: this.pathConfig[key],
                exist: await fileHelper.folderExists(this.pathConfig[key])
            })
        }

        // Add fileManager to DB
        await this.addFileMangerToDB();


        return {pathExist: pathExist, files: this.exportFilesJSON()};

    }
    async validatePathList(){
        let pathExist = {}
        for(let key in this.pathConfig){
            pathExist[key] = {
                path: this.pathConfig[key],
                exist: await fileHelper.folderExists(this.pathConfig[key])
            } 
        }
        return pathExist;
    }

    async addAnimeFilesFromFileScan(){
        
    }

    

    exportDBObject(){
        return {
            id: this.id,
            type: this.type,
            pathConfig: this.pathConfig,
            fileScan: this.fileScan,
            status: FILE_MANAGER_STATUS.PENDING,
            dirPath: this.dirPath,
            timestamp: new Date(),
        };
    }

    /**
     * Recursively list all video files under sourcePath (or a provided directory).
     * @param {string} [dirPath] Optional override; defaults to this.sourcePath.
     * @param {{ recursive?: boolean }} [options]
     * @returns {Promise<Array<{ name: string, fullPath: string, extension: string, size: number, modifiedAt: Date }>>}
     */
    async listVideoFiles(dirPath = this.dirPath, { recursive = true } = {}){
        if (!dirPath) {
            throw new Error("FileManager.listVideoFiles: sourcePath is not set");
        }

        const videoExts = new Set(this.videoExtension.map((ext) => ext.toLowerCase()));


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
                    super.addFileToFileScan(entry.name, fullPath, ext, stat.size, stat.mtime);


                } catch (error) {
                    console.error(`FileManager.listVideoFiles: cannot stat ${fullPath}`, error.message);
                }
            }
        };

        await walk(dirPath);
        return this.fileScan;
    }



}

export default FileManager;