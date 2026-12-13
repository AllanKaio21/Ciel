const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const { RepeatMode } = require('distube');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

const REPEAT_LABELS = {
  [RepeatMode.DISABLED]: 'Desativado',
  [RepeatMode.SONG]: 'Música atual',
  [RepeatMode.QUEUE]: 'Fila inteira'
};

module.exports = {
  name: 'queue',
  description: 'Exibir a fila de músicas atual!',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const queue = client.distube.getQueue(interaction);
    if (!queue || !queue.songs.length) {
      const embed = new EmbedBuilder()
        .setTitle('Fila vazia!')
        .setColor(EMBED_COLOR)
        .setDescription('Não há nenhuma música tocando no momento.');

      return interaction.reply({ embeds: [embed] });
    }

    const current = queue.songs[0];
    const upcoming = queue.songs.slice(1, 11);
    const lines = upcoming.map(
      (song, idx) => `**${idx + 1}.** [${song.name || 'Sem título'}](${song.url}) — \`${song.formattedDuration || 'Ao vivo'}\``
    );

    if (queue.songs.length > 11) {
      lines.push(`\n*...e mais ${queue.songs.length - 11} música(s) na fila.*`);
    }

    const activeFilters = queue.filters.names.length ? queue.filters.names.join(', ') : 'Nenhum';

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle(`${config.emoji.queue || '📄'} Fila de Reprodução`)
      .setDescription(
        `**Tocando agora:** [${current.name || 'Sem título'}](${current.url}) — \`${current.formattedDuration || 'Ao vivo'}\`\n\n` +
          (lines.length ? `**Próximas:**\n${lines.join('\n')}` : '*Sem próximas músicas na fila.*')
      )
      .addFields(
        { name: 'Total:', value: `${queue.songs.length} música(s) (${queue.formattedDuration})`, inline: true },
        { name: 'Volume:', value: `${queue.volume}%`, inline: true },
        { name: 'Loop / Autoplay:', value: `${REPEAT_LABELS[queue.repeatMode] || 'Desativado'} | ${queue.autoplay ? 'On' : 'Off'}`, inline: true },
        { name: 'Filtros:', value: activeFilters, inline: false }
      )
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
