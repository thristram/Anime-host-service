// Path /api/downloads

import express from 'express';
import FileManager from '../lib/data_manager/FileManager.js';

const router = express.Router();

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

        const fileManager = new FileManager({sourcePath, remotePath, storagePath, archivePath, storageNSFWPath, remoteIncomingPath, remoteTempPath, archiveTempPath});

        const videos = await fileManager.getPreferredFileNameFromPath(sourcePath);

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

export default router;
