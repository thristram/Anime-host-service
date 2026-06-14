import AnimeDownloadTask from "./AnimeDownloadTask.js";
import keywordHelper from "../helpers/keywordHelper.js";
import fileHelper from "../helpers/fileHelper.js";
import { FILE_TASK_TYPE } from "../enum.js";

class AnimeFile {
    constructor(fileManagerId) {
        this.id = 0;
        this.fileManagerId = fileManagerId;
        this.isPreferred = false;

        // Origional File Info
        this.name = "";
        this.fullPath = "";
        this.origionalFilePath = "";
        this.extension = "";
        this.size = 0;
        this.modifiedAt = new Date();
        this.episodeNumber = 0;

        // Destination Path
        this.preferredFileName = "";
        this.preferredFolderPath = "";
        this.offset = 0;

        // Anime Data
        this.animeId = 0;
        this.animeData = null;
        this.episode = null;
        // Paths
        this.sourcePath = "";
        this.storagePath = "";
        this.remotePath = "";
        this.remoteIncomingPath = "";
        this.archivePath = "";
        this.storageNSFWPath = "";
        this.remoteTempPath = "";
        this.archiveTempPath = "";

        // Tasks
        this.tasks = [];
    }

    initFromFileInfo(name, fullPath, extension, size, modifiedAt){
        this.name = name;
        this.fullPath = fullPath;
        this.origionalFilePath = this.getOrigionalFilePath();
        this.extension = extension;
        this.size = size;
        this.modifiedAt = modifiedAt;
        this.episodeNumber = fileHelper.getEpisodeNumberFromFileName(this.name);
        this.preferredFileName = this.assamblePreferredFileName();
    }

    initFromKeywordSearch(id, animeId, offset, isPreferred, animeData){
        this.id = id;
        this.animeId = animeId;
        this.offset = offset;
        this.isPreferred = isPreferred || false;
        this.animeData = animeData;
        this.preferredFolderPath = this.animeData.preferredFolderPath;
    }

    setDownloadPaths({sourcePath, remotePath, storagePath, archivePath, storageNSFWPath, remoteIncomingPath, remoteTempPath, archiveTempPath}){
        this.sourcePath = sourcePath;
        this.storagePath = storagePath;
        this.remotePath = remotePath;
        this.remoteIncomingPath = remoteIncomingPath || this.remotePath + "/incoming";
        this.archivePath = archivePath;
        this.storageNSFWPath = storageNSFWPath;
        this.remoteTempPath = remoteTempPath;
        this.archiveTempPath = archiveTempPath;
    }

    getPreferredFileNameWithExtension(){
        return this.preferredFileName;
    }
    getOrigionalFilePath(){
        return this.fullPath.split("/").slice(0, -1).join("/");
    }
    getTMDBEpisodeNumber(){
        return Number(this.episodeNumber) + Number(this.offset || 0);
    }
    getEpisodeObject(){
        console.log("getEpisodeObject", this.getTMDBEpisodeNumber(), this.animeData.tmdbEpisodeOffset);
        if(this.animeData){
            this.episode = this.animeData.episodes.getEpisodeByTMDBEpisodeNumberAndOffset(this.getTMDBEpisodeNumber(), this.animeData.tmdbEpisodeOffset);
            return this.episode;
        }
        return null;
    }

    assamblePreferredFileName(){
        const preferredFileName = this.animeData.getPreferredFileName();
        console.log(this.getTMDBEpisodeNumber(), this.episodeNumber, this.offset);
        return `${preferredFileName}${fileHelper.appendZeroPadding(this.getTMDBEpisodeNumber(), 2)}${this.extension}`;
    }
    getDisplayName(){
        return `${this.animeData.getNormalizedName()} S${fileHelper.appendZeroPadding(Number(this.animeData.tmdbSeasonId), 2)}E${fileHelper.appendZeroPadding(Number(this.episodeNumber) + Number(this.offset || 0), 2)}`;
    }
    addTaskOld(task){
        this.tasks.push(task);
    }

    async getPathWithSeriesOrSeason(basePath, fullPath = false, deepCheck = true){
        // split the preferred path and remove the empty strings
        let preferredPath = this.preferredFolderPath.split("/").filter(Boolean);

        if (fullPath) {
            return `${basePath}/${preferredPath.join("/")}`;
        }

        if(preferredPath.length < 1){
            return null;
        }   else if (preferredPath.length < 2){
            return `${basePath}/${preferredPath.join("/")}`;
        }
        

        // For Storages
        const pathWithSeriesAndSeason = preferredPath.join("/")
        const pathWithSeason = preferredPath.slice(1).join("/")
        if (deepCheck)    {
            console.log(preferredPath);
            
            if(await fileHelper.folderExists(pathWithSeason)){
                return `${basePath}/${pathWithSeason}`;
            }   else if(await fileHelper.folderExists(pathWithSeriesAndSeason)){
                return `${basePath}/${pathWithSeriesAndSeason}`;
            }

            return `${basePath}/${preferredPath.join("/")}`;
            
        }
        return `${basePath}/${pathWithSeason ?? pathWithSeriesAndSeason}`;
        console.log(pathWithSeries, pathWithSeason);
    }

    async getDestinationStoragePath(){
        return this.animeData.nsfwFolder ? await this.getPathWithSeriesOrSeason(this.storageNSFWPath, true, false) : await this.getPathWithSeriesOrSeason(this.storagePath, true, false);
    }
    async getDestinationArchivePath(){
        return this.isPreferred ? await this.getPathWithSeriesOrSeason(this.archivePath, false, false) : this.archiveTempPath;
    }
    async getDestinationRemotePath(){
        return this.isPreferred ? await this.getPathWithSeriesOrSeason(this.remotePath, false, false) : this.remoteTempPath;
    }

    async addTask(fileManagerType, type){
        console.log("addTask", fileManagerType, type);
        const task = new AnimeDownloadTask(this.id, fileManagerType, type);
        let sourcePath = this.origionalFilePath;
        let destinationPath = "";
        switch(type){
            case FILE_TASK_TYPE.STORAGE:
                destinationPath = await this.getDestinationStoragePath();
                break;
            case FILE_TASK_TYPE.ARCHIVE:
                destinationPath = await this.getDestinationArchivePath();
                break;
            case FILE_TASK_TYPE.REMOTE:
                sourcePath = this.remoteIncomingPath;
                destinationPath = await this.getDestinationRemotePath();
                break;
            case FILE_TASK_TYPE.COLLECTION:
                destinationPath = this.isPreferred ? "4" : "1";
                break;
            case FILE_TASK_TYPE.TORRENT:
                sourcePath = this.fullPath;
                task.setTorrentTask(sourcePath, true);
                break;
        }

        if(![FILE_TASK_TYPE.COLLECTION, FILE_TASK_TYPE.TORRENT].includes(type)){
            await task.setPath({sourcePath, destinationPath}, {sourceName: this.name, destinationName: this.getPreferredFileNameWithExtension()});
        }
        this.tasks.push(task);
    }

   

    exportDBObject(){
        let tasks = []
        for(let task of this.tasks){
            tasks.push({
                id: task.id,
                fileManagerId: this.fileManagerId,
                fileId: this.id,
                status: task.getStatus(),
                fileManagerType: task.fileManagerType,
                taskType: task.taskType,
                fileName: this.name,
                fullPath: this.fullPath,
                extension: this.extension,
                size: this.size,
                modifiedAt: this.modifiedAt,
                displayName: this.getDisplayName(),
                episodeNumber: this.episodeNumber,
                animeId: this.animeId,
                isPreferred: this.isPreferred,
                preferredFileName: this.getPreferredFileNameWithExtension(),
                episodeId: this.episode?.id ?? null,
                source: task.getFullSourcePath(),
                destination: task.getFullDestinationPath(),
                workerId: task.workerId,
                workerType: task.workerType,
                workerStatus: task.workerStatus,
                timestamp: new Date(),
            });

        }
        return tasks;
    }
    toJSON(){
        return {
            id: this.id,
            name: this.name,
            displayName: this.getDisplayName(),
            fullPath: this.fullPath,
            extension: this.extension,
            size: this.size,
            modifiedAt: this.modifiedAt,
            episodeNumber: this.episodeNumber,
            animeId: this.animeId,
            isPreferred: this.isPreferred,
            preferredFileName: this.getPreferredFileNameWithExtension(),
            preferredFolderPath: this.preferredFolderPath,
            episodeId: this.episode?.id ?? null,
            tasks: this.tasks.map(task => task.toJSON()),
            commands: this.tasks.map(task => task.getBashCommand()),
        }
    }
}

export default AnimeFile;