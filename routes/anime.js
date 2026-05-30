import express from 'express';
import BGMAnime from '../models/BGMAnime.js';
import BGMEpisode from '../models/BGMEpisode.js';
import AnimeManager from '../lib/data_manager/AnimeManager.js';
import CustomerCollectionManager from '../lib/data_manager/CustomerCollectionManager.js';
import mongoose from 'mongoose';
const router = express.Router();

// GET /api/anime/debug - Debug database connection and collection
router.get('/debug', async (req, res) => {
  try {
    const db = mongoose.connection.db;
    const dbName = db.databaseName;
    
    // Get collection info
    const collections = await db.listCollections().toArray();
    const targetCollection = collections.find(col => col.name === 'anime_bgm_subject');
    
    // Get document count
    const docCount = await BGMAnime.countDocuments();
    
    // Get a sample document
    const sampleDoc = await BGMAnime.findOne({});
    
    res.json({
      success: true,
      debug: {
        database: dbName,
        connection: mongoose.connection.readyState === 1 ? 'Connected' : 'Disconnected',
        collections: collections.map(col => col.name),
        targetCollection: targetCollection ? 'Found' : 'Not found',
        documentCount: docCount,
        sampleDocument: sampleDoc ? {
          id: sampleDoc.id,
          name: sampleDoc.name,
          type: sampleDoc.type
        } : null
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// GET /api/anime - Get all anime
router.get('/', async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 20, 
      type, 
      sort = 'score', 
      order = 'desc',
      search 
    } = req.query;
    
    // Build query
    const query = {};
    
    // Filter by type if provided
    if (type) {
      query.type = parseInt(type);
    }
    
    // Add search functionality
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { name_cn: { $regex: search, $options: 'i' } }
      ];
    }
    
    // Build sort object
    const sortObj = {};
    sortObj[sort] = order === 'desc' ? -1 : 1;
    
    // Calculate pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);
    
    // Execute query
    const [anime, total] = await Promise.all([
      BGMAnime.find(query)
        .sort(sortObj)
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      BGMAnime.countDocuments(query)
    ]);
    
    res.json({
      success: true,
      message: 'Anime list retrieved successfully',
      data: anime,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error retrieving anime list:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve anime list',
      error: error.message
    });
  }
});

// GET /api/anime/:id - Get specific anime
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    // Convert id to number if it's a numeric string
    const searchId = isNaN(id) ? id : parseInt(id);
    
    // Find anime by ID
    let animeData = await new AnimeManager().getSingleAnimeByLocalizedId(searchId, "ZH_CN" );
    
    if (!animeData) {

      return res.status(404).json({
        success: false,
        message: `Anime not found for id: ${searchId}`,
      });
    }

    res.json({
      success: true,
      message: 'Success',
      data: animeData.toJSON()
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

router.get('/bulk/:ids', async (req, res) => {
  try {
    const { ids } = req.params;
    console.log('ids', ids);
    // Convert id to number if it's a numeric string
    const searchIds = ids.split(',').map(id => {
      if(isNaN(parseInt(id))){
        return null
      }
      return parseInt(id);
    }).filter(id => id !== null);
    
    // Find anime by ID
    let animeData = await new AnimeManager().getAnimeByAnimeIds(searchIds, "ZH_CN" );
    
    if (!animeData) {
      return res.status(404).json({
        success: false,
        message: `Anime not found for id: ${searchIds}`,
      });
    }

    res.json({
      success: true,
      message: 'Success',
      count: animeData.keys().length,
      data: animeData.map(anime => anime.toJSON())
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

router.get('/bulk/bgm/:ids', async (req, res) => {
  try {
    const { ids } = req.params;
    console.log('ids', ids);
    // Convert id to number if it's a numeric string
    const searchIds = ids.split(',').map(id => {
      if(isNaN(parseInt(id))){
        return null
      }
      return parseInt(id);
    }).filter(id => id !== null);
    
    // Find anime by ID
    let animeData = await new AnimeManager().getAnimebyLocalizedIds(searchIds, "ZH_CN" );
    
    if (!animeData) {
      return res.status(404).json({
        success: false,
        message: `Anime not found for id: ${searchIds}`,
      });
    }

    res.json({
      success: true,
      message: 'Success',
      count: animeData.keys().length,
      data: animeData.map(anime => anime.toJSON())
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

// GET /api/anime/:id/episodes - Get episodes for specific anime
router.get('/:id/episodes', async (req, res) => {
  try {
    const { id } = req.params;
    const episodes = await BGMEpisode.find({ subject_id: id });
    res.json({
      success: true,
      message: 'Success',
      count: episodes.length,
      data: episodes
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve episodes',
      error: error.message
    });
  }
});

router.get('/tmdb/:name', async (req, res) => {
  try {
    const { name } = req.params;
    const tmdbId = await new AnimeManager().getTMDBAnimeByAnimeName(name);
    res.json({
      success: true,
      message: 'Success',
      data: tmdbId
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve TMDB anime',
      error: error.message
    });
  }
});
// PUT /api/anime/:id - Update anime
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;
    
    // TODO: Implement anime update logic
    res.json({
      success: true,
      message: 'Anime updated successfully',
      data: {
        id,
        ...updateData,
        updatedAt: new Date().toISOString()
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to update anime',
      error: error.message
    });
  }
});

// DELETE /api/anime/:id - Delete anime
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    // TODO: Implement anime deletion logic
    res.json({
      success: true,
      message: 'Anime deleted successfully',
      data: { id }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to delete anime',
      error: error.message
    });
  }
});
router.post('/:id/update', async (req, res) => {
  try {
    const { tmdbId, tmdbSeasonId, preferredFileName, preferredFolderPath, nsfwFolder, searchKeywords, tmdbEpisodeOffset } = req.body;
    const { id } = req.params;
    const animeManager = new AnimeManager();
    console.log('Updating anime TMDB info for id:', id, tmdbId, tmdbSeasonId, searchKeywords, tmdbEpisodeOffset);
    
    let anime = await animeManager.updateAnime(id, {tmdbId, tmdbSeasonId, tmdbEpisodeOffset, preferredFileName, nsfwFolder, preferredFolderPath}, searchKeywords);
    res.json({
      success: true,
      message: 'Success',
      data: anime.toJSON()
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to update anime',
      error: error.message
    });
  }
});

router.get('/:id/searchkeywords', async (req, res) => {
  try {
    const { id } = req.params;
    const fileKeywords = await new AnimeManager().getAnimeFileKeywordsById(id);
    res.json({
      success: true,
      message: 'Success',
      data: fileKeywords
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve file keywords',
      error: error.message
    });
  }
});
export default router;
