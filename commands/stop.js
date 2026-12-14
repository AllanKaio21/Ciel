const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncIdleToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'stop',
  description: 'Parar reprodução!',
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

    await queue.stop();
    client.distube.voices.leave(interaction);
    void syncIdleToWebsite();

    const embed = new EmbedBuilder()
      .setTitle('Ta, parei!')
      .setColor(EMBED_COLOR)
      .setDescription('Poxa, parar por quê?')
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
