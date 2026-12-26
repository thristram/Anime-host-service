const EPISODE_TYPE_TO_NUMERIC = {
  MAIN: 0,
  SP: 1,
  OP: 2,
  ED: 3,
  PV: 4,
  MAD: 5,
  OTHER: 6,
};

export function episodeTypeToNumeric(epType) {
  return EPISODE_TYPE_TO_NUMERIC[String(epType || 'OTHER').toUpperCase()] ?? 6;
}

export function formatDurationSeconds(durationSec) {
  if (durationSec === null || durationSec === undefined || Number.isNaN(Number(durationSec))) {
    return '';
  }
  const total = Math.max(0, Math.floor(Number(durationSec)));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

class AnimeEpisode {
  constructor(episode) {
    this.id = String(episode.id);
    this.subjectId = episode.subjectId || null;
    this.episodeType = episode.episodeType || 'MAIN';
    this.type = typeof episode.type === 'number' ? episode.type : episodeTypeToNumeric(this.episodeType);
    this.name = episode.names?.original ?? episode.name ?? '';
    this.localizedName = episode.names?.zh ?? episode.localizedName ?? episode.name_cn ?? '';
    this.description = episode.description || '';
    this.airdate = episode.airDate ? new Date(episode.airDate) : (episode.airdate ? new Date(episode.airdate) : null);

    const rawDuration = episode.durationSec ?? episode.duration ?? null;
    if (typeof rawDuration === 'number' && Number.isFinite(rawDuration)) {
      this.durationSec = rawDuration;
      this.duration = formatDurationSeconds(rawDuration);
    } else if (typeof rawDuration === 'string') {
      this.duration = rawDuration;
      this.durationSec = null;
    } else {
      this.duration = '';
      this.durationSec = null;
    }

    this.sort = Number(episode.sort ?? 0);
    this.epNumber = episode.epNumber ?? null;
    this.episodeNumber = this.epNumber != null ? `EP${this.epNumber}` : (this.sort > 0 ? `EP${this.sort}` : `EP${this.id}`);
    this.externalRefs = Array.isArray(episode.externalRefs) ? episode.externalRefs : [];
  }
}

export default AnimeEpisode;
