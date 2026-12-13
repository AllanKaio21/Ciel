const { EmbedBuilder } = require('discord.js');
const { Events } = require('distube');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

function botIcon(client) {
  return client.user?.displayAvatarURL({ extension: 'png' }) || undefined;
}

module.exports.run = async (client) => {
  client.emotes = config.emoji;

  client.distube
    .on(Events.INIT_QUEUE, (queue) => {
      queue.volume = config.defaultVolume ?? 50;
    })
    .on(Events.ADD_LIST, async (queue, playlist) => {
      if (!queue?.textChannel) return;

      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Playlist!')
        .setDescription('Está na fila 😉')
        .addFields(
          { name: 'Nome da Playlist:', value: `${playlist.name || 'Playlist'}`, inline: false },
          { name: 'Quantidade:', value: `${playlist.songs.length}`, inline: false }
        )
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: botIcon(client) });

      if (playlist.url) embed.setURL(playlist.url);
      if (playlist.thumbnail) embed.setThumbnail(playlist.thumbnail);

      await queue.textChannel.send({ embeds: [embed] }).catch(() => null);
    })
    .on(Events.PLAY_SONG, async (queue, song) => {
      if (!queue?.textChannel) return;

      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Tocando Música!')
        .setDescription('🎶🎵')
        .addFields(
          { name: 'Música:', value: `${song.name || 'Sem título'}`, inline: false },
          { name: 'Autor:', value: `${song.uploader?.name || 'Desconhecido'}`, inline: false },
          { name: 'Duração:', value: `${song.formattedDuration || 'Ao vivo'}`, inline: false }
        )
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: botIcon(client) });

      if (song.url) embed.setURL(song.url);
      if (song.thumbnail) embed.setThumbnail(song.thumbnail);

      await queue.textChannel.send({ embeds: [embed] }).catch(() => null);
    })
    .on(Events.ADD_SONG, async (queue, song) => {
      if (!queue?.textChannel) return;

      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Ebaa mais uma adicionada!')
        .setDescription('Está na fila 😉')
        .addFields(
          { name: 'Música:', value: `${song.name || 'Sem título'}`, inline: false },
          { name: 'Autor:', value: `${song.uploader?.name || 'Desconhecido'}`, inline: false },
          { name: 'Duração:', value: `${song.formattedDuration || 'Ao vivo'}`, inline: false }
        )
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: botIcon(client) });

      if (song.url) embed.setURL(song.url);
      if (song.thumbnail) embed.setThumbnail(song.thumbnail);

      await queue.textChannel.send({ embeds: [embed] }).catch(() => null);
    })
    .on(Events.ERROR, async (error, queue, song) => {
      console.error('[DisTube Error]', song?.name || '', error);
      if (queue?.textChannel) {
        const msg = error?.message ? error.message.slice(0, 180) : 'Erro desconhecido ao reproduzir.';
        await queue.textChannel
          .send(`${client.emotes?.error || '❌'} | Deu um BO aqui: ${msg}`)
          .catch(() => null);
      }
    })
    .on(Events.DISCONNECT, () => {
      console.log('Desconectado de uma call!');
    })
    .on(Events.FINISH, async (queue) => {
      if (!queue?.textChannel) return;

      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Acabouu!')
        .setDescription('Espero tocar mais depois...')
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: botIcon(client) });

      await queue.textChannel.send({ embeds: [embed] }).catch(() => null);
    })
    .on(Events.DEBUG, (message) => {
      if (config.debug) {
        console.log('[DisTube Debug]', message);
      }
    });
};
