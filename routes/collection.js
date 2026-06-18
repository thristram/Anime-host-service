// Path /api/collection

import express from 'express';
import AnimeManager from '../lib/data_manager/AnimeManager.js';
import CustomerCollectionManager from '../lib/data_manager/CustomerCollectionManager.js';
import TorrentManager from '../lib/data_manager/TorrentManager.js';
const router = express.Router();

router.post('/bulk/add', async (req, res) => {
    try {
      
      // let collectionData = JSON.parse(req.body || '{}');
      let collectionData = {}
      
      let result = await new CustomerCollectionManager().updateCustomerCollection(collectionData);
      // TODO: Implement anime creation logic
      res.status(201).json({
        success: true,
        message: 'Collection updated successfully',
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Failed to create anime',
        error: error.message
      });
    }
});

router.post('/status/bulk', async (req, res) => {
    try {
        const customerId = req.headers['customer-id'];
        if(!customerId){
            return res.status(400).json({
                success: false,
                message: 'Customer ID is required',
            });
        }
        
        let updateData = req.body.map(item => ({
            ...item,
            customerId: customerId,
        }));

        let result = {}
        if(updateData.length > 1){
            result = await new CustomerCollectionManager().updateCustomerCollection(updateData);
        }   else {
            result = await new CustomerCollectionManager().updateCustomerCollectionItem({
                contentType: updateData[0].contentType,
                contentId: updateData[0].contentId,
                refId: updateData[0].refId,
                customerId: customerId,
                statusType: updateData[0].statusType,
                status: updateData[0].status,
                context: updateData[0].context,
            });
        }
        // TODO: Implement anime creation logic
        res.status(201).json({
            success: result,
            message: 'Collection updated successfully',
        });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Failed to update collection',
        error: error.message
      });
    }
});
router.post('/status', async (req, res) => {
    try {
        const customerId = req.headers['customer-id'];
        if(!customerId){
            return res.status(400).json({
                success: false,
                message: 'Customer ID is required',
            });
        }
        const updateData = req.body;
        let result = await new CustomerCollectionManager().updateCustomerCollectionItem({
            contentType: updateData.contentType,
            contentId: updateData.contentId,
            refId: updateData.refId,
            customerId: customerId,
            statusType: updateData.statusType,
            status: updateData.status,
            context: updateData.context,
        });
        // TODO: Implement anime creation logic
        res.status(201).json({
            success: result,
            message: 'Collection updated successfully',
        });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Failed to update collection',
        error: error.message
      });
    }
});
router.delete('/anime', async (req, res) => {
    try {
        const customerId = req.headers['customer-id'];
        const collectionItems = req.body;
        console.log('collectionItems', collectionItems)
        if(!customerId){
            return res.status(400).json({
                success: false,
                message: 'Customer ID is required',
            });
        }
        if(!collectionItems.animeId){
            return res.status(400).json({
                success: false,
                message: 'Anime ID is required',
            });
        }
        let result = await new CustomerCollectionManager().deleteCollectedAnime(customerId, collectionItems.animeId);
        res.status(201).json({
            success: true,
            message: 'Collection deleted successfully',
            data: result
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to delete collection',
            error: error.message
        });
    }
    
});
router.post('/anime/localized/add', async (req, res) => {
    try {
        const customerId = req.headers['customer-id'];
        const collectionItems = req.body;
        if(!customerId){
            return res.status(400).json({
                success: false,
                message: 'Customer ID is required',
            });
        }
        if(!collectionItems.bgmId){
            return res.status(400).json({
                success: false,
                message: 'BGM ID is required',
            });
        }
        let anime = await new AnimeManager().getAnimeByLocalizedId(collectionItems.bgmId, "ZH_CN");
        if(!anime){
            return res.status(400).json({
                success: false,
                message: 'Anime not found',
            });
        }
        let result = await new CustomerCollectionManager().collectAnime(customerId, {animeId: anime.id, mikananiId: collectionItems.mikananiId, subtitle: collectionItems.subtitle});
        res.status(201).json({
            success: true,
            message: 'Collection updated successfully',
            data: anime.toJSON()
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to update collection',
            error: error.message
        });
    }
});

router.get('/torrent/add', async (req, res) => {
    try {
        res.json(await TorrentManager.listTask());
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to update collection',
            error: error.message
        });
    }
});

router.get('/', async (req, res) => {
    try {
        const customerId = req.headers['customer-id'];
        if(!customerId){
            return res.status(400).json({
                success: false,
                message: 'Customer ID is required',
            });
        }
      
        const collectionManager = new CustomerCollectionManager()
        await collectionManager.getCustomerAnimeCollection(customerId);
        let collectionData = collectionManager.exportCustomerCollection()
      
        res.json({
            success: true,
            message: 'Success',
            data: collectionData
        });
    } catch (error) {
      console.error('Error retrieving anime:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to retrieve anime',
        error: error.message
      });
    }
  });


export default router;