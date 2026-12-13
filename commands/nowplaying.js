const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const { RepeatMode } = require('distube');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

const REPEAT_LABELS = {
  [RepeatMode.DISABLED]: 'Desativado',
  [RepeatMode.SONG]: 'Música',
  [RepeatMode.QUEUE]: 'Fila'
};

function buildProgressBar(currentSec, totalSec, size = 16) {
  if (!totalSec || totalSec <= 0) return '🔴 AO VIVO';
  const ratio = Math.min(1, Math.max(0, currentSec / totalSec));
  const pos = Math.round(ratio * size);
  const bar = `${'▬'.repeat(pos)}🔘${'▬'.repeat(Math.max(0, size - pos))}`;
  return `\`${bar}\``;
}

module.exports = {
  name: 'nowplaying',
  description: 'Mostrar informações da música que está tocando!',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const queue = client.distube.getQueue(interaction);
    const song = queue?.songs?.[0];

    if (!queue || !song) {
      const embed = new EmbedBuilder()
        .setTitle('Nada tocando!')
        .setColor(EMBED_COLOR)
        .setDescription('Não estou tocando nenhuma música no momento.');

      return interaction.reply({ embeds: [embed] });
    }

    const progress = buildProgressBar(queue.currentTime, song.duration);
    const activeFilters = queue.filters.names.length ? queue.filters.names.join(', ') : 'Nenhum';

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle(`${config.emoji.play || '▶️'} Tocando Agora`)
      .setDescription(`[${song.name || 'Sem título'}](${song.url})\n\n${progress}\n\`${queue.formattedCurrentTime} / ${song.formattedDuration || 'Ao vivo'}\``)
      .addFields(
        { name: 'Autor:', value: `${song.uploader?.name || 'Desconhecido'}`, inline: true },
        { name: 'Volume:', value: `${queue.volume}%`, inline: true },
        { name: 'Loop / Autoplay:', value: `${REPEAT_LABELS[queue.repeatMode] || 'Desativado'} / ${queue.autoplay ? 'On' : 'Off'}`, inline: true },
        { name: 'Filtros:', value: activeFilters, inline: false }
      )
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    if (song.thumbnail) embed.setThumbnail(song.thumbnail);

    return interaction.reply({ embeds: [embed] });
  }
};
