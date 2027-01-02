import Collection from "../../models/Collection.js";
import CollectionItem from "../data_models/CollectionItem.js";

export function normalizeStoredCustomerId(customerId) {
  const s = String(customerId ?? '').trim();
  if (!s) return null;
  // Preserve legacy numeric type for existing numeric customerIds so upsert filters match existing rows.
  return /^\d+$/.test(s) ? Number(s) : s;
}

export function customerIdQuery(customerId) {
  const s = String(customerId ?? '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    return { $in: [Number(s), s] };
  }
  return s;
}

class CustomerCollectionManager {
  constructor() {
    this.customerCollection = {};
  }

  async collectAnime(customerId, { animeId }) {
    if (!customerId || !animeId) {
      throw new Error('Invalid anime data: ' + JSON.stringify({ animeId }));
    }
    const id = String(animeId);
    const collectionItemsArray = [
      new CollectionItem({ customerId: normalizeStoredCustomerId(customerId), refId: id })
        .updateAnimeId()
        .exportNewCollectionDBObject(),
    ];
    await this.updateCustomerCollection(collectionItemsArray);
  }

  async uncollectAnime(customerId, animeId) {
    if (!customerId || !animeId) {
      throw new Error('Invalid arguments for uncollectAnime');
    }
    const id = String(animeId);
    const storedCustomerId = normalizeStoredCustomerId(customerId);
    await this.updateCustomerCollection([
      {
        contentType: 2,
        contentId: id,
        refId: id,
        customerId: storedCustomerId,
        statusType: 65,
        status: 0,
        date: new Date(),
      },
    ]);
    return { customerId: String(customerId), refId: id, collected: false };
  }

  async setEpisodeWatched(customerId, { animeId, episodeId, watched, watchedAt }) {
    if (!customerId || !animeId || !episodeId) {
      throw new Error('Invalid arguments for setEpisodeWatched');
    }
    const storedCustomerId = normalizeStoredCustomerId(customerId);
    const now = watchedAt ? new Date(watchedAt) : new Date();
    const validDate = Number.isNaN(now.valueOf()) ? new Date() : now;
    await this.updateCustomerCollection([
      {
        contentType: 7,
        contentId: String(episodeId),
        refId: String(animeId),
        customerId: storedCustomerId,
        statusType: 52,
        status: watched ? 1 : 0,
        date: validDate,
      },
    ]);
    return {
      animeId: String(animeId),
      episodeId: String(episodeId),
      watched: Boolean(watched),
      watchedAt: validDate.toISOString(),
    };
  }

  async deleteCollectedAnime(customerId, animeId) {
    if (!customerId || !animeId) {
      throw new Error('Invalid arguments for deleteCollectedAnime');
    }
    const id = String(animeId);
    const filter = {
      customerId: customerIdQuery(customerId),
      refId: id,
    };
    const result = await Collection.deleteMany(filter);
    return {
      deletedCount: result.deletedCount ?? 0,
      filter: { customerId: String(customerId), refId: id },
    };
  }

  async getCustomerAnimeCollection(customerId) {
    const collections = await Collection.find({ customerId: customerIdQuery(customerId) }).lean();
    for (const entry of collections) {
      this.addCollectionItem(entry);
    }
    return this.customerCollection;
  }

  /**
   * Lean collection loader for Cour views (schedule/library/search) that never need
   * ADH episode download rows (statusType=51, ~87% of table size).
   */
  async getCustomerWatchCollection(customerId, { subjectIds } = {}) {
    const query = {
      customerId: customerIdQuery(customerId),
      statusType: { $in: [3, 50, 52, 65] },
    };
    if (Array.isArray(subjectIds) && subjectIds.length > 0) {
      query.refId = { $in: subjectIds.map((id) => String(id)) };
    }
    const collections = await Collection.find(query).lean();
    for (const entry of collections) {
      this.addCollectionItem(entry);
    }
    return this.customerCollection;
  }

  async getCustomerSubjectCollection(customerId, subjectId) {
    const id = String(subjectId || '').trim();
    if (!id) return null;
    const collections = await Collection.find({
      customerId: customerIdQuery(customerId),
      refId: id,
    }).lean();
    for (const entry of collections) {
      this.addCollectionItem(entry);
    }
    return this.customerCollection[id] || null;
  }

  async updateCustomerCollectionItem(collection) {
    const storedCustomerId = normalizeStoredCustomerId(collection.customerId);
    const collectionItem = new CollectionItem({ ...collection, customerId: storedCustomerId });
    try {
      if (collectionItem.validate()) {
        await Collection.deleteMany({
          contentType: collectionItem.contentType,
          contentId: collectionItem.contentId,
          customerId: customerIdQuery(storedCustomerId),
          statusType: collectionItem.statusType,
          refId: collectionItem.refId,
        });
        const newCollection = new Collection(collectionItem.exportNewCollectionDBObject());
        await newCollection.save();
        return true;
      }
    } catch (error) {
      throw new Error('Invalid collection data: ' + error.message);
    }
    return false;
  }

  async updateCustomerCollection(collectionData) {
    try {
      let payload = collectionData;
      if (typeof payload === 'string') {
        payload = JSON.parse(payload);
      }
      if (!payload) {
        return { matched: 0, modified: 0, upserted: 0 };
      }

      const records = Array.isArray(payload) ? payload : [payload];
      const ensuredCollectedKeys = new Set();
      const bulkOperations = records.reduce((ops, entry) => {
        const {
          contentType,
          contentId,
          refId,
          customerId,
          statusType,
          status,
          context,
          date,
        } = entry || {};

        if (
          contentType === undefined ||
          contentId === undefined ||
          refId === undefined ||
          customerId === undefined ||
          statusType === undefined
        ) {
          throw new Error('Invalid collection data: ' + JSON.stringify(entry));
        }

        const storedCustomerId = normalizeStoredCustomerId(customerId);
        const updateFields = { customerId: storedCustomerId };
        if (status !== undefined) updateFields.status = status;
        if (context !== undefined) updateFields.context = context;
        if (date) {
          const parsedDate = new Date(date);
          if (!Number.isNaN(parsedDate.valueOf())) updateFields.date = parsedDate;
        } else {
          updateFields.date = new Date();
        }

        ops.push({
          updateOne: {
            filter: {
              contentType: Number(contentType),
              contentId: String(contentId),
              refId: String(refId),
              customerId: customerIdQuery(storedCustomerId),
              statusType: Number(statusType),
            },
            update: { $set: updateFields },
            upsert: true,
          },
        });

        // Keep strict statusType=65 invariant: whenever any active status (3/50/51/52) is written for a subject,
        // ensure a statusType=65 row exists via $setOnInsert (deduplicated per subject in bulk writes).
        const numericStatusType = Number(statusType);
        const isActiveStatus = status !== undefined && status !== 0;
        const collectKey = `${storedCustomerId}:${String(refId)}`;
        if (isActiveStatus && [3, 50, 51, 52].includes(numericStatusType) && !ensuredCollectedKeys.has(collectKey)) {
          ensuredCollectedKeys.add(collectKey);
          ops.push({
            updateOne: {
              filter: {
                contentType: 2,
                contentId: String(refId),
                refId: String(refId),
                customerId: customerIdQuery(storedCustomerId),
                statusType: 65,
              },
              update: {
                $setOnInsert: {
                  contentType: 2,
                  contentId: String(refId),
                  refId: String(refId),
                  customerId: storedCustomerId,
                  statusType: 65,
                  status: 1,
                  context: '',
                  date: updateFields.date || new Date(),
                },
              },
              upsert: true,
            },
          });
        }
        return ops;
      }, []);

      if (!bulkOperations.length) {
        return { matched: 0, modified: 0, upserted: 0 };
      }
      const result = await Collection.bulkWrite(bulkOperations, { ordered: false });
      return {
        matched: result.matchedCount ?? 0,
        modified: result.modifiedCount ?? 0,
        upserted: result.upsertedCount ?? 0,
      };
    } catch (error) {
      throw new Error('Failed to update customer collection: ' + error.message);
    }
  }

  addCollectionItem({ contentType, contentId, refId, customerId, statusType, status, context, date }) {
    if (!contentType || !contentId || !refId || !customerId || !statusType) {
      return false;
    }
    const cId = String(contentId);
    const rId = String(refId);
    const key = cId === rId ? cId : rId;
    let collectionItem = this.getCollectionItemByContentId(key);
    if (!collectionItem) {
      collectionItem = this.createCollectionItem(key);
    }

    if (contentType === 2) {
      switch (statusType) {
        case 65:
          collectionItem.collected = status !== 0;
          break;
        case 3:
          collectionItem.interested = status === 1;
          break;
        case 50:
          collectionItem.watchStatus = status;
          break;
        default:
          break;
      }
    } else if (contentType === 7) {
      if (!collectionItem.ep) collectionItem.ep = {};
      if (!collectionItem.ep[cId]) collectionItem.ep[cId] = {};
      if (statusType === 51) {
        // ADH episode download status (0 = none, 1 = preferred, 4 = non-preferred)
        collectionItem.ep[cId].status = status;
      } else if (statusType === 52) {
        // Episode watched status (1 = watched, 2 = in-progress partial playback, 0 = unwatched)
        // Strictly isolated from statusType=51
        const isWatched = status === 1;
        collectionItem.ep[cId].watched = isWatched;
        if (isWatched) {
          collectionItem.ep[cId].progress = 100;
          if (date) collectionItem.ep[cId].watchedAt = date;
        } else if (status === 2) {
          let parsedProgress = 0;
          if (typeof context === 'string' && context.trim()) {
            try {
              const obj = JSON.parse(context);
              const p = Number(obj?.progress);
              if (Number.isFinite(p) && p > 0) {
                parsedProgress = Math.min(99, Math.max(1, Math.round(p * 10) / 10));
              }
            } catch {
              const p = Number(context);
              if (Number.isFinite(p) && p > 0) {
                parsedProgress = Math.min(99, Math.max(1, Math.round(p * 10) / 10));
              }
            }
          }
          collectionItem.ep[cId].progress = parsedProgress;
          if (date) collectionItem.ep[cId].watchedAt = date;
        } else {
          collectionItem.ep[cId].progress = 0;
        }
      }
    }

    if (date) {
      const parsed = new Date(date);
      if (!Number.isNaN(parsed.valueOf())) {
        const prev = collectionItem.lastUpdate ? new Date(collectionItem.lastUpdate) : null;
        if (!prev || Number.isNaN(prev.valueOf()) || parsed.getTime() > prev.getTime()) {
          collectionItem.lastUpdate = date;
        }
        const isWatchEvent =
          (contentType === 7 && statusType === 52 && (status === 1 || status === 2)) ||
          (contentType === 2 && statusType === 50);
        if (isWatchEvent) {
          const prevW = collectionItem.lastWatchedAt ? new Date(collectionItem.lastWatchedAt) : null;
          if (!prevW || Number.isNaN(prevW.valueOf()) || parsed.getTime() > prevW.getTime()) {
            collectionItem.lastWatchedAt = date;
          }
        }
      }
    }
    return true;
  }

  createCollectionItem(key) {
    const k = String(key);
    const collectionItem = { contentId: k };
    this.customerCollection[k] = collectionItem;
    return collectionItem;
  }

  getCollectionItemByContentId(contentId) {
    return this.customerCollection[String(contentId)];
  }

  exportCustomerCollection({ includeUncollected = false } = {}) {
    const items = Object.values(this.customerCollection);
    if (includeUncollected) {
      return items;
    }
    return items.filter((item) => item?.collected === true);
  }
}

export default CustomerCollectionManager;
