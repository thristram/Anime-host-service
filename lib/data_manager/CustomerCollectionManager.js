import Collection from "../../models/Collection.js"
import CollectionItem from "../data_models/CollectionItem.js"

class CustomerCollectionManager {
  constructor() {
    this.customerCollection = {}
    this.testdata = ''
  }

  // Public Methods
  async collectAnime(customerId, {animeId, mikananiId, subtitle}){
    if(!customerId || !animeId){
        throw new Error('Invalid anime data: ' + JSON.stringify({animeId, bgmId, mikananiId, subtitle}))
    }
    let collectionItemsArray = [
        new CollectionItem({ customerId: customerId, refId: animeId }).updateMikananiId(mikananiId).exportNewCollectionDBObject()
    ]
    if(mikananiId){
        collectionItemsArray.push(new CollectionItem({ customerId: customerId, refId: animeId }).updateMikananiId(mikananiId).exportNewCollectionDBObject())
    }
    if(subtitle){
        collectionItemsArray.push(new CollectionItem({ customerId: customerId, refId: animeId }).updateSubtitle(subtitle).exportNewCollectionDBObject())
    }
    console.log(collectionItemsArray)
    await this.updateCustomerCollection(collectionItemsArray)
  }
  async deleteCollectedAnime(customerId, animeId){
    if(!customerId || !animeId){
        throw new Error('Invalid arguments for deleteCollectedAnime')
    }

    const filter = {
        customerId,
        contentType: 2,
        contentId: animeId,
        refId: animeId
    }

    const result = await Collection.deleteMany(filter)
    return {
        deletedCount: result.deletedCount ?? 0,
        filter
    }
  }
  async getCustomerAnimeCollection(customerId){
    let collections = await Collection.find({customerId: customerId});
    for(let collectionIndex in collections){
        this.addCollectionItem(collections[collectionIndex])
    }
    return this.customerCollection
  }


  async updateCustomerCollectionItem(collection){
    
    let collectionItem = new CollectionItem(collection)

    try {
        if(collectionItem.validate()){
            const collection = await Collection.findOne({ 
                contentType: collectionItem.contentType, 
                contentId: collectionItem.contentId, 
                customerId: collectionItem.customerId, 
                statusType: collectionItem.statusType,
                refId: collectionItem.refId
            });
            if(collection){
                console.log('updating collection', collection._id, collection.status)
                collection.status = collectionItem.status;
                collection.context = collectionItem.context;
                collection.date = collectionItem.date;
                await collection.save();
            }   else {
                const newCollection = new Collection( collectionItem.exportNewCollectionDBObject() );
                await newCollection.save();
            }
            return true
        }
    } catch (error) {
      throw new Error('Invalid collection data: ' + error.message)
    }

    return false
  }
  async updateCustomerCollection(collectionData){
    try {
      let payload = collectionData;

      if (typeof payload === 'string') {
        payload = JSON.parse(payload);
      }

      if (!payload) {
        return { matched: 0, modified: 0, upserted: 0 };
      }

      const records = Array.isArray(payload) ? payload : [payload];

      const bulkOperations = records.reduce((ops, entry, index) => {
        const {
          contentType,
          contentId,
          refId,
          customerId,
          statusType,
          status,
          context,
          date
        } = entry || {};

        if (
          contentType === undefined ||
          contentId === undefined ||
          refId === undefined ||
          customerId === undefined ||
          statusType === undefined
        ) {
          throw new Error('Invalid collection data: ' + JSON.stringify(entry))
        }
        
        const updateFields = {};

        if (status !== undefined) {
          updateFields.status = status;
        }

        if (context !== undefined) {
          updateFields.context = context;
        }

        if (date) {
          const parsedDate = new Date(date);
          if (!Number.isNaN(parsedDate.valueOf())) {
            updateFields.date = parsedDate;
          }
        } else {
          updateFields.date = new Date();
        }

        ops.push({
          updateOne: {
            filter: {
              contentType,
              contentId,
              refId,
              customerId,
              statusType
            },
            update: {
              $set: updateFields
            },
            upsert: true
          }
        });

        return ops;
      }, []);

      if (!bulkOperations.length) {
        return { matched: 0, modified: 0, upserted: 0 };
      }
      const result = await Collection.bulkWrite(bulkOperations, {
        ordered: false
      });

      return {
        matched: result.matchedCount ?? 0,
        modified: result.modifiedCount ?? 0,
        upserted: result.upsertedCount ?? 0
      };
    } catch (error) {
        throw new Error('Failed to update customer collection: ' + error.message)
    }
  }

  // Private Methods
  addCollectionItem({contentType, contentId, refId, customerId, statusType, status, context, date}){
    if(contentType && contentId && refId && customerId && statusType){
        let collectionItem = null
        if(contentId === refId){
            collectionItem = this.getCollectionItemByContentId(contentId)
        }   else  {
            collectionItem = this.getCollectionItemByContentId(refId)
        }
        if(!collectionItem){
            collectionItem = this.createCollectionItem(contentId, refId)
        }
        if(contentType === 2){
            switch(statusType){
                case 65:
                    collectionItem.collected = true
                    break;
                case 3:
                    collectionItem.interested = (status === 1)
                    break;
                case 66:
                    collectionItem.subtitle = context
                    break;
                case 67:
                    collectionItem.mikananiId = context
                    break;
                case 50:
                    collectionItem.watchStatus = status
                    break;
                default:
                    break;
            }
        }   else if(contentType === 7){
            

            if(!collectionItem.ep){
                collectionItem.ep = {}
            }
            switch(statusType){
                case 51:
                    collectionItem.ep[contentId] = {
                        status: status,
                    }
                    break;
            }

            
        }
        
        collectionItem.lastUpdate = date;
        return true
    }
    return false
  }

  
  createCollectionItem(contentId, refId){
    if(contentId && refId){
        let collectionItemIndex = (contentId === refId) ? contentId : refId + ""
        let collectionItem = {contentId: collectionItemIndex}
        this.customerCollection[collectionItemIndex + ""] = collectionItem
        return collectionItem
    }
  }
  getCollectionItemByContentId(contentId){
    return this.customerCollection[contentId + ""]
  }

  async fetchCollectionItem(customerId, contentId, refId, collectionType){
    return await Collection.findOne({
      contentType: collectionType,
      contentId: contentId,
      refId: refId,
      customerId: customerId
    })
  }


  exportCustomerCollection(){
    return Object.values(this.customerCollection)
  }
}

export default CustomerCollectionManager