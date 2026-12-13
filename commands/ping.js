const { ApplicationCommandType } = require('discord.js');

module.exports = {
  name: 'ping',
  description: 'Verifique sua latência!',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const response = await interaction.reply({ content: 'ping?', withResponse: true });
    const message = response?.resource?.message;
    const serverLatency = message
      ? message.createdTimestamp - interaction.createdTimestamp
      : Math.max(0, Date.now() - interaction.createdTimestamp);

    await interaction.editReply(
      `🏓 **| Pong!**\nLatência do Server: **${serverLatency}ms.**\nLatência da API: **${Math.round(client.ws.ping)}ms**`
    );
  }
};
