const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { DisTubeError, ExtractorPlugin, Playlist, Song } = require('distube');

const YOUTUBE_URL_REGEX = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/|embed\/|playlist\?list=|channel\/|c\/|user\/|@)|youtu\.be\/)[\w\-/?=&%#+.@]+$/i;
const BOT_OR_AUTH_ERROR_REGEX = /sign in|not a bot|confirm your age|login|403|unavailable|cookies|forbidden|po token|bot/i;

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
    for (const line of raw.split(/\r?\n/)) {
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

function resolveYtDlpBinary(customPath) {
  if (customPath && fs.existsSync(customPath)) {
    return customPath;
  }

  const systemCheck = spawnSync('yt-dlp', ['--version'], { stdio: 'ignore' });
  if (!systemCheck.error && systemCheck.status === 0) {
    return 'yt-dlp';
  }

  const binName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const bundledPath = path.resolve(__dirname, '..', 'node_modules', '@distube', 'yt-dlp', 'bin', binName);
  if (fs.existsSync(bundledPath)) {
    return bundledPath;
  }

  return 'yt-dlp';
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

class ResilientYouTubePlugin extends ExtractorPlugin {
  /**
   * Extractor de YouTube resiliente: usa `@distube/youtube` (ytdl-core v5) com fallback automático para `yt-dlp`.
   * @param {object} [options]
   * @param {string} [options.cookiesFile]
   * @param {'auto'|'ytdl'|'yt-dlp'} [options.strategy]
   * @param {boolean} [options.useCookiesFirst]
   * @param {string} [options.ytDlpPath]
   * @param {boolean} [options.debug]
   */
  constructor(options = {}) {
    super();
    this.strategy = options.strategy || 'auto';
    this.useCookiesFirst = Boolean(options.useCookiesFirst);
    this.debugEnabled = Boolean(options.debug);

    const { cookieObjects, netscapeFile } = loadCookies(options.cookiesFile);
    this.cookieObjects = cookieObjects;
    this.netscapeFile = netscapeFile;
    this.ytDlpBinary = resolveYtDlpBinary(options.ytDlpPath);
    this.innerPlugin = null;

    if (this.strategy !== 'yt-dlp') {
      try {
        const { YouTubePlugin } = require('@distube/youtube');
        this.innerPlugin = new YouTubePlugin(
          this.cookieObjects ? { cookies: this.cookieObjects } : {}
        );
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

    return this.#resolveWithYtDlp(url, options);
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

    const info = await this.#runYtDlpJson(`ytsearch1:${query}`, ['--flat-playlist']);
    const entry = Array.isArray(info?.entries) ? info.entries[0] : info;
    if (!entry) return null;
    return this.#buildSong(entry, options);
  }

  async getStreamURL(song) {
    if (!song?.url) {
      throw new DisTubeError('CANNOT_GET_STREAM_URL', song?.toString?.() || 'Unknown');
    }

    if (this.innerPlugin && this.strategy !== 'yt-dlp') {
      try {
        const streamUrl = await this.innerPlugin.getStreamURL(song);
        if (streamUrl) return streamUrl;
      } catch (error) {
        if (this.strategy === 'ytdl') throw error;
        this.logDebug(`inner getStreamURL falhou (${error.message}); tentando yt-dlp.`);
      }
    }

    const info = await this.#runYtDlpJson(song.url, ['--no-playlist', '--format', 'ba/ba*']);
    const streamUrl = info?.url || info?.requested_downloads?.[0]?.url;
    if (!streamUrl) {
      throw new DisTubeError('CANNOT_GET_STREAM_URL', song.toString());
    }
    return streamUrl;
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
    const info = await this.#runYtDlpJson(url, args);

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

  async #runYtDlpJson(target, extraArgs = []) {
    const initialCookies = this.useCookiesFirst && Boolean(this.netscapeFile);
    try {
      return await this.#execYtDlp(target, extraArgs, {
        useCookies: initialCookies,
        useJsRuntimes: true
      });
    } catch (firstError) {
      const msg = firstError.message || '';

      if (/no such option:\s*--js-runtimes/i.test(msg)) {
        return this.#execYtDlp(target, extraArgs, {
          useCookies: initialCookies,
          useJsRuntimes: false
        });
      }

      if (!initialCookies && this.netscapeFile && BOT_OR_AUTH_ERROR_REGEX.test(msg)) {
        this.logDebug('yt-dlp exigiu autenticação; tentando novamente com cookies.');
        return this.#execYtDlp(target, extraArgs, {
          useCookies: true,
          useJsRuntimes: true
        });
      }

      if (initialCookies && BOT_OR_AUTH_ERROR_REGEX.test(msg)) {
        this.logDebug('yt-dlp falhou com cookies; tentando novamente sem cookies.');
        return this.#execYtDlp(target, extraArgs, {
          useCookies: false,
          useJsRuntimes: true
        });
      }

      throw firstError;
    }
  }

  #execYtDlp(target, extraArgs, { useCookies, useJsRuntimes }) {
    const args = [
      '--no-warnings',
      '--skip-download',
      '--dump-single-json',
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

module.exports = { ResilientYouTubePlugin };
