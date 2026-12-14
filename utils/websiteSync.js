const SOURCE_LABELS = {
  youtube: 'YouTube',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  direct_link: 'Direct Link'
};

const isDebug = () => String(process.env.DEBUG).toLowerCase() === 'true';

function getWebhookConfig() {
  const url = String(process.env.WEBSITE_WEBHOOK_URL || '').trim();
  const secret = String(process.env.CIEL_WEBHOOK_SECRET || '').trim();
  
  if (!url || !secret) {
    return null;
  }

  return { url, secret };
}

function formatSource(source) {
  if (!source || typeof source !== 'string') return 'YouTube';
  const normalized = source.trim().toLowerCase();
  if (SOURCE_LABELS[normalized]) {
    return SOURCE_LABELS[normalized];
  }
  return source.charAt(0).toUpperCase() + source.slice(1);
}

function formatLoop(repeatMode) {
  if (repeatMode === 1) return 'song';
  if (repeatMode === 2) return 'queue';
  return 'off';
}

function buildQueuePayload(queue, overrides = {}) {
  const { song: overrideSong, ...restOverrides } = overrides;
  const song = overrideSong || queue?.songs?.[0];
  if (!song) {
    return null;
  }

  const paused = Boolean(restOverrides.paused ?? queue?.paused);
  const status = restOverrides.status ?? (paused ? 'paused' : 'playing');
  const rawVolume = Number(restOverrides.volume ?? queue?.volume);
  const volume = Number.isFinite(rawVolume) ? Math.min(100, Math.max(0, Math.round(rawVolume))) : 50;

  const payload = {
    status,
    title: song.name || 'Sem título',
    artist: song.uploader?.name || 'Desconhecido',
    url: song.url || '',
    thumbnail: song.thumbnail || '',
    source: formatSource(song.source),
    requestedBy:
      song.user?.displayName ||
      song.user?.globalName ||
      song.user?.username ||
      song.member?.displayName ||
      'Discord',
    guildName: queue?.textChannel?.guild?.name || queue?.voiceChannel?.guild?.name || '',
    duration: Math.max(0, Math.floor(Number(song.duration) || 0)),
    currentTime: Math.max(0, Math.floor(Number(restOverrides.currentTime ?? queue?.currentTime) || 0)),
    volume,
    autoplay: Boolean(restOverrides.autoplay ?? queue?.autoplay),
    loop: restOverrides.loop ?? formatLoop(queue?.repeatMode),
    filter: restOverrides.filter ?? (queue?.filters?.names?.[0] || 'off'),
    paused,
    queueLength: Array.isArray(queue?.songs) ? queue.songs.length : 0
  };

  for (const [key, value] of Object.entries(restOverrides)) {
    if (value !== undefined && !(key in payload)) {
      payload[key] = value;
    }
  }

  return payload;
}

async function postWebhook(payload) {
  const webhook = getWebhookConfig();
  if (!webhook) {
    return false;
  }

  try {
    const response = await fetch(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${webhook.secret}`
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000)
    });
    
    if (!response.ok) {
      if (isDebug()) {
        const body = await response.text().catch(() => '');
        console.warn(`[WebsiteSync] Webhook respondeu ${response.status}: ${body.slice(0, 200)}`);
      }
      return false;
    }

    return true;
  } catch (error) {
    if (isDebug()) {
      console.error('[WebsiteSync] Falha ao enviar webhook:', error);
    }
    return false;
  }
}

async function syncQueueToWebsite(queue, overrides = {}) {
  const payload = buildQueuePayload(queue, overrides);
  if (!payload) {
    return syncIdleToWebsite();
  }
  return postWebhook(payload);
}

async function syncIdleToWebsite() {
  return postWebhook({ status: 'idle' });
}

module.exports = {
  buildQueuePayload,
  syncQueueToWebsite,
  syncIdleToWebsite
};
