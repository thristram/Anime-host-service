import AnimePreference from '../../models/AnimePreference.js';
import AnimeFileKeywords from '../../models/AnimeFileKeywords.js';

function defaultPreference(aksSubjectId) {
  return {
    aksSubjectId: String(aksSubjectId),
    preferredFileName: '',
    preferredFolderPath: '',
    nsfwFolder: false,
    preferredSubtitle: '',
  };
}

class AnimePreferenceManager {
  async getPreferencesByIds(aksSubjectIds) {
    if (!Array.isArray(aksSubjectIds)) {
      return AnimePreference.find({}).select({ _id: 0, __v: 0 }).lean();
    }
    const uniqueIds = [...new Set(aksSubjectIds.map((id) => String(id || '').trim()).filter(Boolean))];
    if (uniqueIds.length === 0) return [];
    return AnimePreference.find({ aksSubjectId: { $in: uniqueIds } })
      .select({ _id: 0, __v: 0 })
      .lean();
  }

  async getPreferenceById(aksSubjectId) {
    const id = String(aksSubjectId || '').trim();
    if (!id) return null;
    const doc = await AnimePreference.findOne({ aksSubjectId: id })
      .select({ _id: 0, __v: 0 })
      .lean();
    return doc || defaultPreference(id);
  }

  async ensurePreferenceRecord(aksSubjectId, { preferredSubtitle } = {}) {
    const id = String(aksSubjectId || '').trim();
    const update = {
      $setOnInsert: {
        aksSubjectId: id,
        preferredFileName: '',
        preferredFolderPath: '',
        nsfwFolder: false,
      },
    };
    if (preferredSubtitle !== undefined) {
      update.$set = { preferredSubtitle: String(preferredSubtitle || '') };
    } else {
      update.$setOnInsert.preferredSubtitle = '';
    }
    return AnimePreference.findOneAndUpdate(
      { aksSubjectId: id },
      update,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
      .select({ _id: 0, __v: 0 })
      .lean();
  }

  async upsertPreference(aksSubjectId, prefs = {}, searchKeywords) {
    const id = String(aksSubjectId || '').trim();
    if (!id) {
      throw new Error('aksSubjectId is required');
    }

    const setFields = {};
    const setOnInsertFields = { aksSubjectId: id };

    if (prefs.preferredFileName !== undefined) {
      setFields.preferredFileName = String(prefs.preferredFileName ?? '');
    } else {
      setOnInsertFields.preferredFileName = '';
    }
    if (prefs.preferredFolderPath !== undefined) {
      setFields.preferredFolderPath = String(prefs.preferredFolderPath ?? '');
    } else {
      setOnInsertFields.preferredFolderPath = '';
    }
    if (prefs.nsfwFolder !== undefined && prefs.nsfwFolder !== null) {
      setFields.nsfwFolder = Boolean(prefs.nsfwFolder);
    } else {
      setOnInsertFields.nsfwFolder = false;
    }
    if (prefs.preferredSubtitle !== undefined) {
      setFields.preferredSubtitle = String(prefs.preferredSubtitle ?? '');
    } else {
      setOnInsertFields.preferredSubtitle = '';
    }

    const update = { $setOnInsert: setOnInsertFields };
    if (Object.keys(setFields).length > 0) {
      update.$set = setFields;
    }

    const preference = await AnimePreference.findOneAndUpdate(
      { aksSubjectId: id },
      update,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
      .select({ _id: 0, __v: 0 })
      .lean();

    let keywords;
    if (Array.isArray(searchKeywords)) {
      const normalized = searchKeywords
        .filter((q) => q && String(q.keyword || '').trim() !== '')
        .map((q) => ({
          keyword: String(q.keyword).trim(),
          animeId: id,
          offset: Number(q.offset) || 0,
          isPreferred: Boolean(q.isPreferred),
        }));
      await AnimeFileKeywords.deleteMany({ animeId: id });
      if (normalized.length > 0) {
        await AnimeFileKeywords.insertMany(normalized);
      }
      keywords = normalized;
    } else {
      keywords = await this.getAnimeFileKeywordsById(id);
    }

    return { preference, keywords };
  }

  async getAllAnimeFileKeywords() {
    const keywords = await AnimeFileKeywords.find({})
      .select({ keyword: 1, animeId: 1, offset: 1, isPreferred: 1, _id: 0 })
      .lean();
    // Sort longest keyword first so clients match specific titles before shorter substrings.
    return keywords.sort((a, b) => String(b.keyword || '').length - String(a.keyword || '').length);
  }

  async getAnimeFileKeywordsById(aksSubjectId) {
    const id = String(aksSubjectId || '').trim();
    return AnimeFileKeywords.find({ animeId: id })
      .select({ keyword: 1, animeId: 1, offset: 1, isPreferred: 1, _id: 0 })
      .lean();
  }
}

export default AnimePreferenceManager;
