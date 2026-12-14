const { EmbedBuilder } = require('discord.js');
const { Events } = require('distube');
const config = require('../config/config.json');
const { syncQueueToWebsite, syncIdleToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';
const isDebug = () => String(process.env.DEBUG).toLowerCase() === 'true';

function botIcon(client) {
  return client.user?.displayAvatarURL({ extension: 'png' }) || undefined;
}

module.exports.run = async (client) => {
  client.emotes = config.emoji;
  const recentFfmpegLogs = [];

  client.distube
    .on(Events.INIT_QUEUE, (queue) => {
      queue.volume = config.defaultVolume ?? 50;
    })
    .on(Events.ADD_LIST, async (queue, playlist) => {
      void syncQueueToWebsite(queue);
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
      void syncQueueToWebsite(queue, { song });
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
      void syncQueueToWebsite(queue);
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
      if (error?.errorCode === 'FFMPEG_EXITED' && recentFfmpegLogs.length > 0) {
        console.error('[FFmpeg Last Output]\n' + recentFfmpegLogs.slice(-8).join('\n'));
      }
      if (queue?.textChannel) {
        const msg = error?.message ? error.message.slice(0, 180) : 'Erro desconhecido ao reproduzir.';
        await queue.textChannel
          .send(`${client.emotes?.error || '❌'} | Deu um BO aqui: ${msg}`)
          .catch(() => null);
      }
    })
    .on(Events.EMPTY, () => {
      void syncIdleToWebsite();
    })
    .on(Events.DISCONNECT, () => {
      console.log('Desconectado de uma call!');
      void syncIdleToWebsite();
    })
    .on(Events.DELETE_QUEUE, () => {
      void syncIdleToWebsite();
    })
    .on(Events.FINISH, async (queue) => {
      void syncIdleToWebsite();
      if (!queue?.textChannel) return;

      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Acabouu!')
        .setDescription('Espero tocar mais depois...')
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: botIcon(client) });

      await queue.textChannel.send({ embeds: [embed] }).catch(() => null);
    })
    .on(Events.FFMPEG_DEBUG, (line) => {
      if (typeof line === 'string' && line.trim()) {
        recentFfmpegLogs.push(line);
        if (recentFfmpegLogs.length > 12) {
          recentFfmpegLogs.shift();
        }
      }
      if (isDebug()) {
        console.log('[FFmpeg Debug]', line);
      }
    })
    .on(Events.DEBUG, (message) => {
      if (isDebug()) {
        console.log('[DisTube Debug]', message);
      }
    });
};
