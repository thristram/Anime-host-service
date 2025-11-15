import axios from "axios";

const BGM_API_URL = "https://next.bgm.tv/p1/";

class BGMHttpClient {
    constructor() {
        this.apiUrl = BGM_API_URL;
    }
    async getAnimeInfo(bgmId){
        console.log('External API Call: getAnimeInfo', bgmId);
        const response = await axios.get(`${this.apiUrl}subjects/${bgmId}`);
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

let bgmHttpClient = new BGMHttpClient();

export default bgmHttpClient;
