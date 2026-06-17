import AnimeFileKeywords from "../../models/AnimeFileKeywords.js";
import uniqueIdHelper from "../helpers/uniqueIdHelper.js";
import AnimeManager from "./AnimeManager.js";

// Data Models
import AnimeFile from "../data_models/AnimeFile.js";

class FileNameManagerBase {
    constructor(type) {
        this.type = type;
        this.fileScan = [];
        this.animeFileList = [];
        this.animeFiles = {};
    }

    async getAnimeInfoFromFileInfo(){
        // list all files in the directory
        let fileNameArray = Object.keys(this.fileScan).map(key => this.fileScan[key].name);

        // get anime id from file name
        let animeNameToId = await this.getAnimeIdFromFileName(fileNameArray);
        let animeIds = Object.values(animeNameToId).map(item => item.animeId);


        console.log(animeIds);
        // get anime data by anime ids
        let animeManager = new AnimeManager();
        await animeManager.getAnimeByAnimeIds(animeIds);
        let animeDataList = animeManager.animeDataList;

        for(let key in this.fileScan){
            if(animeNameToId.hasOwnProperty(key)){
                // Init AnimeFile Object
                const animeFile = new AnimeFile(this.id);
                
                animeFile.initFromKeywordSearch(
                    key, 
                    animeNameToId[key].animeId, 
                    animeNameToId[key].offset, 
                    animeNameToId[key].isPreferred,
                    animeDataList[animeNameToId[key].animeId]
                );
                animeFile.initFromFileInfo(
                    this.fileScan[key].name, 
                    this.fileScan[key].fullPath, 
                    this.fileScan[key].extension, 
                    this.fileScan[key].size, 
                    this.fileScan[key].modifiedAt
                );
                animeFile.getEpisodeObject();

                // Add AnimeFile Object to List and Dictionary
                this.animeFileList.push(key)
                this.animeFiles[key] = animeFile;
                
                
            

            }
        }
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

    exportFilesJSON(){
        return Object.values(this.animeFiles).map(file => file.toJSON());
    }

    addFileToFileScan(name, fullPath, extension, size, modifiedAt){
        const key = uniqueIdHelper.generateKeyFromString(name);
        this.fileScan[key] = {
            name: name,
            fullPath: fullPath,
            extension: extension,
            size: size,
            modifiedAt: modifiedAt,
        };
    }
}

export default FileNameManagerBase;