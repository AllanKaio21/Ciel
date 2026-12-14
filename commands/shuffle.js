const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'shuffle',
  description: 'Embaralhar as músicas da fila!',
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

    if (queue.songs.length < 3) {
      return interaction.reply('Precisa de pelo menos 2 próximas músicas na fila para embaralhar!');
    }

    await queue.shuffle();
    void syncQueueToWebsite(queue);
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Fila embaralhada! 🔀')
      .setDescription(`Embaralhei ${queue.songs.length - 1} música(s) na fila!`)
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
