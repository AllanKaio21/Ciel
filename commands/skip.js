const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'skip',
  description: 'Pular música!',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const queue = client.distube.getQueue(interaction);
    const channel = interaction.member?.voice?.channel;

    if (!channel) {
      const embed = new EmbedBuilder()
        .setTitle('Entra em um canal de voz ai!')
        .setColor(EMBED_COLOR)
        .setDescription('Assim não dá né!');

      return interaction.reply({ embeds: [embed] });
    }

    if (!queue) {
      const embed = new EmbedBuilder()
        .setTitle('Pular o quê?')
        .setColor(EMBED_COLOR)
        .setDescription('Não tem música para pular ué!');

      return interaction.reply({ embeds: [embed] });
    }

    if (queue.songs.length <= 1 && !queue.autoplay) {
      await queue.stop();
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Ué??')
        .setDescription('Não tem próxima... fila encerrada!')
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

      return interaction.reply({ embeds: [embed] });
    }

    try {
      await queue.skip();
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Próximaaa!')
        .setDescription('Pulando...')
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

      return interaction.reply({ embeds: [embed] });
    } catch (e) {
      await queue.stop().catch(() => null);
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Ué??')
        .setDescription('Não tem próxima...')
        .setTimestamp()
        .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

      return interaction.reply({ embeds: [embed] });
    }
  }
};
