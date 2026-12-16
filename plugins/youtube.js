const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { PassThrough, Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { DisTubeError, ExtractorPlugin, Playlist, Song } = require('distube');

const YOUTUBE_URL_REGEX = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/|embed\/|playlist\?list=|channel\/|c\/|user\/|@)|youtu\.be\/)[\w\-/?=&%#+.@]+$/i;
const BOT_OR_AUTH_ERROR_REGEX = /sign in|not a bot|confirm your age|login|403|unavailable|cookies|forbidden|po token|bot/i;
const PROXY_ENTRY_TTL_MS = 15 * 60 * 1000;
const YTDL_LIGHTWEIGHT_CLIENTS = ['visionos', 'web_embedded', 'tv'];
const YTDLP_COOKIELESS_CLIENTS = 'android_vr,tv_embedded,web_embedded';
const YTDLP_COOKIE_CLIENTS = 'tv_embedded,web_embedded,tv';

function loadCookies(cookiesFile) {
  if (!cookiesFile) {
    return { cookieObjects: undefined, netscapeFile: null };
  }

  const resolvedPath = path.isAbsolute(cookiesFile)
    ? cookiesFile
    : path.resolve(__dirname, '..', cookiesFile);

  if (!fs.existsSync(resolvedPath)) {
    return { cookieObjects: undefined, netscapeFile: null };
  }

  try {
    const raw = fs.readFileSync(resolvedPath, 'utf8').trim();
    if (!raw) {
      return { cookieObjects: undefined, netscapeFile: null };
    }

    if (resolvedPath.toLowerCase().endsWith('.json')) {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return { cookieObjects: undefined, netscapeFile: null };
      }

      const now = Date.now() / 1000;
      const valid = parsed.filter(
        (c) => c && c.name && typeof c.value === 'string' && (!c.expirationDate || Number(c.expirationDate) > now)
      );

      if (!valid.length) {
        return { cookieObjects: undefined, netscapeFile: null };
      }

      const netscapeLines = ['# Netscape HTTP Cookie File'];
      for (const c of valid) {
        const domain = c.domain || '.youtube.com';
        const includeSubdomains = domain.startsWith('.') ? 'TRUE' : 'FALSE';
        const cookiePath = c.path || '/';
        const secure = c.secure ? 'TRUE' : 'FALSE';
        const expires = c.expirationDate ? Math.floor(Number(c.expirationDate)) : 0;
        netscapeLines.push(`${domain}\t${includeSubdomains}\t${cookiePath}\t${secure}\t${expires}\t${c.name}\t${c.value}`);
      }

      const netscapeFile = path.join(os.tmpdir(), 'ciel-youtube-cookies.txt');
      fs.writeFileSync(netscapeFile, `${netscapeLines.join('\n')}\n`, 'utf8');

      return {
        cookieObjects: valid.map((c) => ({ name: c.name, value: c.value })),
        netscapeFile
      };
    }

    const cookieObjects = [];
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.startsWith('#HttpOnly_') ? rawLine.slice('#HttpOnly_'.length) : rawLine;
      if (!line || line.startsWith('#')) continue;
      const parts = line.split('\t');
      if (parts.length >= 7 && parts[5]) {
        cookieObjects.push({ name: parts[5], value: parts[6] ?? '' });
      }
    }

    return {
      cookieObjects: cookieObjects.length ? cookieObjects : undefined,
      netscapeFile: resolvedPath
    };
  } catch (error) {
    console.warn(`[YouTube] Falha ao ler arquivo de cookies (${resolvedPath}): ${error.message}`);
    return { cookieObjects: undefined, netscapeFile: null };
  }
}

function isWorkingExecutable(binPath) {
  if (!binPath) return false;
  const check = spawnSync(binPath, ['--version'], { stdio: 'ignore', timeout: 5000 });
  return !check.error && check.status === 0;
}

function getYtDlpDownloadAssets() {
  if (process.platform === 'win32') return ['yt-dlp.exe'];
  if (process.platform === 'darwin') return ['yt-dlp_macos', 'yt-dlp'];
  if (process.platform === 'linux') {
    const standalone =
      process.arch === 'arm64'
        ? 'yt-dlp_linux_aarch64'
        : process.arch === 'arm'
          ? 'yt-dlp_linux_armv7l'
          : 'yt-dlp_linux';
    if (isWorkingExecutable('python3')) {
      return ['yt-dlp', standalone];
    }
    return [standalone, 'yt-dlp'];
  }
  return ['yt-dlp'];
}

function getWritableYtDlpTarget() {
  for (const targetPath of getYtDlpInstallTargets()) {
    try {
      const dir = path.dirname(targetPath);
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return targetPath;
    } catch {
      // tenta próximo diretório gravável
    }
  }
  return null;
}

function getYtDlpInstallTargets() {
  const binName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  return [
    path.resolve(__dirname, '..', 'node_modules', '@distube', 'yt-dlp', 'bin', binName),
    path.join(os.tmpdir(), 'ciel-bin', binName)
  ];
}

function resolveYtDlpBinary(customPath) {
  if (customPath && fs.existsSync(customPath) && isWorkingExecutable(customPath)) {
    return customPath;
  }

  if (isWorkingExecutable('yt-dlp')) {
    return 'yt-dlp';
  }

  for (const candidate of getYtDlpInstallTargets()) {
    if (fs.existsSync(candidate) && isWorkingExecutable(candidate)) {
      return candidate;
    }
  }

  return null;
}

function isPlaylistUrl(url) {
  try {
    const parsed = new URL(url);
    const hasList = parsed.searchParams.has('list') && !parsed.searchParams.has('v');
    return hasList || /^\/(?:playlist|channel\/|c\/|user\/|@)/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function pickThumbnail(info) {
  if (typeof info?.thumbnail === 'string' && info.thumbnail) {
    return info.thumbnail;
  }
  if (Array.isArray(info?.thumbnails) && info.thumbnails.length > 0) {
    const sorted = [...info.thumbnails].sort((a, b) => (b.width || 0) - (a.width || 0));
    return sorted[0]?.url;
  }
  return undefined;
}

function normalizeProxyUrl(rawProxy) {
  const trimmed = String(rawProxy || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:', 'socks4:', 'socks5:', 'socks5h:'].includes(parsed.protocol)) {
      console.warn(`[YouTube] Protocolo de proxy não suportado em YOUTUBE_PROXY (${parsed.protocol}). Ignorando proxy.`);
      return '';
    }
    return trimmed;
  } catch {
    console.warn('[YouTube] YOUTUBE_PROXY inválido. Use formato http://usuario:senha@host:porta ou socks5://...');
    return '';
  }
}

function redactProxyUrl(proxyUrl) {
  try {
    const parsed = new URL(proxyUrl);
    if (parsed.username || parsed.password) {
      parsed.username = '***';
      parsed.password = '***';
    }
    return parsed.toString();
  } catch {
    return '<proxy>';
  }
}

function cleanTrackQuery(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') return '';
  return rawTitle
    .replace(/\((?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|visualizer|hd|4k|hq|ao\s*vivo|clipe\s*oficial|vídeo\s*oficial|áudio\s*oficial)\)/gi, '')
    .replace(/\[(?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|visualizer|hd|4k|hq|ao\s*vivo|clipe\s*oficial|vídeo\s*oficial|áudio\s*oficial)\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSnippedSoundCloudTrack(track) {
  if (!track) return true;
  if (track.policy === 'SNIP') return true;
  if (track.full_duration && track.duration && track.duration <= 35_000 && track.full_duration > 45_000) {
    return true;
  }
  const transcodings = track.media?.transcodings;
  if (Array.isArray(transcodings) && transcodings.length > 0) {
    const playable = transcodings.filter(
      (t) => t?.url && (t.format?.protocol === 'progressive' || t.format?.protocol === 'hls')
    );
    if (playable.length > 0 && playable.every((t) => Boolean(t.snipped))) {
      return true;
    }
  }
  return false;
}

function pickBestSoundCloudTranscoding(track) {
  const list = Array.isArray(track?.media?.transcodings) ? track.media.transcodings : [];
  const supported = list.filter(
    (t) => t?.url && (t.format?.protocol === 'progressive' || t.format?.protocol === 'hls')
  );
  if (!supported.length) return null;

  const fullOnly = supported.filter((t) => !t.snipped);
  const pool = fullOnly.length ? fullOnly : supported;

  const score = (t) => {
    const proto = t.format?.protocol;
    const mime = String(t.format?.mime_type || '').toLowerCase();
    let s = 0;
    if (!t.snipped) s += 1000;
    if (proto === 'progressive') s += 500;
    else if (proto === 'hls') s += 200;
    if (mime.includes('mpeg')) s += 80;
    else if (mime.includes('ogg')) s += 50;
    else if (mime.includes('mp4')) s += 30;
    if (t.quality === 'hq') s += 10;
    return s;
  };

  return [...pool].sort((a, b) => score(b) - score(a))[0] || null;
}

function scoreSoundCloudCandidate(track, expectedDurationSec = 0) {
  if (!track || track.streamable === false) return -Infinity;
  const bestTranscoding = pickBestSoundCloudTranscoding(track);
  if (!bestTranscoding) return -Infinity;

  let s = 0;
  if (!isSnippedSoundCloudTrack(track)) s += 1000;
  if (bestTranscoding.format?.protocol === 'progressive' && !bestTranscoding.snipped) s += 300;
  if (Number(track.duration) >= 45_000) s += 100;

  if (expectedDurationSec > 35 && Number(track.duration) > 0) {
    const trackSec = Number(track.duration) / 1000;
    const diff = Math.abs(trackSec - expectedDurationSec);
    if (diff <= 15) s += 150;
    else if (diff <= 45) s += 75;
  }

  return s;
}

class ResilientYouTubePlugin extends ExtractorPlugin {
  #proxyServer = null;
  #proxyPort = null;
  #proxyStarting = null;
  #proxyRoutes = new Map();
  #ytDlpEnsuring = null;
  #httpProxyDispatcher = null;
  #proxiedFetch = null;

  /**
   * Extractor de YouTube resiliente: usa `@distube/youtube` (ytdl-core v5) via proxy loopback local
   * (`ytdl.download()`) para evitar HTTP 403 no FFmpeg, com fallback automático para `yt-dlp` e SoundCloud.
   * @param {object} [options]
   * @param {string} [options.cookiesFile]
   * @param {'auto'|'ytdl'|'yt-dlp'} [options.strategy]
   * @param {boolean} [options.useCookiesFirst]
   * @param {string} [options.ytDlpPath]
   * @param {string} [options.proxyUrl]
   * @param {object} [options.fallbackSoundCloud]
   * @param {boolean} [options.debug]
   */
  constructor(options = {}) {
    super();
    this.strategy = options.strategy || 'auto';
    this.useCookiesFirst = Boolean(options.useCookiesFirst);
    this.debugEnabled = Boolean(options.debug);
    this.soundCloudPlugin = options.fallbackSoundCloud || null;

    const { cookieObjects, netscapeFile } = loadCookies(options.cookiesFile);
    this.cookieObjects = cookieObjects;
    this.netscapeFile = netscapeFile;
    this.customYtDlpPath = options.ytDlpPath || '';
    this.proxyUrl = normalizeProxyUrl(options.proxyUrl);
    this.ytDlpBinary = resolveYtDlpBinary(this.customYtDlpPath);
    this.innerPlugin = null;

    let innerSupportsProxy = true;
    if (this.proxyUrl) {
      const protocol = new URL(this.proxyUrl).protocol;
      console.log(`[YouTube] Proxy configurado: ${redactProxyUrl(this.proxyUrl)}`);
      if (protocol === 'http:' || protocol === 'https:') {
        try {
          const { ProxyAgent, fetch: undiciFetch } = require('undici');
          this.#httpProxyDispatcher = new ProxyAgent(this.proxyUrl);
          this.#proxiedFetch = (input, init = {}) =>
            undiciFetch(input, { ...init, dispatcher: this.#httpProxyDispatcher });
        } catch (error) {
          innerSupportsProxy = false;
          this.logDebug(`Proxy HTTP indisponível no undici (${error.message}); usando proxy via yt-dlp.`);
        }
      } else {
        innerSupportsProxy = false;
      }
    }

    if (!this.ytDlpBinary && this.strategy !== 'ytdl') {
      void this.#ensureYtDlpBinary();
    }

    if (this.strategy !== 'yt-dlp' && innerSupportsProxy) {
      try {
        const { YouTubePlugin } = require('@distube/youtube');
        this.innerPlugin = new YouTubePlugin({
          ...(this.cookieObjects ? { cookies: this.cookieObjects } : {}),
          ytdlOptions: {
            clients: YTDL_LIGHTWEIGHT_CLIENTS,
            ...(this.#proxiedFetch ? { fetch: this.#proxiedFetch } : {}),
            getPoToken: () => Promise.reject(new Error('PO token desativado para economizar memória'))
          }
        });
      } catch (error) {
        console.warn(`[YouTube] @distube/youtube indisponível (${error.message}). Usando yt-dlp.`);
      }
    }
  }

  logDebug(message) {
    if (this.debugEnabled) {
      console.log(`[ResilientYouTubePlugin] ${message}`);
    }
  }

  validate(url) {
    if (typeof url !== 'string') return false;
    if (this.innerPlugin) {
      try {
        if (this.innerPlugin.validate(url)) return true;
      } catch {
        // continua para verificação por regex
      }
    }
    return YOUTUBE_URL_REGEX.test(url);
  }

  async resolve(url, options = {}) {
    if (this.innerPlugin && this.strategy !== 'yt-dlp') {
      try {
        const resolved = await this.innerPlugin.resolve(url, options);
        return this.#attachPlugin(resolved);
      } catch (error) {
        if (this.strategy === 'ytdl') throw error;
        this.logDebug(`inner resolve falhou (${error.message}); tentando yt-dlp.`);
      }
    }

    try {
      return await this.#resolveWithYtDlp(url, options);
    } catch (ytError) {
      if (this.soundCloudPlugin && !isPlaylistUrl(url)) {
        const fallbackSong = await this.#resolveYouTubeUrlViaSoundCloud(url, options);
        if (fallbackSong) {
          console.log(`[YouTube] Link do YouTube falhou (${ytError.message}); resolvido via SoundCloud: ${fallbackSong.name}`);
          return fallbackSong;
        }
      }
      throw ytError;
    }
  }

  async searchSong(query, options = {}) {
    if (this.innerPlugin && this.strategy !== 'yt-dlp') {
      try {
        const song = await this.innerPlugin.searchSong(query, options);
        if (song) {
          song.plugin = this;
          return song;
        }
      } catch (error) {
        if (this.strategy === 'ytdl') throw error;
        this.logDebug(`inner searchSong falhou (${error.message}); tentando yt-dlp.`);
      }
    }

    try {
      const { info } = await this.#runYtDlpJson(`ytsearch1:${query}`, ['--flat-playlist']);
      const entry = Array.isArray(info?.entries) ? info.entries[0] : info;
      if (entry) return this.#buildSong(entry, options);
    } catch (ytError) {
      if (this.soundCloudPlugin) {
        const scSong = await this.#searchSoundCloudSong(query, null, options);
        if (scSong) {
          console.log(`[YouTube] Busca no YouTube falhou; usando SoundCloud: ${scSong.name}`);
          return scSong;
        }
      }
      throw ytError;
    }

    if (this.soundCloudPlugin) {
      return this.#searchSoundCloudSong(query, null, options);
    }
    return null;
  }

  async getStreamURL(song) {
    if (!song?.url) {
      throw new DisTubeError('CANNOT_GET_STREAM_URL', song?.toString?.() || 'Unknown');
    }

    if (this.innerPlugin && this.strategy !== 'yt-dlp') {
      try {
        const info = await this.innerPlugin.ytdl.getInfo(song.url);
        if (info?.formats?.length) {
          this.#refreshSongMetadata(song, info);

          if (info.playableAt && info.playableAt > Date.now()) {
            await delay(info.playableAt - Date.now());
          }

          const isLive = Boolean(info.videoDetails?.isLive);
          const bestFormat = info.formats
            .filter((f) => f.hasAudio && Boolean(f.url) && (!isLive || f.isHLS))
            .sort((a, b) => Number(b.audioBitrate || 0) - Number(a.audioBitrate || 0))[0];

          if (!bestFormat && this.strategy === 'auto') {
            this.logDebug('inner getInfo retornou apenas formatos SABR sem URL direta; usando yt-dlp.');
            throw new Error('Sem formato com URL direta disponível sem PO token.');
          }

          if (this.strategy === 'auto' && !this.ytDlpBinary) {
            await this.#ensureYtDlpBinary();
          }

          const fallbackFactories = [];
          if (this.strategy === 'auto' && this.ytDlpBinary) {
            const first = this.useCookiesFirst && this.netscapeFile
              ? { useCookies: true, useJsRuntimes: false, playerClient: YTDLP_COOKIE_CLIENTS, useProxy: Boolean(this.proxyUrl) }
              : { useCookies: false, useJsRuntimes: false, playerClient: YTDLP_COOKIELESS_CLIENTS, useProxy: Boolean(this.proxyUrl) };
            fallbackFactories.push(() => this.#spawnYtDlpStream(song.url, first));

            if (this.netscapeFile) {
              const second = first.useCookies
                ? { useCookies: false, useJsRuntimes: false, playerClient: YTDLP_COOKIELESS_CLIENTS, useProxy: Boolean(this.proxyUrl) }
                : { useCookies: true, useJsRuntimes: false, playerClient: YTDLP_COOKIE_CLIENTS, useProxy: Boolean(this.proxyUrl) };
              fallbackFactories.push(() => this.#spawnYtDlpStream(song.url, second));
            }
          }

          this.logDebug(`Servindo áudio via proxy loopback ytdl.download() (${info.client || 'ytdl'}).`);
          return await this.#registerProxyStream(
            () => {
              const stream = this.#createYtdlStream(info);
              return {
                stream,
                cleanup: () => {
                  if (!stream.destroyed) stream.destroy();
                }
              };
            },
            {
              contentType: bestFormat?.mimeType?.split(';')[0] || 'audio/webm',
              fallbackFactories
            }
          );
        }
      } catch (error) {
        if (this.strategy === 'ytdl') {
          const scStream = await this.#fallbackToSoundCloudStream(song, error);
          if (scStream) return scStream;
          throw error;
        }
        this.logDebug(`inner getStreamURL falhou (${error.message}); tentando yt-dlp.`);
      }
    }

    try {
      const { info, useCookies, useJsRuntimes, playerClient, useProxy } = await this.#runYtDlpJson(song.url, [
        '--no-playlist',
        '--format',
        'ba/ba*'
      ]);

      const contentType = info?.ext === 'm4a' ? 'audio/mp4' : 'audio/webm';
      const canUseDirectFetch = !useProxy || Boolean(this.#proxiedFetch);
      const isDirectHttp =
        canUseDirectFetch &&
        typeof info?.url === 'string' &&
        /^https?:\/\//i.test(info.url) &&
        (!info.protocol || info.protocol === 'https' || info.protocol === 'http') &&
        !/\.m3u8(?:$|\?)/i.test(info.url);

      if (isDirectHttp) {
        this.logDebug('Servindo áudio via proxy loopback HTTP direto (baixo uso de RAM).');
        return await this.#registerProxyStream(
          () => this.#fetchDirectAudioStream(info.url, info.http_headers, useProxy),
          {
            contentType,
            fallbackFactories: [
              () => this.#spawnYtDlpStream(song.url, { useCookies, useJsRuntimes, playerClient, useProxy })
            ]
          }
        );
      }

      this.logDebug('Servindo áudio via proxy loopback yt-dlp.');
      return await this.#registerProxyStream(
        () => this.#spawnYtDlpStream(song.url, { useCookies, useJsRuntimes, playerClient, useProxy }),
        { contentType }
      );
    } catch (ytError) {
      const scStream = await this.#fallbackToSoundCloudStream(song, ytError);
      if (scStream) return scStream;
      throw ytError;
    }
  }

  async getRelatedSongs(song) {
    if (this.innerPlugin && this.strategy !== 'yt-dlp') {
      try {
        const related = await this.innerPlugin.getRelatedSongs(song);
        return related.map((item) => {
          item.plugin = this;
          return item;
        });
      } catch (error) {
        this.logDebug(`inner getRelatedSongs falhou (${error.message}).`);
      }
    }
    return [];
  }

  destroy() {
    this.#proxyRoutes.clear();
    if (this.#proxyServer) {
      this.#proxyServer.closeAllConnections?.();
      this.#proxyServer.close();
      this.#proxyServer = null;
      this.#proxyPort = null;
    }
    if (this.#httpProxyDispatcher) {
      this.#httpProxyDispatcher.close?.().catch(() => null);
      this.#httpProxyDispatcher = null;
      this.#proxiedFetch = null;
    }
  }

  async resolveSoundCloudStreamURL(trackOrUrl) {
    const sc = this.soundCloudPlugin?.soundcloud;
    if (!sc) return null;

    await sc.api.getClientId();
    const track =
      typeof trackOrUrl === 'string'
        ? await sc.util.resolveTrack(trackOrUrl)
        : trackOrUrl?.media?.transcodings
          ? trackOrUrl
          : trackOrUrl?.url
            ? await sc.util.resolveTrack(trackOrUrl.url)
            : null;

    if (!track) return null;

    const transcoding = pickBestSoundCloudTranscoding(track);
    if (!transcoding) {
      return await sc.util.streamLink(track);
    }

    const mediaUrl = await sc.util.getStreamLink(transcoding);
    if (!mediaUrl) return null;

    const mime = String(transcoding.format?.mime_type || '').toLowerCase();
    const contentType = mime.includes('ogg')
      ? 'audio/ogg'
      : mime.includes('mp4')
        ? 'audio/mp4'
        : 'audio/mpeg';

    if (transcoding.format?.protocol === 'progressive' && !/\.m3u8(?:$|\?)/i.test(mediaUrl)) {
      this.logDebug(`Servindo SoundCloud via MP3 progressive (${track.title || 'track'}).`);
      return mediaUrl;
    }

    this.logDebug(`Servindo SoundCloud HLS via proxy contínuo (${track.title || 'track'}).`);
    return await this.#registerProxyStream(() => this.#streamHlsSegments(mediaUrl), {
      contentType
    });
  }

  async #searchSoundCloudTrack(rawQuery, uploaderName = null, expectedDurationSec = 0) {
    const sc = this.soundCloudPlugin?.soundcloud;
    if (!this.soundCloudPlugin || !rawQuery) return null;

    const cleaned = cleanTrackQuery(rawQuery);
    const candidates = [];
    if (cleaned) candidates.push(cleaned);
    if (cleaned && uploaderName && !cleaned.toLowerCase().includes(uploaderName.toLowerCase())) {
      candidates.push(`${cleaned} ${uploaderName}`);
    }
    if (rawQuery.trim() && !candidates.includes(rawQuery.trim())) {
      candidates.push(rawQuery.trim());
    }

    if (sc?.tracks?.search) {
      try {
        await sc.api.getClientId();
      } catch (error) {
        this.logDebug(`SoundCloud clientId falhou: ${error.message}`);
        return null;
      }

      let bestOverall = null;
      let bestScore = -Infinity;

      for (const candidate of candidates) {
        try {
          const data = await sc.tracks.search({ q: candidate, limit: 10 });
          const items = Array.isArray(data?.collection) ? data.collection : [];
          for (const track of items) {
            const s = scoreSoundCloudCandidate(track, expectedDurationSec);
            if (s > bestScore) {
              bestScore = s;
              bestOverall = track;
            }
          }
          if (bestOverall && !isSnippedSoundCloudTrack(bestOverall)) {
            return bestOverall;
          }
        } catch (error) {
          this.logDebug(`Busca SoundCloud ("${candidate}") falhou: ${error.message}`);
        }
      }

      if (bestOverall) return bestOverall;
    }

    return null;
  }

  async #searchSoundCloudSong(rawQuery, uploaderName = null, options = {}) {
    if (!this.soundCloudPlugin || !rawQuery) return null;

    const fullTrack = await this.#searchSoundCloudTrack(rawQuery, uploaderName);
    if (fullTrack?.permalink_url && typeof this.soundCloudPlugin.resolve === 'function') {
      try {
        return await this.soundCloudPlugin.resolve(fullTrack.permalink_url, options);
      } catch (error) {
        this.logDebug(`Resolve SoundCloud falhou (${error.message}); tentando searchSong.`);
      }
    }

    const cleaned = cleanTrackQuery(rawQuery);
    const candidates = [];
    if (cleaned) candidates.push(cleaned);
    if (cleaned && uploaderName && !cleaned.toLowerCase().includes(uploaderName.toLowerCase())) {
      candidates.push(`${cleaned} ${uploaderName}`);
    }
    if (rawQuery.trim() && !candidates.includes(rawQuery.trim())) {
      candidates.push(rawQuery.trim());
    }

    for (const candidate of candidates) {
      try {
        const scSong = await this.soundCloudPlugin.searchSong(candidate, options);
        if (scSong) return scSong;
      } catch (error) {
        this.logDebug(`Busca SoundCloud ("${candidate}") falhou: ${error.message}`);
      }
    }
    return null;
  }

  async #resolveYouTubeUrlViaSoundCloud(url, options = {}) {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
      const response = await fetch(oembedUrl, {
        headers: { 'User-Agent': 'Ciel-Bot' },
        signal: AbortSignal.timeout(8_000)
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (!data?.title) return null;
      return await this.#searchSoundCloudSong(data.title, data.author_name, options);
    } catch (error) {
      this.logDebug(`oEmbed fallback para SoundCloud falhou: ${error.message}`);
      return null;
    }
  }

  async #fallbackToSoundCloudStream(song, cause) {
    if (!this.soundCloudPlugin || song?.isLive || !song?.name) {
      return null;
    }

    try {
      const track = await this.#searchSoundCloudTrack(song.name, song.uploader?.name, Number(song.duration) || 0);
      let streamUrl = null;
      let resolvedName = track?.title || song.name;

      if (track) {
        streamUrl = await this.resolveSoundCloudStreamURL(track);
        if (track.duration && Number(track.duration) > 0) {
          song.duration = Math.floor(Number(track.duration) / 1000);
        }
      } else {
        const scSong = await this.#searchSoundCloudSong(song.name, song.uploader?.name);
        if (!scSong) {
          this.logDebug(`Fallback SoundCloud não encontrou resultados para "${song.name}".`);
          return null;
        }
        resolvedName = scSong.name || song.name;
        streamUrl = (await this.resolveSoundCloudStreamURL(scSong)) || (await this.soundCloudPlugin.getStreamURL(scSong));
      }

      if (!streamUrl) return null;

      song.source = 'soundcloud';
      console.log(
        `[YouTube] Falha no YouTube (${cause?.message?.slice(0, 100) || 'erro'}); reproduzindo via SoundCloud: ${resolvedName}`
      );
      return streamUrl;
    } catch (error) {
      this.logDebug(`Fallback SoundCloud falhou: ${error.message}`);
      return null;
    }
  }

  async #ensureYtDlpBinary() {
    if (this.ytDlpBinary) {
      return this.ytDlpBinary;
    }

    const existing = resolveYtDlpBinary(this.customYtDlpPath);
    if (existing) {
      this.ytDlpBinary = existing;
      return existing;
    }

    if (this.#ytDlpEnsuring) {
      return this.#ytDlpEnsuring;
    }

    this.#ytDlpEnsuring = (async () => {
      const assets = getYtDlpDownloadAssets();
      const targetPath = getWritableYtDlpTarget();
      if (!targetPath) {
        console.warn('[YouTube] Nenhum diretório gravável encontrado para salvar o yt-dlp.');
        return null;
      }

      let lastError = null;
      for (const asset of assets) {
        const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
        const tmpPath = `${targetPath}.${process.pid}.tmp`;
        try {
          console.log(`[YouTube] Binário yt-dlp não encontrado; baixando ${asset}...`);
          const response = await fetch(url, {
            headers: { 'User-Agent': 'Ciel-Bot' },
            redirect: 'follow',
            signal: AbortSignal.timeout(60_000)
          });

          if (!response.ok || !response.body) {
            throw new Error(`HTTP ${response.status} ao baixar ${asset}`);
          }

          await pipeline(
            Readable.fromWeb(response.body),
            fs.createWriteStream(tmpPath, { mode: 0o755 })
          );

          const size = fs.statSync(tmpPath).size;
          if (size < 100_000) {
            throw new Error(`Arquivo baixado inválido (${size} bytes) para ${asset}`);
          }

          fs.chmodSync(tmpPath, 0o755);
          fs.renameSync(tmpPath, targetPath);

          if (isWorkingExecutable(targetPath)) {
            this.ytDlpBinary = targetPath;
            console.log(`[YouTube] yt-dlp pronto em ${targetPath} (${asset}).`);
            return targetPath;
          }

          fs.rmSync(targetPath, { force: true });
          lastError = new Error(`Binário ${asset} não é executável neste ambiente`);
        } catch (downloadErr) {
          fs.rmSync(tmpPath, { force: true });
          lastError = downloadErr;
        }
      }

      console.warn(`[YouTube] Não foi possível preparar o yt-dlp automaticamente: ${lastError?.message || 'erro desconhecido'}`);
      return null;
    })();

    try {
      return await this.#ytDlpEnsuring;
    } finally {
      this.#ytDlpEnsuring = null;
    }
  }

  #createYtdlStream(info) {
    const streamOptions = {
      filter: [(f) => f.hasAudio && Boolean(f.url), { hasAudio: true }],
      chunkSize: 1024 * 1024,
      highWaterMark: 64 * 1024
    };
    try {
      return this.innerPlugin.ytdl.download(info, {
        ...streamOptions,
        quality: 'highestaudio'
      });
    } catch {
      return this.innerPlugin.ytdl.download(info, streamOptions);
    }
  }

  #streamHlsSegments(m3u8Url) {
    const output = new PassThrough({ highWaterMark: 64 * 1024 });
    const controller = new AbortController();

    (async () => {
      try {
        const playlistRes = await fetch(m3u8Url, {
          headers: { 'User-Agent': 'Ciel-Bot' },
          redirect: 'follow',
          signal: controller.signal
        });
        if (!playlistRes.ok) {
          throw new Error(`HTTP ${playlistRes.status} ao obter playlist HLS`);
        }

        const playlistText = await playlistRes.text();
        const segmentUrls = [];
        for (const rawLine of playlistText.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          const mapMatch = line.match(/^#EXT-X-MAP:URI="([^"]+)"/i);
          if (mapMatch) {
            segmentUrls.push(new URL(mapMatch[1], m3u8Url).href);
            continue;
          }
          if (line.startsWith('#')) continue;
          segmentUrls.push(new URL(line, m3u8Url).href);
        }

        if (!segmentUrls.length) {
          throw new Error('Playlist HLS sem segmentos de áudio.');
        }

        for (const segUrl of segmentUrls) {
          if (output.destroyed || controller.signal.aborted) break;

          let segRes = null;
          let lastErr = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              segRes = await fetch(segUrl, {
                headers: { 'User-Agent': 'Ciel-Bot' },
                redirect: 'follow',
                signal: controller.signal
              });
              if (segRes.ok && segRes.body) break;
              lastErr = new Error(`HTTP ${segRes.status} no segmento HLS`);
              segRes = null;
            } catch (err) {
              if (err?.name === 'AbortError') return;
              lastErr = err;
            }
          }

          if (!segRes || !segRes.body) {
            throw lastErr || new Error('Falha ao baixar segmento HLS');
          }

          const reader = segRes.body.getReader();
          try {
            while (!output.destroyed && !controller.signal.aborted) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value?.length && !output.write(Buffer.from(value))) {
                await new Promise((resolve) => {
                  const onDone = () => {
                    output.off('drain', onDone);
                    output.off('close', onDone);
                    resolve();
                  };
                  output.once('drain', onDone);
                  output.once('close', onDone);
                });
              }
            }
          } finally {
            reader.releaseLock();
          }
        }

        if (!output.destroyed && !output.writableEnded) {
          output.end();
        }
      } catch (error) {
        if (error?.name === 'AbortError' || output.destroyed) return;
        output.destroy(error);
      }
    })();

    return {
      stream: output,
      cleanup: () => {
        controller.abort();
        if (!output.destroyed) output.destroy();
      }
    };
  }

  #fetchDirectAudioStream(targetUrl, httpHeaders = {}, useProxy = false) {
    const output = new PassThrough({ highWaterMark: 64 * 1024 });
    const controller = new AbortController();
    const headers = { ...httpHeaders };
    delete headers['Accept-Encoding'];
    delete headers['accept-encoding'];

    const fetchFn = useProxy && this.#proxiedFetch ? this.#proxiedFetch : fetch;
    let upstream = null;
    fetchFn(targetUrl, {
      headers,
      redirect: 'follow',
      signal: controller.signal
    })
      .then((response) => {
        if (!response.ok || !response.body) {
          throw new Error(`HTTP ${response.status} ao obter stream direto de áudio`);
        }
        upstream = Readable.fromWeb(response.body);
        upstream.on('error', (err) => {
          if (!output.destroyed) output.destroy(err);
        });
        upstream.pipe(output);
      })
      .catch((error) => {
        if (error?.name === 'AbortError' || output.destroyed) return;
        output.destroy(error);
      });

    return {
      stream: output,
      cleanup: () => {
        controller.abort();
        if (upstream && !upstream.destroyed) upstream.destroy();
        if (!output.destroyed) output.destroy();
      }
    };
  }

  #spawnYtDlpStream(targetUrl, { useCookies, useJsRuntimes, playerClient = null, useProxy = false }) {
    if (!this.ytDlpBinary) {
      throw new Error('Binário yt-dlp indisponível.');
    }

    const args = [
      '--no-warnings',
      '--no-playlist',
      '--format',
      'ba/ba*',
      ...(useProxy && this.proxyUrl ? ['--proxy', this.proxyUrl, '--socket-timeout', '15'] : []),
      ...(playerClient ? ['--extractor-args', `youtube:player_client=${playerClient}`] : []),
      ...(useJsRuntimes ? ['--js-runtimes', 'node'] : []),
      ...(useCookies && this.netscapeFile ? ['--cookies', this.netscapeFile] : []),
      '-o',
      '-',
      targetUrl
    ];

    const output = new PassThrough({ highWaterMark: 64 * 1024 });
    const proc = spawn(this.ytDlpBinary, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });

    let stderr = '';
    let receivedBytes = 0;

    proc.stdout.on('data', (chunk) => {
      receivedBytes += chunk.length;
      if (!output.destroyed && !output.write(chunk)) {
        proc.stdout.pause();
      }
    });

    output.on('drain', () => {
      if (!proc.stdout.destroyed) {
        proc.stdout.resume();
      }
    });

    proc.stderr?.on('data', (chunk) => {
      const text = chunk.toString();
      if (stderr.length < 2000) {
        stderr += text;
      }
      const msg = text.trim();
      if (msg) this.logDebug(`[yt-dlp pipe] ${msg}`);
    });

    proc.on('error', (err) => {
      if (!output.destroyed) {
        output.destroy(err);
      }
    });

    proc.on('close', (code) => {
      if (code !== 0 && receivedBytes === 0) {
        const msg = stderr.trim() || `yt-dlp encerrou com código ${code}`;
        if (!output.destroyed) {
          output.destroy(new Error(msg));
        }
        return;
      }
      if (!output.destroyed && !output.writableEnded) {
        output.end();
      }
    });

    return {
      stream: output,
      cleanup: () => {
        if (!output.destroyed) output.destroy();
        if (proc.exitCode === null && !proc.killed) {
          proc.kill('SIGKILL');
        }
      }
    };
  }

  async #ensureProxyServer() {
    if (this.#proxyPort) {
      return this.#proxyPort;
    }
    if (this.#proxyStarting) {
      return this.#proxyStarting;
    }

    this.#proxyStarting = new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        this.#handleProxyRequest(req, res);
      });
      server.on('error', (err) => {
        this.#proxyStarting = null;
        reject(err);
      });
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        this.#proxyServer = server;
        this.#proxyPort = addr.port;
        this.#proxyStarting = null;
        server.unref();
        this.logDebug(`Proxy loopback iniciado em 127.0.0.1:${this.#proxyPort}`);
        resolve(this.#proxyPort);
      });
    });

    return this.#proxyStarting;
  }

  #pruneExpiredProxyRoutes() {
    const cutoff = Date.now() - PROXY_ENTRY_TTL_MS;
    for (const [token, entry] of this.#proxyRoutes.entries()) {
      if (entry.createdAt < cutoff) {
        this.#proxyRoutes.delete(token);
      }
    }
  }

  async #registerProxyStream(factory, { contentType = 'audio/webm', fallbackFactories = [] } = {}) {
    this.#pruneExpiredProxyRoutes();
    const port = await this.#ensureProxyServer();
    const token = crypto.randomBytes(16).toString('hex');
    this.#proxyRoutes.set(token, {
      factory,
      fallbackFactories,
      contentType,
      createdAt: Date.now()
    });
    return `http://127.0.0.1:${port}/stream/${token}`;
  }

  #handleProxyRequest(req, res) {
    const prefix = '/stream/';
    if (req.method !== 'GET' || !req.url?.startsWith(prefix)) {
      res.writeHead(404);
      res.end();
      return;
    }

    const token = req.url.slice(prefix.length).split('?')[0];
    const entry = this.#proxyRoutes.get(token);
    if (!entry) {
      res.writeHead(404);
      res.end('Stream not found');
      return;
    }

    this.#pipeProxyFactory(req, res, entry.factory, entry.contentType, entry.fallbackFactories);
  }

  #pipeProxyFactory(req, res, factory, contentType, fallbackFactories = []) {
    const [nextFallback, ...remainingFallbacks] = fallbackFactories;
    let handle;
    try {
      handle = factory();
    } catch (error) {
      if (nextFallback && !res.headersSent) {
        return this.#pipeProxyFactory(req, res, nextFallback, contentType, remainingFallbacks);
      }
      console.warn(`[YouTube] Proxy stream falhou ao iniciar: ${error.message}`);
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain', Connection: 'close' });
        res.end(error.message);
      }
      return;
    }

    const { stream, cleanup } = handle;
    let cleaned = false;
    let headersSent = false;
    let switchedToFallback = false;
    let bytesSent = 0;

    const safeCleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (stream && !stream.destroyed) {
        stream.destroy();
      }
      try {
        cleanup?.();
      } catch {
        // ignore cleanup errors
      }
    };

    const sendHeaders = () => {
      if (!headersSent && !res.headersSent) {
        headersSent = true;
        res.writeHead(200, {
          'Content-Type': contentType || 'application/octet-stream',
          'Cache-Control': 'no-store',
          Connection: 'close'
        });
      }
    };

    const onDrain = () => {
      if (!stream.destroyed) {
        stream.resume();
      }
    };

    const onReqClose = () => {
      if (!switchedToFallback) {
        safeCleanup();
      }
    };

    const detachListeners = () => {
      res.off('drain', onDrain);
      req.off('close', onReqClose);
      res.off('close', onReqClose);
    };

    const handleStreamFailure = (error) => {
      this.logDebug(`Proxy stream falhou: ${error.message}`);
      detachListeners();

      if (!headersSent && !res.headersSent && nextFallback) {
        switchedToFallback = true;
        safeCleanup();
        this.logDebug('Alternando proxy loopback para próximo fallback.');
        return this.#pipeProxyFactory(req, res, nextFallback, contentType, remainingFallbacks);
      }

      console.warn(`[YouTube] Proxy stream falhou: ${error.message}`);
      safeCleanup();
      if (!headersSent && !res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain', Connection: 'close' });
        res.end(error.message);
      } else if (!res.destroyed) {
        res.destroy(error);
      }
    };

    res.on('drain', onDrain);
    req.on('close', onReqClose);
    res.on('close', onReqClose);

    stream.on('data', (chunk) => {
      bytesSent += chunk.length;
      sendHeaders();
      if (!res.destroyed && !res.write(chunk)) {
        stream.pause();
      }
    });

    stream.on('end', () => {
      if (switchedToFallback) return;
      if (bytesSent === 0) {
        return handleStreamFailure(new Error('Stream de áudio encerrou vazio (0 bytes).'));
      }
      sendHeaders();
      if (!res.writableEnded) {
        res.end();
      }
      safeCleanup();
    });

    stream.on('error', handleStreamFailure);
  }

  #refreshSongMetadata(song, info) {
    const details = info?.videoDetails;
    if (!details) return;
    if (typeof details.isAgeRestricted === 'boolean') song.ageRestricted = details.isAgeRestricted;
    if (details.viewCount !== undefined) song.views = details.viewCount ?? song.views;
    if (details.likes !== undefined) song.likes = details.likes ?? song.likes;
    const thumb = pickThumbnail(details);
    if (thumb) song.thumbnail = thumb;
    if (info.relatedVideos) song.related = info.relatedVideos;
  }

  #attachPlugin(resolved) {
    if (resolved instanceof Playlist) {
      for (const song of resolved.songs) {
        song.plugin = this;
      }
      return resolved;
    }
    if (resolved instanceof Song) {
      resolved.plugin = this;
    }
    return resolved;
  }

  #buildSong(entry, options = {}) {
    const id = entry.id || entry.display_id || 'unknown';
    const rawUrl = entry.webpage_url || entry.original_url || entry.url;
    const url = rawUrl && /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : `https://www.youtube.com/watch?v=${id}`;

    const isLive = Boolean(entry.is_live);
    return new Song(
      {
        plugin: this,
        source: 'youtube',
        playFromSource: true,
        id: String(id),
        name: entry.title || entry.fulltitle || 'Música sem título',
        url,
        isLive,
        duration: isLive ? 0 : Number(entry.duration) || 0,
        thumbnail: pickThumbnail(entry),
        views: Number(entry.view_count) || 0,
        likes: Number(entry.like_count) || 0,
        uploader: {
          name: entry.uploader || entry.channel || 'Desconhecido',
          url: entry.uploader_url || entry.channel_url || undefined
        },
        ageRestricted: Boolean(entry.age_limit) && Number(entry.age_limit) >= 18
      },
      options
    );
  }

  async #resolveWithYtDlp(url, options) {
    const playlistMode = isPlaylistUrl(url);
    const args = playlistMode ? ['--flat-playlist'] : ['--no-playlist'];
    const { info } = await this.#runYtDlpJson(url, args);

    if (Array.isArray(info?.entries)) {
      const songs = info.entries
        .filter((entry) => entry && (entry.id || entry.url || entry.webpage_url))
        .map((entry) => this.#buildSong(entry, options));

      if (!songs.length) {
        throw new DisTubeError('EMPTY_PLAYLIST');
      }

      return new Playlist(
        {
          source: 'youtube',
          id: info.id ? String(info.id) : undefined,
          name: info.title || 'Playlist do YouTube',
          url: info.webpage_url || url,
          thumbnail: pickThumbnail(info) || songs[0]?.thumbnail,
          songs
        },
        options
      );
    }

    return this.#buildSong(info, options);
  }

  #buildYtDlpAttempts() {
    const hasCookies = Boolean(this.netscapeFile);
    const hasProxy = Boolean(this.proxyUrl);
    const cookielessFast = {
      useCookies: false,
      useJsRuntimes: false,
      playerClient: YTDLP_COOKIELESS_CLIENTS,
      useProxy: hasProxy
    };
    const withCookiesEmbed = {
      useCookies: true,
      useJsRuntimes: false,
      playerClient: YTDLP_COOKIE_CLIENTS,
      useProxy: hasProxy
    };
    const withCookiesDefault = {
      useCookies: true,
      useJsRuntimes: true,
      playerClient: null,
      useProxy: hasProxy
    };
    const cookielessDefault = {
      useCookies: false,
      useJsRuntimes: true,
      playerClient: null,
      useProxy: hasProxy
    };

    if (hasProxy) {
      return hasCookies
        ? [cookielessFast, cookielessDefault, withCookiesEmbed]
        : [cookielessFast, cookielessDefault];
    }
    if (this.useCookiesFirst && hasCookies) {
      return [withCookiesEmbed, cookielessFast, withCookiesDefault, cookielessDefault];
    }
    if (hasCookies) {
      return [cookielessFast, withCookiesEmbed, withCookiesDefault];
    }
    return [cookielessFast, cookielessDefault];
  }

  async #runYtDlpJson(target, extraArgs = []) {
    await this.#ensureYtDlpBinary();
    if (!this.ytDlpBinary) {
      throw new DisTubeError(
        'YTDLP_ERROR',
        'Binário yt-dlp não encontrado e não foi possível baixá-lo automaticamente.'
      );
    }

    const attempts = this.#buildYtDlpAttempts();
    let lastError = null;

    for (const attempt of attempts) {
      try {
        const info = await this.#execYtDlp(target, extraArgs, attempt);
        return { info, ...attempt };
      } catch (error) {
        const msg = error.message || '';
        lastError = error;

        if (attempt.useJsRuntimes && /no such option:\s*--js-runtimes/i.test(msg)) {
          try {
            const retryAttempt = { ...attempt, useJsRuntimes: false };
            const info = await this.#execYtDlp(target, extraArgs, retryAttempt);
            return { info, ...retryAttempt };
          } catch (retryError) {
            lastError = retryError;
          }
        }

        this.logDebug(
          `yt-dlp tentativa (cookies=${attempt.useCookies}, client=${attempt.playerClient || 'default'}) falhou: ${msg.slice(0, 140)}`
        );
      }
    }

    const finalMsg = lastError?.message || 'Erro desconhecido no yt-dlp.';
    if (BOT_OR_AUTH_ERROR_REGEX.test(finalMsg)) {
      throw new DisTubeError(
        'YTDLP_ERROR',
        'YouTube bloqueou o IP do servidor exigindo login. Atualize o arquivo cookies.json (exportado de uma aba anônima recém-aberta) e reinicie o bot.'
      );
    }
    throw lastError;
  }

  #execYtDlp(target, extraArgs, { useCookies, useJsRuntimes, playerClient = null, useProxy = false }) {
    const args = [
      '--no-warnings',
      '--skip-download',
      '--no-check-formats',
      '--dump-single-json',
      ...(useProxy && this.proxyUrl ? ['--proxy', this.proxyUrl, '--socket-timeout', '15'] : []),
      ...(playerClient ? ['--extractor-args', `youtube:player_client=${playerClient}`] : []),
      ...(useJsRuntimes ? ['--js-runtimes', 'node'] : []),
      ...(useCookies && this.netscapeFile ? ['--cookies', this.netscapeFile] : []),
      ...extraArgs,
      target
    ];

    return new Promise((resolve, reject) => {
      const proc = spawn(this.ytDlpBinary, args, { windowsHide: true });
      let stdout = '';
      let stderr = '';

      proc.stdout?.on('data', (chunk) => {
        stdout += chunk;
      });
      proc.stderr?.on('data', (chunk) => {
        stderr += chunk;
      });
      proc.on('error', (err) => {
        reject(new DisTubeError('YTDLP_ERROR', `Falha ao iniciar yt-dlp: ${err.message}`));
      });
      proc.on('close', (code) => {
        if (code === 0 && stdout.trim()) {
          try {
            return resolve(JSON.parse(stdout));
          } catch (parseError) {
            return reject(new DisTubeError('YTDLP_ERROR', `JSON inválido do yt-dlp: ${parseError.message}`));
          }
        }
        const message = (stderr || stdout || `yt-dlp encerrou com código ${code}`).trim();
        return reject(new DisTubeError('YTDLP_ERROR', message));
      });
    });
  }
}

module.exports = {
  ResilientYouTubePlugin
};
