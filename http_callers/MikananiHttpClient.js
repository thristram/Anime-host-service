import axios from 'axios';

class MikananiHttpClient {
  async getRSS(mikananiRssUrl) {
    if (!mikananiRssUrl) {
      throw new Error('MIKANANI_RSS_URL is not configured');
    }
    const response = await axios.get(mikananiRssUrl, { timeout: 15000 });
    return this.parseResponse(response);
  }

  parseResponse(response) {
    if (response.status === 200) {
      return {
        success: true,
        data: response.data,
        message: 200,
      };
    }
    return {
      success: false,
      data: null,
      message: response.statusText,
    };
  }
}

export default new MikananiHttpClient();
