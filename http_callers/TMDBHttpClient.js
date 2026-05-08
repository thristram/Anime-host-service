import axios from "axios";

const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_READ_ACCESS_TOKEN =
  process.env.TMDB_ACCESS_TOKEN || "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI3OGE5ODlmZTFjMTJkNTI2YTZlNmRlNzNhY2M3YWJjMSIsIm5iZiI6MTczODY0NjQ4NS42NjEsInN1YiI6IjY3YTFhM2Q1MGY5NmY0MTZkZjAyZjhmOCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.JapufIVE4lY8iZLCXqoMMqWfrLhHrDJGEG2LKNTFpMM";

class TMDBHttpClient {
  constructor() {
    this.apiUrl = TMDB_API_BASE;
    this.token = TMDB_READ_ACCESS_TOKEN;
    this.axios = axios.create({
        baseURL: this.apiUrl,
        headers: {
            'accept': "application/json",
            'Authorization': `Bearer ${this.token}`,
        }
    })
  }

  /**
   * Search TMDB TV by name. Returns the numeric id only when there is exactly one match; otherwise null.
   */
  async getTMDBIdByAnimeName(name) {
    if (!name || typeof name !== "string") {
      return null;
    }

    console.log("External API Call: getTMDBIdByAnimeName", name);

    if (!this.token) {
      console.warn("TMDB access token missing; set TMDB_ACCESS_TOKEN or TMDB_API_KEY");
      return null;
    }

    try {
      const response = await this.axios.get(`/search/tv`, {
        params: {
          query: name.trim(),
          include_adult: false,
          language: "en-US",
          page: 1,
        },
        validateStatus: (status) => status === 200,
      });

      const results = response.data?.results;
      if (!Array.isArray(results) || results.length !== 1) {
        return -1;
      }

      const id = results[0]?.id;
      return typeof id === "number" ? id : -1;
    } catch (err) {
      console.error("getTMDBIdByAnimeName failed:", err.message);
      return null;
    }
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

const tmdbHttpClient = new TMDBHttpClient();

export default tmdbHttpClient;
