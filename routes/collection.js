// Path /api/collection

import express from 'express';
import AnimeManager from '../lib/data_manager/AnimeManager.js';
import CustomerCollectionManager from '../lib/data_manager/CustomerCollectionManager.js';
import TorrentManager from '../lib/data_manager/TorrentManager.js';
import aksHttpClient from '../http_callers/AKSHttpClient.js';

const router = express.Router();

router.post('/status/bulk', async (req, res) => {
  try {
    const customerId = req.headers['customer-id'];
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    if (!Array.isArray(req.body) || req.body.length === 0) {
      return res.status(400).json({ success: false, message: 'Request body must be a non-empty array' });
    }

    const updateData = req.body.map((item) => ({
      ...item,
      customerId: Number(customerId),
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
    const customerId = req.headers['customer-id'];
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    const updateData = req.body;
    const result = await new CustomerCollectionManager().updateCustomerCollectionItem({
      contentType: updateData.contentType,
      contentId: updateData.contentId,
      refId: updateData.refId,
      customerId: Number(customerId),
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
    const customerId = req.headers['customer-id'];
    const collectionItems = req.body;
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    if (!collectionItems.animeId) {
      return res.status(400).json({ success: false, message: 'Anime ID is required' });
    }
    const result = await new CustomerCollectionManager().deleteCollectedAnime(Number(customerId), collectionItems.animeId);
    res.status(200).json({
      success: true,
      message: 'Collection deleted successfully',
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

async function handleAddAnime(req, res) {
  try {
    const customerId = req.headers['customer-id'];
    const body = req.body || {};
    const aksSubjectId = body.aksSubjectId ? String(body.aksSubjectId).trim() : '';
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    if (!aksSubjectId) {
      return res.status(400).json({ success: false, message: 'aksSubjectId is required' });
    }

    const animeManager = new AnimeManager();
    const anime = await animeManager.getAnimeById(aksSubjectId);
    if (!anime) {
      return res.status(404).json({ success: false, message: `Anime not found in AKS: ${aksSubjectId}` });
    }

    if (body.mikananiId) {
      const mappingResp = await aksHttpClient.upsertMapping(anime.aksSubjectId, {
        provider: 'mikanani',
        entityType: 'bangumi',
        externalId: String(body.mikananiId).trim(),
        status: 'MANUAL_PINNED',
      });
      if (mappingResp?.data?.externalRefs) {
        anime.applyExternalRefs(mappingResp.data.externalRefs);
      }
    }

    await animeManager.ensureLocalPrefRecord(anime.aksSubjectId);
    await new CustomerCollectionManager().collectAnime(Number(customerId), {
      animeId: anime.aksSubjectId,
      subtitle: body.subtitle,
    });

    res.status(201).json({
      success: true,
      message: 'Collection updated successfully',
      data: anime.toJSON(),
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

router.get('/torrent/add', async (req, res) => {
  try {
    res.json(await TorrentManager.listTask());
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update collection', error: error.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const customerId = req.headers['customer-id'];
    if (!customerId) {
      return res.status(400).json({ success: false, message: 'Customer ID is required' });
    }
    const collectionManager = new CustomerCollectionManager();
    await collectionManager.getCustomerAnimeCollection(Number(customerId));
    const collectionData = collectionManager.exportCustomerCollection();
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
