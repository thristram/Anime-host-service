// Path /api/downloads

import express from 'express';
import TorrentManager from '../lib/data_manager/TorrentManager.js';

const router = express.Router();

// Pure HTTP Mikanani RSS feed parser (local filesystem scanning now lives in DownloadHelper).
router.post('/torrent/mikanani', async (req, res) => {
  try {
    const rssUrl = req.body.rssUrl || '';
    const torrentManager = new TorrentManager(rssUrl);
    res.json({
      success: true,
      message: 'Success',
      data: { files: await torrentManager.getFileListFromMikananiRSS() },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to get torrent scan status',
      error: error.message,
    });
  }
});

export default router;
