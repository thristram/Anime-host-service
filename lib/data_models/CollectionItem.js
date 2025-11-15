class CollectionItem {
  constructor(collection) {
    this.refId = collection.refId;
    this.customerId = collection.customerId;
    
    this.contentType = collection.contentType;
    this.contentId = collection.contentId;
    this.statusType = collection.statusType;
    this.status = collection.status || 0;
    this.context = collection.context || "";
    
    this.date = collection.date || new Date();
  }
  validate(){
    if(!this.contentType || !this.contentId || !this.refId || !this.customerId || !this.statusType){
      throw new Error('Invalid collection item: ' + JSON.stringify(this))
    }
    return true
  }

  updateMikananiId(mikananiId){
    this.contentType = 2;
    this.contentId = this.refId;
    this.statusType = 67;
    this.status = 1;
    this.context = mikananiId;
    return this
  }
  updateAnimeId(){
    this.contentType = 2;
    this.contentId = this.refId;
    this.statusType = 65;
    this.status = 1;
    return this
  }
  updateSubtitle(subtitle){
    this.contentType = 2;
    this.contentId = this.refId;
    this.statusType = 66;
    this.status = 1;
    this.context = subtitle;
    return this
  }

  exportNewCollectionDBObject(){
    return {
        contentType: this.contentType,
        contentId: this.contentId,
        refId: this.refId,
        customerId: this.customerId,
        statusType: this.statusType,
        status: this.status,
        context: this.context,
        date: this.date,
      }
  }
  toJSON(){
    return {
      contentType: this.contentType,
      contentId: this.contentId,
      refId: this.refId,
      customerId: this.customerId,
      statusType: this.statusType,
      status: this.status,
      context: this.context,
      date: this.date,
    }
  }
}

export default CollectionItem;