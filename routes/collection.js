// Path /api/collection

import express from 'express';
import AnimePreferenceManager from '../lib/data_manager/AnimePreferenceManager.js';
import CustomerCollectionManager from '../lib/data_manager/CustomerCollectionManager.js';

const router = express.Router();

function resolveCustomerId(req) {
  return String(req.customerId || req.headers['customer-id'] || '').trim();
}

router.post('/status/bulk', async (req, res) => {
  try {
    const customerId = resolveCustomerId(req);
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    if (!Array.isArray(req.body) || req.body.length === 0) {
      return res.status(400).json({ success: false, message: 'Request body must be a non-empty array' });
    }

    const updateData = req.body.map((item) => ({
      ...item,
      customerId,
    }));

    const manager = new CustomerCollectionManager();
    const result = updateData.length > 1
      ? await manager.updateCustomerCollection(updateData)
      : await manager.updateCustomerCollectionItem(updateData[0]);

    res.status(201).json({
      success: Boolean(result),
      message: 'Collection updated successfully',
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to update collection',
      error: error.message,
    });
  }
});

router.post('/status', async (req, res) => {
  try {
    const customerId = resolveCustomerId(req);
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    const updateData = req.body;
    const result = await new CustomerCollectionManager().updateCustomerCollectionItem({
      contentType: updateData.contentType,
      contentId: updateData.contentId,
      refId: updateData.refId,
      customerId,
      statusType: updateData.statusType,
      status: updateData.status,
      context: updateData.context,
    });
    res.status(201).json({
      success: result,
      message: 'Collection updated successfully',
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to update collection',
      error: error.message,
    });
  }
});

router.delete('/anime', async (req, res) => {
  try {
    const customerId = resolveCustomerId(req);
    const collectionItems = req.body || {};
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    if (!collectionItems.animeId) {
      return res.status(400).json({ success: false, message: 'Anime ID is required' });
    }
    const mode = String(req.query.mode || collectionItems.mode || 'hard').toLowerCase();
    const manager = new CustomerCollectionManager();
    const result = mode === 'soft'
      ? await manager.uncollectAnime(customerId, collectionItems.animeId)
      : await manager.deleteCollectedAnime(customerId, collectionItems.animeId);
    res.status(200).json({
      success: true,
      message: mode === 'soft' ? 'Anime uncollected successfully' : 'Collection deleted successfully',
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to delete collection',
      error: error.message,
    });
  }
});

router.post('/anime/uncollect', async (req, res) => {
  try {
    const customerId = resolveCustomerId(req);
    const animeId = String(req.body?.aksSubjectId || req.body?.animeId || '').trim();
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    if (!animeId) {
      return res.status(400).json({ success: false, message: 'animeId is required' });
    }
    const result = await new CustomerCollectionManager().uncollectAnime(customerId, animeId);
    res.status(200).json({
      success: true,
      message: 'Anime uncollected successfully',
      data: result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to uncollect anime',
      error: error.message,
    });
  }
});

async function handleAddAnime(req, res) {
  try {
    const customerId = resolveCustomerId(req);
    const body = req.body || {};
    const aksSubjectId = body.aksSubjectId ? String(body.aksSubjectId).trim() : '';
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    if (!aksSubjectId) {
      return res.status(400).json({ success: false, message: 'aksSubjectId is required' });
    }

    const preferredSubtitle = body.preferredSubtitle !== undefined
      ? body.preferredSubtitle
      : body.subtitle;

    const preference = await new AnimePreferenceManager().ensurePreferenceRecord(aksSubjectId, {
      preferredSubtitle,
    });
    await new CustomerCollectionManager().collectAnime(customerId, {
      animeId: aksSubjectId,
    });

    res.status(201).json({
      success: true,
      message: 'Collection updated successfully',
      data: { aksSubjectId, preference },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to update collection',
      error: error.message,
    });
  }
}

router.post('/anime/add', handleAddAnime);
router.post('/anime/localized/add', handleAddAnime);

router.get('/', async (req, res) => {
  try {
    const customerId = resolveCustomerId(req);
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    const collectionManager = new CustomerCollectionManager();
    await collectionManager.getCustomerAnimeCollection(customerId);
    const includeUncollected = String(req.query.includeUncollected || '').toLowerCase() === 'true';
    const collectionData = collectionManager.exportCustomerCollection({ includeUncollected });
    res.json({
      success: true,
      message: 'Success',
      data: collectionData,
    });
  } catch (error) {
    console.error('Error retrieving collection:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve collection',
      error: error.message,
    });
  }
});

export default router;
