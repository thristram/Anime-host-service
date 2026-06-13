import axios from "axios";

const BGM_API_URL = "http://127.0.0.1:5572/";

class BGMHttpClient {
    constructor() {
        this.apiUrl = BGM_API_URL;
    }

    async getCurrentJobList() {
        const params = {}
        const response = await axios.post(`${this.apiUrl}/job/list`, {
            params,
            validateStatus: (status) => status === 200
        });
        if(response.data && Array.isArray(response.data)){
            return response.data;
        }
        return response.data;
    }

    async checkJobStatus(jobId) {
        if(!jobId || !Array.isArray(jobId)) {
            return {
                success: false,
                data: null,
                message: 'Job ID is required'
            }
        }
        let checkJobStatusPromises = jobId.map(id => this.getCheckJobStatusPromise(id));
        const details = await Promise.all(checkJobStatusPromises);
        const jobStatusList = details.filter(Boolean);
        const activeJobs = await getCurrentJobList();
        return {
            success: true,
            data: {
                jobStatusList,
                activeJobs,
            },
        };
    }

    getCheckJobStatusPromise(jobId) {
        return axios.post(`${this.apiUrl}/job/status`, { jobId });
    }

    async copyFile(sourceName, sourcePath, destinationName, destinationPath) {
        const params = {
            "srcFs" : sourcePath,
            "srcRemote": sourceName,
            "dstFs" : destinationPath,
            "dstRemote": destinationName,
            "_async": true
        }
        const response = await axios.post(
            `${this.apiUrl}/operations/copyfile`, {
                params, 
                validateStatus: (status) => status === 200
        });
        if(response.data){
            return {
                executeId: response.data.executeId,
                jobId: response.data.jobId,
            }
        }
    }
   

    /* Ongoing
    {
        "duration": 0,
        "endTime": "0001-01-01T00:00:00Z",
        "error": "",
        "executeId": "e9c75e48-dd39-469a-8a2d-c894b923b39d",
        "finished": false,
        "group": "job/21",
        "id": 21,
        "output": null,
        "startTime": "2026-06-02T22:21:39.828594-07:00",
        "success": false
    }
    Success
    {
        "duration": 26.50898975,
        "endTime": "2026-06-02T22:22:06.337475-07:00",
        "error": "",
        "executeId": "e9c75e48-dd39-469a-8a2d-c894b923b39d",
        "finished": true,
        "group": "job/21",
        "id": 21,
        "output": {},
        "startTime": "2026-06-02T22:21:39.828594-07:00",
        "success": true
    }

    Failed response:
    {
        "duration": 0.002138958,
        "endTime": "2026-06-02T22:23:21.070933-07:00",
        "error": "mkdir /Volumes/SeattleMedia: permission denied",
        "executeId": "e9c75e48-dd39-469a-8a2d-c894b923b39d",
        "finished": true,
        "group": "job/32",
        "id": 32,
        "output": {},
        "startTime": "2026-06-02T22:23:21.068794-07:00",
        "success": false
    }


    
    */
    
}