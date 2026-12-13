const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'previous',
  description: 'Tocar a música anterior da fila!',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const queue = client.distube.getQueue(interaction);
    if (!queue) {
      const embed = new EmbedBuilder()
        .setTitle('Que música?')
        .setColor(EMBED_COLOR)
        .setDescription('Acho que não tem música...');

      return interaction.reply({ embeds: [embed] });
    }

    if (!queue.previousSongs.length) {
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Ué??')
        .setDescription('Não há nenhuma música anterior no histórico!');

      return interaction.reply({ embeds: [embed] });
    }

    const song = await queue.previous();
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Voltando! ⏮️')
      .setDescription(`Tocando novamente: **${song.name || 'Música anterior'}**`)
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
