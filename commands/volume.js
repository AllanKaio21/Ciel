const { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'volume',
  description: 'Controlar nível de volume do bot!',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.Integer,
      name: 'nível',
      description: 'Digite um valor entre 0 e 100.',
      required: true,
      min_value: 0,
      max_value: 100
    }
  ],

  run: async (client, interaction) => {
    const vol = interaction.options.getInteger('nível', true);
    const queue = client.distube.getQueue(interaction);

    if (!queue) {
      const embed = new EmbedBuilder()
        .setTitle('Não Tem Nada Rolando!')
        .setColor(EMBED_COLOR)
        .setDescription('Não estou tocando nada para isso...');

      return interaction.reply({ embeds: [embed] });
    }

    if (vol > 100 || vol < 0) {
      return interaction.reply('Volume precisa ser entre 0 e 100!');
    }

    queue.setVolume(vol);
    void syncQueueToWebsite(queue, { volume: vol });
    const filled = Math.round(vol / 5);
    const bar = `${'█'.repeat(filled)}${'░'.repeat(20 - filled)}`;

    const embed = new EmbedBuilder()
      .setTitle('Volume!')
      .setColor(EMBED_COLOR)
      .setDescription('Volume alterado!')
      .addFields({ name: 'Volume:', value: `\`[${bar}]\` ${vol}%`, inline: false })
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
