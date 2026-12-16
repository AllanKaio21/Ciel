const { EmbedBuilder, Events: DiscordEvents } = require('discord.js');
const { Events } = require('distube');
const config = require('../config/config.json');
const { syncQueueToWebsite, syncIdleToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';
const AUTO_LEAVE_MS = Math.max(5, Number(config.autoLeaveSeconds ?? 60)) * 1000;
const isDebug = () => String(process.env.DEBUG).toLowerCase() === 'true';

function botIcon(client) {
  return client.user?.displayAvatarURL({ extension: 'png' }) || undefined;
}

function getGuildId(queue) {
  return queue?.id || queue?.textChannel?.guildId || queue?.voiceChannel?.guildId || null;
}

function getBotVoiceChannel(client, guildId) {
  if (!guildId) return null;
  return (
    client.distube.voices.get(guildId)?.channel ||
    client.guilds.cache.get(guildId)?.members?.me?.voice?.channel ||
    null
  );
}

function countHumansInChannel(channel) {
  if (!channel?.members) return 0;
  return channel.members.filter((member) => !member.user?.bot).size;
}

module.exports.run = async (client) => {
  client.emotes = config.emoji;
  const recentFfmpegLogs = [];
  const leaveTimers = new Map();
  const lastTextChannels = new Map();

  const clearLeaveTimer = (guildId) => {
    if (!guildId) return;
    const current = leaveTimers.get(guildId);
    if (current) {
      clearTimeout(current.timer);
      leaveTimers.delete(guildId);
    }
  };

  const scheduleLeave = (guildId, reason, textChannel) => {
    if (!guildId) return;
    if (textChannel) {
      lastTextChannels.set(guildId, textChannel);
    }

    clearLeaveTimer(guildId);

    const timer = setTimeout(async () => {
      leaveTimers.delete(guildId);

      const channel = getBotVoiceChannel(client, guildId);
      const voice = client.distube.voices.get(guildId);
      if (!channel && !voice) return;

      if (reason === 'empty' && countHumansInChannel(channel) > 0) {
        return;
      }

      const activeQueue = client.distube.getQueue(guildId);
      if (reason === 'finish' && activeQueue && activeQueue.songs?.length > 0) {
        return;
      }

      try {
        if (activeQueue) {
          await activeQueue.stop().catch(() => null);
        }
        client.distube.voices.leave(guildId);
        void syncIdleToWebsite();

        const targetTextChannel = textChannel || activeQueue?.textChannel || lastTextChannels.get(guildId);
        lastTextChannels.delete(guildId);

        if (targetTextChannel) {
          const description =
            reason === 'empty'
              ? 'Fiquei sozinho no canal de voz por um tempo, então saí da call!'
              : 'Terminei de tocar todas as músicas e ninguém pediu mais nada, então saí da call!';

          const embed = new EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle('Saindo da call!')
            .setDescription(description)
            .setTimestamp()
            .setFooter({ text: '🎶', iconURL: botIcon(client) });

          await targetTextChannel.send({ embeds: [embed] }).catch(() => null);
        }
      } catch (error) {
        console.error('[AutoLeave] Erro ao sair da call:', error);
      }
    }, AUTO_LEAVE_MS);

    leaveTimers.set(guildId, { timer, reason });
  };

  client.on(DiscordEvents.VoiceStateUpdate, (oldState, newState) => {
    const guildId = newState.guild?.id || oldState.guild?.id;
    if (!guildId) return;

    if (oldState.id === client.user?.id && !newState.channelId) {
      clearLeaveTimer(guildId);
      lastTextChannels.delete(guildId);
      void syncIdleToWebsite();
      return;
    }

    const botChannel = getBotVoiceChannel(client, guildId);
    if (!botChannel) {
      clearLeaveTimer(guildId);
      return;
    }

    if (oldState.channelId !== botChannel.id && newState.channelId !== botChannel.id) {
      return;
    }

    const humans = countHumansInChannel(botChannel);
    if (humans === 0) {
      if (leaveTimers.get(guildId)?.reason !== 'empty') {
        const queue = client.distube.getQueue(guildId);
        scheduleLeave(guildId, 'empty', queue?.textChannel || lastTextChannels.get(guildId));
      }
    } else if (leaveTimers.get(guildId)?.reason === 'empty') {
      clearLeaveTimer(guildId);
      const queue = client.distube.getQueue(guildId);
      if (!queue?.songs?.length) {
        scheduleLeave(guildId, 'finish', lastTextChannels.get(guildId));
      }
    }
  });

  client.distube
    .on(Events.INIT_QUEUE, (queue) => {
      const guildId = getGuildId(queue);
      clearLeaveTimer(guildId);
      if (guildId && queue?.textChannel) {
        lastTextChannels.set(guildId, queue.textChannel);
      }
      queue.volume = config.defaultVolume ?? 50;
    })
    .on(Events.ADD_LIST, async (queue, playlist) => {
      const guildId = getGuildId(queue);
      clearLeaveTimer(guildId);
      if (guildId && queue?.textChannel) {
        lastTextChannels.set(guildId, queue.textChannel);
      }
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
      const guildId = getGuildId(queue);
      clearLeaveTimer(guildId);
      if (guildId && queue?.textChannel) {
        lastTextChannels.set(guildId, queue.textChannel);
      }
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
      const guildId = getGuildId(queue);
      clearLeaveTimer(guildId);
      if (guildId && queue?.textChannel) {
        lastTextChannels.set(guildId, queue.textChannel);
      }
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
    .on(Events.EMPTY, (queue) => {
      const guildId = getGuildId(queue);
      scheduleLeave(guildId, 'empty', queue?.textChannel || lastTextChannels.get(guildId));
      void syncIdleToWebsite();
    })
    .on(Events.DISCONNECT, (queue) => {
      const guildId = getGuildId(queue);
      clearLeaveTimer(guildId);
      if (guildId) lastTextChannels.delete(guildId);
      console.log('Desconectado de uma call!');
      void syncIdleToWebsite();
    })
    .on(Events.DELETE_QUEUE, (queue) => {
      const guildId = getGuildId(queue);
      if (guildId && getBotVoiceChannel(client, guildId) && !leaveTimers.has(guildId)) {
        scheduleLeave(guildId, 'finish', queue?.textChannel || lastTextChannels.get(guildId));
      }
      void syncIdleToWebsite();
    })
    .on(Events.FINISH, async (queue) => {
      const guildId = getGuildId(queue);
      scheduleLeave(guildId, 'finish', queue?.textChannel || lastTextChannels.get(guildId));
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
