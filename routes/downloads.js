// Path /api/downloads

import express from 'express';
import FileManager from '../lib/data_manager/FileManager.js';
import TorrentManager from '../lib/data_manager/TorrentManager.js';
import uniqueIdHelper from '../lib/helpers/uniqueIdHelper.js';
import { FILE_MANAGER_TYPE } from '../lib/enum.js';

const router = express.Router();

router.get('/scan/latest', async (req, res) => {
    try {
        const type = req.query.type || FILE_MANAGER_TYPE.NEW_ANIME;
        const fileManager = new FileManager(type);
        await fileManager.initFromLatestFileManagerWithType(type);

        const fileScan = fileManager.fileScan;
        const status = await fileManager.getScanStatus();
        res.json({
            success: true,
            message: 'Success',
            data: status,
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to get scan status',
            error: error.message,
        });
    }
});
router.post('/torrent/mikanani', async (req, res) => {
    try {
        let rssUrl = req.body.rssUrl || '';
        const torrentManager = new TorrentManager(rssUrl);
        
        res.json({
            success: true,
            message: 'Success',
            data: {files: await torrentManager.getFileListFromMikananiRSS()},
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to get torrent scan status',
            error: error.message,
        });
    }
});
router.post('/scan', async (req, res) => {
    try {
        // const customerId = req.headers['customer-id'];
        // if (!customerId) {
        //     return res.status(400).json({
        //         success: false,
        //         message: 'Customer ID is required',
        //     });
        // }

        const sourcePath = req.body.sourcePath || process.env.DOWNLOADS_PATH || '';
        const remotePath = req.body.remotePath || '';
        const storagePath = req.body.storagePath || '';
        const archivePath = req.body.archivePath || '';
        const storageNSFWPath = req.body.storageNSFWPath || "";
        const remoteTempPath = req.body.remoteTempPath || "";
        const archiveTempPath = req.body.archiveTempPath || "";
        const remoteIncomingPath = req.body.remoteIncomingPath || "";

        if (!sourcePath) {
            return res.status(400).json({
                success: false,
                message: 'Source path is required (query.path or DOWNLOADS_PATH env)',
            });
        }

        const fileManager = new FileManager(FILE_MANAGER_TYPE.NEW_ANIME, sourcePath, {
            sourcePath, 
            remotePath, 
            storagePath, 
            archivePath, 
            storageNSFWPath, 
            remoteIncomingPath, 
            remoteTempPath, 
            archiveTempPath
        });
        fileManager.initForIcomingAnime();
        await fileManager.listVideoFiles();
        const videos = await fileManager.getPreferredFileNameFromPath();

        res.json({
            success: true,
            message: 'Success',
            count: videos.length,
            data: videos,
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to list downloads',
            error: error.message,
        });
    }
});

router.post('/path/validate', async (req, res) => {
    try {
        if(!req.body.pathList || !Array.isArray([req.body.pathList])){
            console.error('pathList is required and must be an Array. Current value: ');
            console.error(req.body.pathList);
            return res.status(400).json({
                success: false,
                message: 'pathList is required and must be an Array. Current value: ' + JSON.stringify(req.body.pathList),
            });
        }
        let pathConfig = {};
        for(let path of req.body.pathList){
            let pathKey = uniqueIdHelper.generateKeyFromString(path);
            pathConfig[pathKey] = path;
        }
        const fileManager = new FileManager(FILE_MANAGER_TYPE.CHECK, pathConfig);
        const pathExist = await fileManager.validatePathList();
        res.json({
            success: true,
            message: 'Success',
            data: {pathList: pathExist},
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to validate path',
            error: error.message,
        });
    }
});

export default router;
