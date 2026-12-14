const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'autoplay',
  description: 'Ativar ou desativar reprodução automática de músicas relacionadas!',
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

    const enabled = queue.toggleAutoplay();
    void syncQueueToWebsite(queue);
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Autoplay!')
      .setDescription(enabled ? `${config.emoji.success || '☑️'} Autoplay **ativado**!` : `${config.emoji.stop || '⏹️'} Autoplay **desativado**!`)
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
