import express from 'express';
import AnimeManager from '../lib/data_manager/AnimeManager.js';
import aksHttpClient from '../http_callers/AKSHttpClient.js';

const router = express.Router();

// GET /api/anime/debug - Check AKS connectivity and status
router.get('/debug', async (req, res) => {
  try {
    const status = await aksHttpClient.status();
    res.json({
      success: true,
      debug: {
        aksBaseUrl: aksHttpClient.baseUrl,
        aks: status,
      },
    });
  } catch (error) {
    res.status(502).json({
      success: false,
      error: error.message,
    });
  }
});

// GET /api/anime/search?q=...&limit=15 - Search anime strictly through AKS
router.get('/search', async (req, res) => {
  try {
    const query = String(req.query.q || '').trim();
    if (!query) {
      return res.status(400).json({
        success: false,
        message: 'Query parameter q is required',
      });
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 15, 1), 30);
    const results = await new AnimeManager().searchAnime(query, { limit });
    res.json({
      success: true,
      message: 'Success',
      count: results.length,
      data: results,
    });
  } catch (error) {
    console.error('Error searching anime:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to search anime',
      error: error.message,
    });
  }
});

// GET /api/anime/bulk/:ids - Bulk fetch by comma-separated AKS Subject IDs
router.get('/bulk/:ids', async (req, res) => {
  try {
    const searchIds = String(req.params.ids || '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);

    if (searchIds.length === 0) {
      return res.json({ success: true, message: 'Success', count: 0, data: [] });
    }

    const animeData = await new AnimeManager().getAnimeByIds(searchIds);
    res.json({
      success: true,
      message: 'Success',
      count: animeData.length,
      data: animeData.map((anime) => anime.toJSON()),
    });
  } catch (error) {
    console.error('Error retrieving bulk anime:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve anime',
      error: error.message,
    });
  }
});

// GET /api/anime/keywords - List all filename matching keywords sorted longest-first
router.get('/keywords', async (req, res) => {
  try {
    const keywords = await new AnimeManager().getAllAnimeFileKeywords();
    res.json({
      success: true,
      message: 'Success',
      count: keywords.length,
      data: keywords,
    });
  } catch (error) {
    console.error('Error retrieving all file keywords:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve file keywords',
      error: error.message,
    });
  }
});

// GET /api/anime/:id - Get specific anime by AKS Subject ID
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const animeData = await new AnimeManager().getAnimeById(id);
    if (!animeData) {
      return res.status(404).json({
        success: false,
        message: `Anime not found for id: ${id}`,
      });
    }
    res.json({
      success: true,
      message: 'Success',
      data: animeData.toJSON(),
    });
  } catch (error) {
    console.error('Error retrieving anime:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve anime',
      error: error.message,
    });
  }
});

// GET /api/anime/:id/episodes - Get episodes from AKS
router.get('/:id/episodes', async (req, res) => {
  try {
    const { id } = req.params;
    const episodes = await new AnimeManager().getEpisodesBySubjectId(id);
    res.json({
      success: true,
      message: 'Success',
      count: episodes.length,
      data: episodes,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve episodes',
      error: error.message,
    });
  }
});

// POST /api/anime/:id/update - Save personal preferences in Host & pin external mappings in AKS
router.post('/:id/update', async (req, res) => {
  try {
    const {
      tmdbId,
      tmdbSeasonId,
      tmdbEpisodeOffset,
      mikananiId,
      preferredFileName,
      preferredFolderPath,
      nsfwFolder,
      searchKeywords,
    } = req.body;
    const { id } = req.params;
    const anime = await new AnimeManager().updateAnime(
      id,
      {
        tmdbId,
        tmdbSeasonId,
        tmdbEpisodeOffset,
        mikananiId,
        preferredFileName,
        preferredFolderPath,
        nsfwFolder,
      },
      searchKeywords
    );
    res.json({
      success: true,
      message: 'Success',
      data: anime.toJSON(),
    });
  } catch (error) {
    console.error('Error updating anime:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update anime',
      error: error.message,
    });
  }
});

// POST /api/anime/:id/sync - Force sync metadata/images/external matches via AKS
router.post('/:id/sync', async (req, res) => {
  try {
    const result = await new AnimeManager().syncAnime(req.params.id, req.body || {});
    if (!result) {
      return res.status(404).json({
        success: false,
        message: `Anime not found for id: ${req.params.id}`,
      });
    }
    res.json({
      success: true,
      message: 'Success',
      data: result.anime.toJSON(),
      updatedProviders: result.updatedProviders,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to sync anime',
      error: error.message,
    });
  }
});

router.get('/:id/searchkeywords', async (req, res) => {
  try {
    const fileKeywords = await new AnimeManager().getAnimeFileKeywordsById(req.params.id);
    res.json({
      success: true,
      message: 'Success',
      data: fileKeywords,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve file keywords',
      error: error.message,
    });
  }
});

export default router;
