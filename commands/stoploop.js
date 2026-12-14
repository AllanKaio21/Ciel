const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const { RepeatMode } = require('distube');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'stoploop',
  description: 'Parar loop de uma música!',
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

    queue.setRepeatMode(RepeatMode.DISABLED);
    void syncQueueToWebsite(queue);
    const embed = new EmbedBuilder()
      .setTitle('Loop finalizado!')
      .setColor(EMBED_COLOR)
      .setDescription('Eu também já estava enjoado...');

    return interaction.reply({ embeds: [embed] });
  }
};
