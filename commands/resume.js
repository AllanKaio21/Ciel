const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'resume',
  description: 'Retomar a música!',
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

    if (queue.paused) {
      await queue.resume();
      void syncQueueToWebsite(queue, { paused: false });
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Resume!')
        .setDescription('Voltando a tocar!')
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

      return interaction.reply({ embeds: [embed] });
    }

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Nada em pausa!')
      .setDescription('Ta moscando...')
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
