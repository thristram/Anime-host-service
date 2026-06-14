import axios from "axios";

const MIKANANI_API_URL = "https://mikanani.me/RSS";
const MIKANANI_RSS_TOKEN = "1fLKubYSJC1sjoDS1ZHzbXQOFy23wBjIYsvN4cuhOIU%3d";

class MikananiHttpClient {
    constructor() {
        this.apiUrl = MIKANANI_API_URL;
    }

    async getRSS(){
        const response = await axios.get(`${this.apiUrl}/MyBangumi?token=${MIKANANI_RSS_TOKEN}`);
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
