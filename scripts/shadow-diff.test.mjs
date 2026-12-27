import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import axios from 'axios';

import { AKSHttpClient } from '../http_callers/AKSHttpClient.js';
import AnimeManager from '../lib/data_manager/AnimeManager.js';
import Anime from '../models/Anime.js';
import AnimePreference from '../models/AnimePreference.js';
import AnimeFileKeywords from '../models/AnimeFileKeywords.js';
import AnimeData from '../lib/data_models/AnimeData.js';
import AnimeFile from '../lib/data_models/AnimeFile.js';
import animeRoutes from '../routes/anime.js';
import { compareLegacyAndNewAnime } from './shadow-compare.js';

const AKS_BINARY = '/Users/thristram/Developer/anime-knowledge-service/target/release/aks';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', reject);
  });
}

function runCommand(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('exit', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} ${args.join(' ')} exited ${code}\nstdout: ${stdout}\nstderr: ${stderr}`));
    });
  });
}

async function waitForReady(url, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await axios.get(`${url}/ready`, { timeout: 1000 });
      if (res.status === 200) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`AKS did not become ready at ${url} within ${timeoutMs}ms`);
}

function startMockUpstream() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url?.startsWith('/subjects/')) {
        const id = req.url.split('/').pop();
        res.end(JSON.stringify({ images: { large: `https://lain.bgm.tv/pic/cover/l/${id}.jpg` } }));
        return;
      }
      if (req.url?.startsWith('/v0/subjects/')) {
        const id = req.url.split('/').pop();
        res.end(JSON.stringify({ id: Number(id), type: 2, platform: 'TV', name: '呪術廻戦 第2期', images: { large: `https://lain.bgm.tv/pic/cover/l/${id}.jpg` } }));
        return;
      }
      if (req.url?.startsWith('/tv/95479')) {
        res.end(JSON.stringify({ id: 95479, original_name: 'JUJUTSU KAISEN', name: 'JUJUTSU KAISEN', first_air_date: '2020-10-03' }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not found' }));
    });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function writeJjkFixture(dir) {
  await fs.mkdir(dir, { recursive: true });
  const subjects = [
    {
      id: 294993, type: 2, platform: 1, name: '呪術廻戦', name_cn: '咒术回战',
      date: '2020-10-03', eps: 24, score: 7.8, rank: 500, nsfw: false,
      summary: 'S1', tags: [{ name: '热血', count: 1000 }],
      infobox: '|英文名= Jujutsu Kaisen\n|片长= 24分钟',
    },
    {
      id: 369304, type: 2, platform: 1, name: '呪術廻戦 第2期', name_cn: '咒术回战 第二季',
      date: '2023-07-06', eps: 23, score: 8.1, rank: 300, nsfw: false,
      summary: 'S2', tags: [{ name: '热血', count: 900 }],
      infobox: '|英文名= Jujutsu Kaisen Season 2\n|片长= 24分钟',
    },
    {
      id: 331752, type: 2, platform: 3, name: '劇場版 呪術廻戦 0', name_cn: '剧场版 咒术回战 0',
      date: '2021-12-24', eps: 1, score: 7.6, nsfw: false,
      summary: 'Movie 0', infobox: '|英文名= Jujutsu Kaisen 0',
    },
  ];
  await fs.writeFile(dir + '/subject.jsonlines', subjects.map((s) => JSON.stringify(s)).join('\n'));

  const episodes = [
    { id: 2001, subject_id: 369304, type: 0, sort: 25, ep: 1, name: '懐玉', name_cn: '怀玉', airdate: '2023-07-06', duration: '00:24:00' },
    { id: 2002, subject_id: 369304, type: 0, sort: 26, ep: 2, name: '懐玉-弐-', name_cn: '怀玉-贰-', airdate: '2023-07-13', duration: '00:24:00' },
    { id: 2099, subject_id: 369304, type: 1, sort: 1, name: '特別編', name_cn: '特别篇', airdate: '2023-08-01', duration: '24分钟' },
  ];
  await fs.writeFile(dir + '/episode.jsonlines', episodes.map((e) => JSON.stringify(e)).join('\n'));
}

test('shadow mode diff against real compiled Rust AKS binary', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aks-shadow-'));
  const fixtureDir = path.join(tmpRoot, 'fixture');
  const dataRoot = path.join(tmpRoot, 'aks-data');
  const { server: mockUpstream, url: upstreamUrl } = await startMockUpstream();
  const aksPort = await getFreePort();
  const aksUrl = `http://127.0.0.1:${aksPort}`;
  let aksProc = null;
  let hostServer = null;

  const origFind = Anime.find;
  try {
    await writeJjkFixture(fixtureDir);

    const aksEnv = {
      AKS_HOST: '127.0.0.1',
      AKS_PORT: String(aksPort),
      AKS_DATA_ROOT: dataRoot,
      SNAPSHOT_SOURCE: 'local',
      BGM_API_BASE: upstreamUrl,
      BGM_NEXT_API_BASE: upstreamUrl,
      TMDB_API_BASE: upstreamUrl,
      TMDB_ACCESS_TOKEN: 'shadow-test-token',
      AKS_LOG: 'warn',
    };

    // 1. Build real SQLite + FTS5 snapshot using the compiled Rust binary
    await runCommand(AKS_BINARY, ['ingest', 'build', '--input', fixtureDir, '--version', 'shadow-test'], aksEnv);

    // 2. Boot real AKS server
    aksProc = spawn(AKS_BINARY, ['serve'], { env: { ...process.env, ...aksEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    await waitForReady(aksUrl);

    const aksClient = new AKSHttpClient({ baseUrl: aksUrl });

    // 3. Resolve S2 bangumi ID -> AKS ID and pin TMDB + Mikanani overrides
    const resolveResp = await aksClient.resolveExternal([
      { provider: 'bangumi', entityType: 'subject', externalId: '369304' },
    ]);
    const s2AksId = resolveResp.data.resolved[0].aksId;
    assert.ok(s2AksId && s2AksId.startsWith('aks_subj_'));

    await aksClient.upsertMapping(s2AksId, {
      provider: 'tmdb',
      entityType: 'tv',
      externalId: '95479',
      seasonNumber: 2,
      episodeOffset: 24,
      status: 'MANUAL_PINNED',
    });
    await aksClient.upsertMapping(s2AksId, {
      provider: 'mikanani',
      entityType: 'bangumi',
      externalId: '2278',
      status: 'MANUAL_PINNED',
    });

    // Stub Host MongoDB personal preference lookup (read-only)
    const prefsDoc = {
      aksSubjectId: s2AksId,
      preferredFileName: 'JJK',
      preferredFolderPath: '/anime/jjk/s2',
      nsfwFolder: false,
    };
    Anime.find = () => ({
      async lean() {
        return [prefsDoc];
      },
    });

    // 4. Compare AnimeManager output against legacy eb5d8e4 contract baseline
    const manager = new AnimeManager(aksClient);
    const list = await manager.getAnimeByIds([s2AksId]);
    assert.equal(list.length, 1);
    const newJson = list[0].toJSON();

    const legacyExpected = {
      originalName: '呪術廻戦 第2期',
      localizedName: '咒术回战 第二季',
      displayName: '咒术回战 第二季',
      score: 8.1,
      totalEpisodes: 23,
      airDate: new Date('2023-07-06').toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }),
      images: 'https://lain.bgm.tv/pic/cover/l/369304.jpg',
      tmdbId: '95479',
      tmdbSeasonId: 2,
      tmdbEpisodeOffset: 24,
      tmdbStartYear: 2020,
      tmdbOriginalName: 'JUJUTSU KAISEN',
      mikananiId: '2278',
      preferredFileName: 'JJK',
      preferredFolderPath: '/anime/jjk/s2',
      nsfwFolder: false,
      fullFileName: 'JJK (2020) S02E',
      episodes: [
        { type: 0, sort: 25, name: '懐玉', localizedName: '怀玉', duration: '00:24:00' },
        { type: 0, sort: 26, name: '懐玉-弐-', localizedName: '怀玉-贰-', duration: '00:24:00' },
        { type: 1, sort: 1, name: '特別編', localizedName: '特别篇', duration: '24:00' },
      ],
    };

    const diff = compareLegacyAndNewAnime(legacyExpected, newJson);
    assert.equal(
      diff.exactMatch,
      true,
      `Unexpected shadow diff detected: ${JSON.stringify(diff, null, 2)}`
    );

    // 5. Verify /api/anime/:id/episodes returns the EXACT same AnimeEpisode shape as data.episodes
    const epList = await manager.getEpisodesBySubjectId(s2AksId);
    assert.equal(epList.length, 3);
    assert.equal(epList[0].type, 0);
    assert.equal(epList[0].sort, 25);
    assert.equal(epList[0].localizedName, '怀玉');
    assert.equal(epList[0].duration, '24:00');
    assert.equal(epList[0].durationSec, 1440);
    assert.equal(epList[2].type, 1);

    // 6. Verify AnimeFile filename matching resolves string AKS episode ID + rename template
    const animeObj = new AnimeData();
    animeObj.initFromAKSSubject({
      ...newJson,
      names: { original: newJson.originalName, zh: newJson.localizedName, en: newJson.englishName, aliases: newJson.nameAlias },
      airDate: newJson.airDateIso,
      images: newJson.imageSet,
      episodes: epList,
    });
    animeObj.initFromHostPrefs(prefsDoc);
    const file = new AnimeFile('fm-shadow');
    file.initFromKeywordSearch('k_jjk', s2AksId, 0, true, animeObj);
    file.initFromFileInfo('[LoliHouse] Jujutsu Kaisen S2 - 01 [1080p].mkv', '/downloads/[LoliHouse] Jujutsu Kaisen S2 - 01 [1080p].mkv', '.mkv', 500000000, new Date());
    const matchedEp = file.getEpisodeObject();
    assert.ok(matchedEp);
    assert.ok(matchedEp.id.startsWith('aks_ep_'));
    assert.equal(matchedEp.sort, 25);
    assert.equal(file.toJSON().preferredFileName, 'JJK (2020) S02E01.mkv');
    assert.equal(file.toJSON().animeId, s2AksId);
    assert.equal(file.toJSON().episodeId, matchedEp.id);

    // 7. Verify pure MongoDB anime_preferences Express routes (zero AKS proxy dependency)
    const origPrefFind = AnimePreference.find;
    const origPrefFindOne = AnimePreference.findOne;
    const origKwFind = AnimeFileKeywords.find;
    const prefDocWithSub = {
      aksSubjectId: s2AksId,
      preferredFileName: 'JJK',
      preferredFolderPath: '/anime/jjk/s2',
      nsfwFolder: false,
      preferredSubtitle: 'LoliHouse',
    };
    const kwDocs = [
      { keyword: 'Jujutsu', animeId: s2AksId, offset: 0, isPreferred: false },
      { keyword: 'Jujutsu Kaisen S2', animeId: s2AksId, offset: 0, isPreferred: true },
    ];
    AnimePreference.find = () => ({ select: () => ({ lean: async () => [prefDocWithSub] }) });
    AnimePreference.findOne = () => ({ select: () => ({ lean: async () => prefDocWithSub }) });
    AnimeFileKeywords.find = () => ({ select: () => ({ lean: async () => kwDocs }) });
    try {
      const app = express();
      app.use(express.json());
      app.use('/api/anime', animeRoutes);
      hostServer = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const hostBase = `http://127.0.0.1:${hostServer.address().port}`;

      // Removed AKS proxy routes must return 404
      const removedRes = await axios.get(`${hostBase}/api/anime/search`, {
        params: { q: '咒术' },
        validateStatus: () => true,
      });
      assert.equal(removedRes.status, 404);

      const bulkPrefRes = await axios.post(`${hostBase}/api/anime/preferences/bulk`, { ids: [s2AksId] });
      assert.equal(bulkPrefRes.data.success, true);
      assert.equal(bulkPrefRes.data.count, 1);
      assert.equal(bulkPrefRes.data.data[0].preferredSubtitle, 'LoliHouse');

      const singlePrefRes = await axios.get(`${hostBase}/api/anime/${encodeURIComponent(s2AksId)}/preferences`);
      assert.equal(singlePrefRes.data.success, true);
      assert.equal(singlePrefRes.data.data.preferredFolderPath, '/anime/jjk/s2');

      const kwRes = await axios.get(`${hostBase}/api/anime/keywords`);
      assert.equal(kwRes.data.success, true);
      assert.equal(kwRes.data.data[0].keyword, 'Jujutsu Kaisen S2');
    } finally {
      AnimePreference.find = origPrefFind;
      AnimePreference.findOne = origPrefFindOne;
      AnimeFileKeywords.find = origKwFind;
    }
  } finally {
    Anime.find = origFind;
    if (hostServer) hostServer.close();
    if (aksProc) aksProc.kill('SIGTERM');
    mockUpstream.close();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});
