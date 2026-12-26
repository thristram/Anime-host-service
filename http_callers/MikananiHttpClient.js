import axios from "axios";

const MIKANANI_API_URL = "https://mikanani.me/RSS";

class MikananiHttpClient {
    constructor() {
        this.apiUrl = MIKANANI_API_URL;
    }

    async getRSS(mikananiRssUrl){
        if (!mikananiRssUrl) {
            throw new Error("MIKANANI_RSS_URL is not configured");
        }
        const response = await axios.get(mikananiRssUrl);
        return this.parseResponse(response);
    }

    parseResponse(response){
        if(response.status === 200){
            return {
                success: true,
                data: response.data,
                message: 200
            }
        } else {
            return {
                success: false,
                data: null,
                message: response.statusText
            }
        }
    }
}

let mikananiHttpClient = new MikananiHttpClient();

export default mikananiHttpClient;
