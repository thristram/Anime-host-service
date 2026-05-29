import fileHelper from "../helpers/fileHelper.js";

class AnimeDownloadTask {
    constructor(fileId, type) {
        this.id = `${fileId}-${type}`;
        this.initialized = false;
        this.pathExist = false;
        this.type = type;
        this.path = undefined;
        this.intendedPath = undefined;

        this.sourcePath = "";
        this.destinationPath = "";

        this.sourceName = "";
        this.destinationName = "";

        this.command = "";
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
    }

    getBashCommand(){
        switch(this.type){
                
            case "storage":
                return `cp '${this.sourcePath}/${this.sourceName}' '${this.destinationPath}/${this.destinationName}'`;
            case "archive":
                return `mv '${this.sourcePath}/${this.sourceName}' '${this.destinationPath}/${this.destinationName}'`;
            case "remote":
                return `mv '${this.sourcePath}/${this.sourceName}' '${this.destinationPath}/${this.destinationName}'`;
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
            sourcePath: this.sourcePath,
            destinationPath: this.destinationPath,
            command: this.getBashCommand(),
        }
    }


}

export default AnimeDownloadTask;