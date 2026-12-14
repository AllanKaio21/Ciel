const { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'seek',
  description: 'Avançar ou voltar para um segundo específico da música!',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.Integer,
      name: 'segundos',
      description: 'Posição em segundos para pular.',
      required: true,
      min_value: 0
    }
  ],

  run: async (client, interaction) => {
    const seconds = interaction.options.getInteger('segundos', true);
    const queue = client.distube.getQueue(interaction);
    const song = queue?.songs?.[0];

    if (!queue || !song) {
      const embed = new EmbedBuilder()
        .setTitle('Que música?')
        .setColor(EMBED_COLOR)
        .setDescription('Acho que não tem música...');

      return interaction.reply({ embeds: [embed] });
    }

    if (song.isLive || !song.duration) {
      return interaction.reply(`${config.emoji.error} Não é possível usar seek em transmissões ao vivo!`);
    }

    if (seconds >= song.duration) {
      return interaction.reply(`${config.emoji.error} O tempo precisa ser menor que a duração da música (${song.duration}s)!`);
    }

    await queue.seek(seconds);
    void syncQueueToWebsite(queue, { currentTime: seconds });
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Seek! ⏩')
      .setDescription(`Avançado para **${queue.formattedCurrentTime}** (${seconds}s)!`)
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
