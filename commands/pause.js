const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'pause',
  description: 'Pausar música!',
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

    await queue.pause();
    void syncQueueToWebsite(queue, { paused: true });
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Parei!')
      .setDescription('Deixa eu descansar minha garganta plss!')
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
