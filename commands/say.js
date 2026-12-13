const { ApplicationCommandOptionType, ApplicationCommandType } = require('discord.js');

module.exports = {
  name: 'say',
  description: 'Peça para o bot falar algo!',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.String,
      name: 'texto',
      description: 'Digite sua mensagem.',
      required: true
    }
  ],

  run: async (client, interaction) => {
    const text = interaction.options.getString('texto', true);
    return interaction.reply({
      content: text,
      allowedMentions: { parse: [] }
    });
  }
};
