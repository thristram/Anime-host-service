import fileHelper from "../helpers/fileHelper.js";
import { WORKER_TYPE, FILE_TASK_TYPE, FILE_MANAGER_TYPE, WORKER_JOB_STATUS } from "../enum.js";

class AnimeDownloadTask {
    constructor(fileId, fileManagerType, taskType) {
        this.id = `${fileId}-${fileManagerType}-${taskType}`;
        this.fileManagerType = fileManagerType;
        this.taskType = taskType;

        // Checks
        this.initialized = false;
        this.pathExist = false;

        // Paths
        this.source = "";
        this.destination = "";

        // Names
        this.sourceName = "";
        this.destinationName = "";

        // Commands
        this.command = "";

        //rclone
        if([FILE_TASK_TYPE.STORAGE, FILE_TASK_TYPE.ARCHIVE, FILE_TASK_TYPE.REMOTE].includes(this.taskType)){
            this.workerType = WORKER_TYPE.RCLONE;
        }
        this.workerId = "";
        this.workerStatus = WORKER_JOB_STATUS.PENDING;
    }

    async setPath({sourcePath, destinationPath}, {sourceName, destinationName}){
        this.source = sourcePath;
        this.sourceName = sourceName;
        this.destination = destinationPath;
        this.destinationName = destinationName;
        if(this.source && this.destination && this.sourceName && this.destinationName && this.id && this.taskType){
            this.initialized = true;
        }
        this.pathExist = await fileHelper.folderExists(this.destination);
        if(!this.pathExist){
            console.log("Path does not exist", this.destination);
        }
    }

    setTorrentTask(sourcePath, shouldInitialize){
        this.source = sourcePath;
        this.initialized = shouldInitialize;
        this.pathExist = true;
    }

    setCollectionTask(isPreferred){
        this.destination = isPreferred ? "4" : "1";

    }

    getFullSourcePath(){
        return `${this.source}/${this.sourceName}`;
    }
    getFullDestinationPath(){
        return `${this.destination}/${this.destinationName}`;
    }
    getStatus(){
        return this.workerStatus;
    }

    getBashCommand(){
        switch(this.taskType){
                
            case FILE_TASK_TYPE.STORAGE:
                return `ditto '${this.getFullSourcePath()}' '${this.getFullDestinationPath()}'`;
            case FILE_TASK_TYPE.ARCHIVE:
                return `mv '${this.getFullSourcePath()}' '${this.getFullDestinationPath()}'`;
            case FILE_TASK_TYPE.REMOTE:
                return `mv '${this.getFullSourcePath()}' '${this.getFullDestinationPath()}'`;
            case FILE_TASK_TYPE.TORRENT:
                return `${this.source}`    
            default:
                return;
        }
    }

    toJSON(){
        return {
            id: this.id,
            type: this.taskType,
            initialized: this.initialized,
            pathExist: this.pathExist,
            sourcePath: this.getFullSourcePath(),
            destinationPath: this.getFullDestinationPath(),
            command: this.getBashCommand(),
        }
    }


}

export default AnimeDownloadTask;