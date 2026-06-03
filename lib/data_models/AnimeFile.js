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
        this.episode = this.animeData.episodes.getEpisodeByTMDBEpisodeNumberAndOffset(this.episodeNumber, this.offset);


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
        return this.animeData ? this.animeData.episodes.getEpisodeByTMDBEpisodeNumberAndOffset(this.getTMDBEpisodeNumber(), this.animeData.tmdbEpisodeOffset) : null;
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

    getPathWithSeriesOrSeason(basePath){
        // split the preferred path and remove the empty strings
        const preferredPath = this.preferredFolderPath.split("/").filter(Boolean);

        if(preferredPath.length < 1){
            return null;
        }   else if (preferredPath.length < 2){
            return `${basePath}/${preferredPath.join("/")}`;
        }   else    {
            const pathWithSeries = `${preferredPath.join("/")}`
            const pathWithSeason = `${preferredPath.slice(0, -1).join("/")}`
            return `${basePath}/${pathWithSeries ? pathWithSeries : pathWithSeason}`;
        }
        console.log(pathWithSeries, pathWithSeason);
    }

    getDestinationStoragePath(){
        return this.animeData.nsfwFolder ? this.getPathWithSeriesOrSeason(this.storageNSFWPath) : this.getPathWithSeriesOrSeason(this.storagePath);
    }
    getDestinationArchivePath(){
        return this.isPreferred ? this.getPathWithSeriesOrSeason(this.archivePath) : this.archiveTempPath;
    }
    getDestinationRemotePath(){
        return this.isPreferred ? this.getPathWithSeriesOrSeason(this.remotePath) : this.remoteTempPath;
    }

    async addTask(fileManagerType, type){
        const task = new AnimeDownloadTask(this.id, fileManagerType, type);
        let sourcePath = this.origionalFilePath;
        let destinationPath = "";
        switch(type){
            case FILE_TASK_TYPE.STORAGE:
                destinationPath = this.getDestinationStoragePath();
                break;
            case FILE_TASK_TYPE.ARCHIVE:
                destinationPath = this.getDestinationArchivePath();
                break;
            case FILE_TASK_TYPE.REMOTE:
                sourcePath = this.remoteIncomingPath;
                destinationPath = this.getDestinationRemotePath();
                break;
            case FILE_TASK_TYPE.COLLECTION:
                destinationPath = this.isPreferred ? "4" : "1";
                break;
        }
        if(type === FILE_TASK_TYPE.COLLECTION){
            
        }   else {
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
                episodeId: this.getEpisodeObject()?.id ?? null,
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
            episodeId: this.getEpisodeObject()?.id ?? null,
            tasks: this.tasks.map(task => task.toJSON()),
            commands: this.tasks.map(task => task.getBashCommand()),
        }
    }
}

export default AnimeFile;