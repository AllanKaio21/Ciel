const Spotify = require('spotify-get');
const config = require('../config/config.json');

const client =
  config.spyId && config.spySecret
    ? new Spotify({
        consumer: {
          key: config.spyId,
          secret: config.spySecret
        }
      })
    : null;

module.exports = {
  async search(query, type) {
    if (!client) {
      throw new Error('Credenciais do Spotify (spyId / spySecret) não configuradas em config/config.json.');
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
