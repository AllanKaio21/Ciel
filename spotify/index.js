const Spotify = require('spotify-get');

const client =
  process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET
    ? new Spotify({
        consumer: {
          key: process.env.SPOTIFY_CLIENT_ID,
          secret: process.env.SPOTIFY_CLIENT_SECRET
        }
      })
    : null;

module.exports = {
  async search(query, type) {
    if (!client) {
      throw new Error('Credenciais do Spotify (SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET) não configuradas no arquivo .env.');
    }

    const data = await client.search({
      q: query,
      type,
      limit: 1
    });

    const url =
      type === 'album'
        ? data?.albums?.items?.[0]?.external_urls?.spotify
        : data?.tracks?.items?.[0]?.external_urls?.spotify;

    if (!url) {
      throw new Error('Nenhum resultado encontrado no Spotify.');
    }

    return url;
  }
};
