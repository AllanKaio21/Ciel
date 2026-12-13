const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'help',
  description: 'Comandos disponíveis!',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const fields = [...client.slashCommands.values()]
      .filter((cmd) => cmd?.name && cmd?.description)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 25)
      .map((cmd) => ({
        name: `${config.prefix}${cmd.name}`,
        value: cmd.description,
        inline: false
      }));

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Help')
      .setDescription('Comandos!')
      .setThumbnail('https://www.imagensanimadas.com/data/media/712/numero-imagem-animada-0195.gif')
      .addFields(fields)
      .setTimestamp()
      .setFooter({
        text: 'Espero ter ajudado!',
        iconURL: client.user.displayAvatarURL({ extension: 'png' })
      });

    return interaction.reply({ embeds: [embed] });
  }
};
