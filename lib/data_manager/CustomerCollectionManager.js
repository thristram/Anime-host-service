import Collection from "../../models/Collection.js";
import CollectionItem from "../data_models/CollectionItem.js";

class CustomerCollectionManager {
  constructor() {
    this.customerCollection = {};
  }

  async collectAnime(customerId, { animeId, subtitle }) {
    if (!customerId || !animeId) {
      throw new Error('Invalid anime data: ' + JSON.stringify({ animeId, subtitle }));
    }
    const id = String(animeId);
    const collectionItemsArray = [
      new CollectionItem({ customerId, refId: id }).updateAnimeId().exportNewCollectionDBObject(),
    ];
    if (subtitle) {
      collectionItemsArray.push(
        new CollectionItem({ customerId, refId: id }).updateSubtitle(subtitle).exportNewCollectionDBObject()
      );
    }
    await this.updateCustomerCollection(collectionItemsArray);
  }

  async deleteCollectedAnime(customerId, animeId) {
    if (!customerId || !animeId) {
      throw new Error('Invalid arguments for deleteCollectedAnime');
    }
    const id = String(animeId);
    const filter = {
      customerId,
      refId: id,
    };
    const result = await Collection.deleteMany(filter);
    return {
      deletedCount: result.deletedCount ?? 0,
      filter,
    };
  }

  async getCustomerAnimeCollection(customerId) {
    const collections = await Collection.find({ customerId });
    for (const entry of collections) {
      this.addCollectionItem(entry);
    }
    return this.customerCollection;
  }

  async updateCustomerCollectionItem(collection) {
    const collectionItem = new CollectionItem(collection);
    try {
      if (collectionItem.validate()) {
        await Collection.deleteMany({
          contentType: collectionItem.contentType,
          contentId: collectionItem.contentId,
          customerId: collectionItem.customerId,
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

        const updateFields = {};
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
              customerId: Number(customerId),
              statusType: Number(statusType),
            },
            update: { $set: updateFields },
            upsert: true,
          },
        });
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
          collectionItem.collected = true;
          break;
        case 3:
          collectionItem.interested = status === 1;
          break;
        case 66:
          collectionItem.subtitle = context;
          break;
        case 50:
          collectionItem.watchStatus = status;
          break;
        default:
          break;
      }
    } else if (contentType === 7) {
      if (!collectionItem.ep) collectionItem.ep = {};
      if (statusType === 51) {
        collectionItem.ep[cId] = { status };
      }
    }

    collectionItem.lastUpdate = date;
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

  exportCustomerCollection() {
    return Object.values(this.customerCollection);
  }
}

export default CustomerCollectionManager;
