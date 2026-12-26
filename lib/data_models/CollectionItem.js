class CollectionItem {
  constructor(collection) {
    this.refId = collection.refId !== undefined && collection.refId !== null ? String(collection.refId) : '';
    this.customerId = collection.customerId;
    this.contentType = Number(collection.contentType);
    this.contentId = collection.contentId !== undefined && collection.contentId !== null ? String(collection.contentId) : '';
    this.statusType = Number(collection.statusType);
    this.status = collection.status ?? 0;
    this.context = collection.context || '';
    this.date = collection.date || new Date();
  }

  validate() {
    if (!this.contentType || !this.contentId || !this.refId || !this.customerId || !this.statusType) {
      throw new Error('Invalid collection item: ' + JSON.stringify(this));
    }
    return true;
  }

  updateAnimeId() {
    this.contentType = 2;
    this.contentId = this.refId;
    this.statusType = 65;
    this.status = 1;
    return this;
  }

  updateSubtitle(subtitle) {
    this.contentType = 2;
    this.contentId = this.refId;
    this.statusType = 66;
    this.status = subtitle ? 1 : 0;
    this.context = subtitle || '';
    return this;
  }

  exportNewCollectionDBObject() {
    return {
      contentType: this.contentType,
      contentId: this.contentId,
      refId: this.refId,
      customerId: this.customerId,
      statusType: this.statusType,
      status: this.status,
      context: this.context,
      date: this.date,
    };
  }

  toJSON() {
    return this.exportNewCollectionDBObject();
  }
}

export default CollectionItem;
