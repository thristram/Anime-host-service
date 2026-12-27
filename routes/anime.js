import express from 'express';
import AnimePreferenceManager from '../lib/data_manager/AnimePreferenceManager.js';

const router = express.Router();

// GET /api/anime/keywords - List all filename matching keywords sorted longest-first
router.get('/keywords', async (req, res) => {
  try {
    const keywords = await new AnimePreferenceManager().getAllAnimeFileKeywords();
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

// GET /api/anime/preferences?ids=id1,id2 - List preferences (all if ids omitted)
router.get('/preferences', async (req, res) => {
  try {
    const rawIds = req.query.ids;
    const ids = rawIds !== undefined
      ? String(rawIds)
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean)
      : undefined;
    const data = await new AnimePreferenceManager().getPreferencesByIds(ids);
    res.json({
      success: true,
      message: 'Success',
      count: data.length,
      data,
    });
  } catch (error) {
    console.error('Error retrieving anime preferences:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve anime preferences',
      error: error.message,
    });
  }
});

// POST /api/anime/preferences/bulk - Bulk fetch preferences by AKS Subject IDs
router.post('/preferences/bulk', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const data = await new AnimePreferenceManager().getPreferencesByIds(ids);
    res.json({
      success: true,
      message: 'Success',
      count: data.length,
      data,
    });
  } catch (error) {
    console.error('Error retrieving bulk anime preferences:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve bulk anime preferences',
      error: error.message,
    });
  }
});

// GET /api/anime/:id/preferences - Get personal preferences for one AKS Subject ID
router.get('/:id/preferences', async (req, res) => {
  try {
    const data = await new AnimePreferenceManager().getPreferenceById(req.params.id);
    if (!data) {
      return res.status(400).json({
        success: false,
        message: 'Invalid anime id',
      });
    }
    res.json({
      success: true,
      message: 'Success',
      data,
    });
  } catch (error) {
    console.error('Error retrieving anime preference:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve anime preference',
      error: error.message,
    });
  }
});

async function handleUpsertPreferences(req, res) {
  try {
    const {
      preferredFileName,
      preferredFolderPath,
      nsfwFolder,
      preferredSubtitle,
      subtitle,
      searchKeywords,
    } = req.body || {};

    const resolvedSubtitle = preferredSubtitle !== undefined ? preferredSubtitle : subtitle;
    const { preference, keywords } = await new AnimePreferenceManager().upsertPreference(
      req.params.id,
      {
        preferredFileName,
        preferredFolderPath,
        nsfwFolder,
        preferredSubtitle: resolvedSubtitle,
      },
      searchKeywords
    );

    res.json({
      success: true,
      message: 'Success',
      data: preference,
      keywords,
    });
  } catch (error) {
    console.error('Error updating anime preferences:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update anime preferences',
      error: error.message,
    });
  }
}

// PUT /api/anime/:id/preferences & legacy alias POST /api/anime/:id/update
router.put('/:id/preferences', handleUpsertPreferences);
router.post('/:id/update', handleUpsertPreferences);

// GET /api/anime/:id/searchkeywords - Get filename matching keywords for one AKS Subject ID
router.get('/:id/searchkeywords', async (req, res) => {
  try {
    const fileKeywords = await new AnimePreferenceManager().getAnimeFileKeywordsById(req.params.id);
    res.json({
      success: true,
      message: 'Success',
      data: fileKeywords,
    });
  } catch (error) {
    console.error('Error retrieving file keywords:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve file keywords',
      error: error.message,
    });
  }
});

export default router;
