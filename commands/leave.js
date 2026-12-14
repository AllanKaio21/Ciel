const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncIdleToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'leave',
  description: 'Pedir para o bot sair de uma call!',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const voice = client.distube.voices.get(interaction.guildId);
    if (!voice) {
      const embed = new EmbedBuilder()
        .setTitle('Ué?')
        .setColor(EMBED_COLOR)
        .setDescription('Eu nem estou em um canal de voz!');

      return interaction.reply({ embeds: [embed] });
    }

    try {
      client.distube.voices.leave(interaction);
      void syncIdleToWebsite();
      const embed = new EmbedBuilder()
        .setTitle('Pronto vazei!')
        .setColor(EMBED_COLOR)
        .setDescription('Espero poder tocar mais depois!');

      return interaction.reply({ embeds: [embed] });
    } catch (error) {
      console.error('[Command:leave]', error);
      return interaction.reply(`${config.emoji.error} Não consegui sair do canal de voz.`);
    }
  }
};
