import fileHelper from "../helpers/fileHelper.js";
import { RCLONE_JOB_STATUS } from "../enum.js";

class AnimeDownloadTask {
    constructor(fileId, type) {
        this.id = `${fileId}-${type}`;
        this.type = type;

        // Checks
        this.initialized = false;
        this.pathExist = false;

        // Paths
        this.sourcePath = "";
        this.destinationPath = "";

        // Names
        this.sourceName = "";
        this.destinationName = "";

        // Commands
        this.command = "";

        //rclone
        this.rcloneJobId = 0;
        this.rcloneJobStatus = RCLONE_JOB_STATUS.PENDING;
    }

    async setPath({sourcePath, destinationPath}, {sourceName, destinationName}){
        this.sourcePath = sourcePath;
        this.sourceName = sourceName;
        this.destinationPath = destinationPath;
        this.destinationName = destinationName;
        if(this.sourcePath && this.destinationPath && this.sourceName && this.destinationName && this.id && this.type){
            this.initialized = true;
        }
        this.pathExist = await fileHelper.folderExists(this.destinationPath);
        if(!this.pathExist){
            console.log("Path does not exist", this.destinationPath);
        }
    }

    getFullSourcePath(){
        return `${this.sourcePath}/${this.sourceName}`;
    }
    getFullDestinationPath(){
        return `${this.destinationPath}/${this.destinationName}`;
    }

    getBashCommand(){
        switch(this.type){
                
            case "storage":
                return `cp '${this.getFullSourcePath()}' '${this.getFullDestinationPath()}'`;
            case "archive":
                return `mv '${this.getFullSourcePath()}' '${this.getFullDestinationPath()}'`;
            case "remote":
                return `mv '${this.getFullSourcePath()}' '${this.getFullDestinationPath()}'`;
            default:
                return;
        }
    }

    toJSON(){
        return {
            id: this.id,
            type: this.type,
            initialized: this.initialized,
            pathExist: this.pathExist,
            sourcePath: this.getFullSourcePath(),
            destinationPath: this.getFullDestinationPath(),
            command: this.getBashCommand(),
        }
    }


}

export default AnimeDownloadTask;