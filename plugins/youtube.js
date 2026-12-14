const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { DisTubeError, ExtractorPlugin, Playlist, Song } = require('distube');

const YOUTUBE_URL_REGEX = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/|embed\/|playlist\?list=|channel\/|c\/|user\/|@)|youtu\.be\/)[\w\-/?=&%#+.@]+$/i;
const BOT_OR_AUTH_ERROR_REGEX = /sign in|not a bot|confirm your age|login|403|unavailable|cookies|forbidden|po token|bot/i;
const PROXY_ENTRY_TTL_MS = 15 * 60 * 1000;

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

function isWorkingExecutable(binPath) {
  if (!binPath) return false;
  const check = spawnSync(binPath, ['--version'], { stdio: 'ignore', timeout: 5000 });
  return !check.error && check.status === 0;
}

function getYtDlpDownloadAssets() {
  if (process.platform === 'win32') return ['yt-dlp.exe'];
  if (process.platform === 'darwin') return ['yt-dlp_macos', 'yt-dlp'];
  if (process.platform === 'linux') {
    if (process.arch === 'arm64') return ['yt-dlp_linux_aarch64', 'yt-dlp'];
    if (process.arch === 'arm') return ['yt-dlp_linux_armv7l', 'yt-dlp'];
    return ['yt-dlp_linux', 'yt-dlp'];
  }
  return ['yt-dlp'];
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

class ResilientYouTubePlugin extends ExtractorPlugin {
  #proxyServer = null;
  #proxyPort = null;
  #proxyStarting = null;
  #proxyRoutes = new Map();
  #ytDlpEnsuring = null;

  /**
   * Extractor de YouTube resiliente: usa `@distube/youtube` (ytdl-core v5) via proxy loopback local
   * (`ytdl.download()`) para evitar HTTP 403 no FFmpeg, com fallback automático para `yt-dlp`.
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
    this.customYtDlpPath = options.ytDlpPath || '';
    this.ytDlpBinary = resolveYtDlpBinary(this.customYtDlpPath);
    this.innerPlugin = null;

    if (!this.ytDlpBinary && this.strategy !== 'ytdl') {
      void this.#ensureYtDlpBinary();
    }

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

    const { info } = await this.#runYtDlpJson(`ytsearch1:${query}`, ['--flat-playlist']);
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
        const info = await this.innerPlugin.ytdl.getInfo(song.url);
        if (info?.formats?.length) {
          this.#refreshSongMetadata(song, info);

          if (info.playableAt && info.playableAt > Date.now()) {
            await delay(info.playableAt - Date.now());
          }

          const isLive = Boolean(info.videoDetails?.isLive);
          const bestFormat = info.formats
            .filter((f) => f.hasAudio && (!isLive || f.isHLS))
            .sort((a, b) => Number(b.audioBitrate || 0) - Number(a.audioBitrate || 0))[0];

          if (this.strategy === 'auto' && !this.ytDlpBinary) {
            await this.#ensureYtDlpBinary();
          }

          const initialCookies = this.useCookiesFirst && Boolean(this.netscapeFile);
          const fallbackFactories = [];
          if (this.strategy === 'auto' && this.ytDlpBinary) {
            fallbackFactories.push(() =>
              this.#spawnYtDlpStream(song.url, {
                useCookies: initialCookies,
                useJsRuntimes: true
              })
            );
            if (this.netscapeFile) {
              fallbackFactories.push(() =>
                this.#spawnYtDlpStream(song.url, {
                  useCookies: !initialCookies,
                  useJsRuntimes: true
                })
              );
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
        if (this.strategy === 'ytdl') throw error;
        this.logDebug(`inner getStreamURL falhou (${error.message}); tentando yt-dlp.`);
      }
    }

    const { info, useCookies, useJsRuntimes } = await this.#runYtDlpJson(song.url, [
      '--no-playlist',
      '--format',
      'ba/ba*'
    ]);

    this.logDebug('Servindo áudio via proxy loopback yt-dlp.');
    return await this.#registerProxyStream(
      () => this.#spawnYtDlpStream(song.url, { useCookies, useJsRuntimes }),
      {
        contentType: info?.ext === 'm4a' ? 'audio/mp4' : 'audio/webm'
      }
    );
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
      const targets = getYtDlpInstallTargets();
      let lastError = null;

      for (const asset of assets) {
        const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
        try {
          console.log(`[YouTube] Binário yt-dlp não encontrado; baixando ${asset}...`);
          const response = await fetch(url, {
            headers: { 'User-Agent': 'Ciel-Bot' },
            redirect: 'follow',
            signal: AbortSignal.timeout(60_000)
          });

          if (!response.ok) {
            throw new Error(`HTTP ${response.status} ao baixar ${asset}`);
          }

          const buffer = Buffer.from(await response.arrayBuffer());
          if (buffer.length < 100_000) {
            throw new Error(`Arquivo baixado inválido (${buffer.length} bytes) para ${asset}`);
          }

          for (const targetPath of targets) {
            const tmpPath = `${targetPath}.${process.pid}.tmp`;
            try {
              fs.mkdirSync(path.dirname(targetPath), { recursive: true });
              fs.writeFileSync(tmpPath, buffer, { mode: 0o755 });
              fs.chmodSync(tmpPath, 0o755);
              fs.renameSync(tmpPath, targetPath);

              if (isWorkingExecutable(targetPath)) {
                this.ytDlpBinary = targetPath;
                console.log(`[YouTube] yt-dlp pronto em ${targetPath} (${asset}).`);
                return targetPath;
              }

              fs.rmSync(targetPath, { force: true });
              lastError = new Error(`Binário ${asset} não é executável neste ambiente`);
              break;
            } catch (writeErr) {
              fs.rmSync(tmpPath, { force: true });
              lastError = writeErr;
            }
          }
        } catch (downloadErr) {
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
    try {
      return this.innerPlugin.ytdl.download(info, {
        quality: 'highestaudio',
        filter: { hasAudio: true }
      });
    } catch {
      return this.innerPlugin.ytdl.download(info, {
        filter: { hasAudio: true }
      });
    }
  }

  #spawnYtDlpStream(targetUrl, { useCookies, useJsRuntimes }) {
    if (!this.ytDlpBinary) {
      throw new Error('Binário yt-dlp indisponível.');
    }

    const args = [
      '--no-warnings',
      '--no-playlist',
      '--format',
      'ba/ba*',
      ...(useJsRuntimes ? ['--js-runtimes', 'node'] : []),
      ...(useCookies && this.netscapeFile ? ['--cookies', this.netscapeFile] : []),
      '-o',
      '-',
      targetUrl
    ];

    const output = new PassThrough();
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

  async #runYtDlpJson(target, extraArgs = []) {
    await this.#ensureYtDlpBinary();
    if (!this.ytDlpBinary) {
      throw new DisTubeError(
        'YTDLP_ERROR',
        'Binário yt-dlp não encontrado e não foi possível baixá-lo automaticamente.'
      );
    }

    const initialCookies = this.useCookiesFirst && Boolean(this.netscapeFile);
    try {
      const info = await this.#execYtDlp(target, extraArgs, {
        useCookies: initialCookies,
        useJsRuntimes: true
      });
      return { info, useCookies: initialCookies, useJsRuntimes: true };
    } catch (firstError) {
      const msg = firstError.message || '';

      if (/no such option:\s*--js-runtimes/i.test(msg)) {
        const info = await this.#execYtDlp(target, extraArgs, {
          useCookies: initialCookies,
          useJsRuntimes: false
        });
        return { info, useCookies: initialCookies, useJsRuntimes: false };
      }

      if (!initialCookies && this.netscapeFile && BOT_OR_AUTH_ERROR_REGEX.test(msg)) {
        this.logDebug('yt-dlp exigiu autenticação; tentando novamente com cookies.');
        const info = await this.#execYtDlp(target, extraArgs, {
          useCookies: true,
          useJsRuntimes: true
        });
        return { info, useCookies: true, useJsRuntimes: true };
      }

      if (initialCookies && BOT_OR_AUTH_ERROR_REGEX.test(msg)) {
        this.logDebug('yt-dlp falhou com cookies; tentando novamente sem cookies.');
        const info = await this.#execYtDlp(target, extraArgs, {
          useCookies: false,
          useJsRuntimes: true
        });
        return { info, useCookies: false, useJsRuntimes: true };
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

module.exports = {
  ResilientYouTubePlugin
};
