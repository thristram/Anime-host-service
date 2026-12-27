import 'dotenv/config';
import axios from 'axios';

class AKSHttpClient {
  constructor(options = {}) {
    this.baseUrl = (options.baseUrl || process.env.AKS_BASE_URL || 'http://127.0.0.1:4320').replace(/\/+$/, '');
    this.token = options.token ?? process.env.AKS_AUTH_TOKEN ?? '';
    this.axios = axios.create({
      baseURL: this.baseUrl,
      timeout: Number(process.env.AKS_TIMEOUT_MS || 15000),
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
    });
  }

  async health() {
    const response = await this.axios.get('/health');
    return response.data;
  }

  async status() {
    const response = await this.axios.get('/v1/status');
    return response.data;
  }

  async search(query, { entityTypes = ['SUBJECT'], mediaTypes = ['ANIME'], fallback = 'live', limit = 15 } = {}) {
    const response = await this.axios.post('/v1/search', {
      query,
      entityTypes,
      mediaTypes,
      fallback,
      limit,
    });
    return response.data;
  }

  async getSubject(aksSubjectId, { include = ['episodes', 'work'], refresh = 'auto' } = {}) {
    const params = {};
    if (include.length > 0) params.include = include.join(',');
    if (refresh) params.refresh = refresh;
    const response = await this.axios.get(`/v1/subjects/${encodeURIComponent(aksSubjectId)}`, { params });
    return response.data;
  }

  async batchSubjects(ids, { include = ['episodes', 'work'], refresh = 'auto' } = {}) {
    if (!Array.isArray(ids) || ids.length === 0) {
      return { meta: { freshness: 'SNAPSHOT' }, data: { items: {}, missing: [], redirects: {} } };
    }
    const items = {};
    const missing = [];
    const redirects = {};
    let meta = null;

    // AKS caps batch requests at 200 IDs.
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const response = await this.axios.post('/v1/subjects/batch', {
        ids: chunk,
        include,
        refresh,
      });
      meta = response.data?.meta || meta;
      const data = response.data?.data || {};
      Object.assign(items, data.items || {});
      if (Array.isArray(data.missing)) missing.push(...data.missing);
      Object.assign(redirects, data.redirects || {});
    }

    return { meta, data: { items, missing, redirects } };
  }

  async getEpisodes(aksSubjectId, { types = [], refresh = 'auto' } = {}) {
    const params = {};
    if (types.length > 0) params.types = types.join(',');
    if (refresh) params.refresh = refresh;
    const response = await this.axios.get(`/v1/subjects/${encodeURIComponent(aksSubjectId)}/episodes`, { params });
    return response.data;
  }

  async resolveExternal(refs, { fallback = 'local', autoCreate = false } = {}) {
    const response = await this.axios.post('/v1/resolve/external', {
      refs,
      fallback,
      autoCreate,
    });
    return response.data;
  }

  async upsertMapping(aksSubjectId, mapping) {
    const response = await this.axios.put(
      `/v1/subjects/${encodeURIComponent(aksSubjectId)}/mappings`,
      mapping
    );
    return response.data;
  }

  async syncSubject(aksSubjectId, options = {}) {
    const response = await this.axios.post(
      `/v1/subjects/${encodeURIComponent(aksSubjectId)}/sync`,
      options
    );
    return response.data;
  }
}

const aksHttpClient = new AKSHttpClient();
export { AKSHttpClient };
export default aksHttpClient;
