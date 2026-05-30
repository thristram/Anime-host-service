import AnimeDownloadTask from "./AnimeDownloadTask.js";
import keywordHelper from "../helpers/keywordHelper.js";
import fileHelper from "../helpers/fileHelper.js";

class AnimeFile {
    constructor() {
        this.id = 0;
        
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

    async addTask(type){
        const task = new AnimeDownloadTask(this.id, type);
        let sourcePath = this.origionalFilePath;
        let destinationPath = "";
        switch(type){
            case "storage":
                destinationPath = this.getDestinationStoragePath();
                break;
            case "archive":
                destinationPath = this.getDestinationArchivePath();
                break;
            case "remote":
                sourcePath = this.remoteIncomingPath;
                destinationPath = this.getDestinationRemotePath();
                break;
        }
        await task.setPath({sourcePath, destinationPath}, {sourceName: this.name, destinationName: this.getPreferredFileNameWithExtension()});
        this.tasks.push(task);
    }
    /*
    {
                "name": "[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4",
                "fullPath": "/Volumes/Data/Incoming/incoming/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4",
                "extension": ".mp4",
                "size": 512621254,
                "modifiedAt": "2026-05-26T16:37:13.000Z",
                "episodeNumber": 8,
                "animeId": 605452433,
                "isPreferred": false,
                "preferredFileName": "Marriage Toxin (2026) S01E08.mp4",
                "preferredFolderPath": "/婚姻剧毒 S1",
                "tasks": [
                    {
                        "initialized": true,
                        "pathExist": true,
                        "type": "storage",
                        "path": "/Volumes/SeattleMedia/Anime/TV版/婚姻剧毒 S1/Marriage Toxin (2026) S01E08.mp4",
                        "intendedPath": "/Volumes/SeattleMedia/Anime/TV版/婚姻剧毒 S1",
                        "command": "cp '/Volumes/Data/Incoming/incoming/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4' '/Volumes/SeattleMedia/Anime/TV版/婚姻剧毒 S1/Marriage Toxin (2026) S01E08.mp4'"
                    },
                    {
                        "initialized": true,
                        "pathExist": true,
                        "type": "archive",
                        "path": "/Volumes/Data/Incoming/temp/Marriage Toxin (2026) S01E08.mp4",
                        "intendedPath": "/Volumes/Data/Incoming/temp",
                        "command": "mv '/Volumes/Data/Incoming/incoming/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4' '/Volumes/Data/Incoming/temp/Marriage Toxin (2026) S01E08.mp4'"
                    },
                    {
                        "initialized": true,
                        "pathExist": true,
                        "type": "remote",
                        "path": "/Volumes/dav.mypikpak.com/1新番 Box 2026 Spring/temp/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4",
                        "intendedPath": "/Volumes/dav.mypikpak.com/1新番 Box 2026 Spring/temp",
                        "command": "mv '/Volumes/dav.mypikpak.com/1新番 Box 2026 Spring/incoming/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4' '/Volumes/dav.mypikpak.com/1新番 Box 2026 Spring/temp/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4'"
                    }
                ],
                "commands": [
                    "cp '/Volumes/Data/Incoming/incoming/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4' '/Volumes/SeattleMedia/Anime/TV版/婚姻剧毒 S1/Marriage Toxin (2026) S01E08.mp4'",
                    "mv '/Volumes/Data/Incoming/incoming/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4' '/Volumes/Data/Incoming/temp/Marriage Toxin (2026) S01E08.mp4'",
                    "mv '/Volumes/dav.mypikpak.com/1新番 Box 2026 Spring/incoming/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4' '/Volumes/dav.mypikpak.com/1新番 Box 2026 Spring/temp/[ANi] 婚姻劇毒 - 08 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4'"
                ]
            } */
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