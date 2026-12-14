const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'invite',
  description: 'Me convide para seu servidor!',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const id = process.env.DISCORD_CLIENT_ID || client.user.id;
    const inviteUrl = `https://discord.com/oauth2/authorize?client_id=${id}&permissions=8&scope=applications.commands%20bot`;

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Olá, tudo bem?')
      .setDescription('Vamos ser amigos!')
      .setImage('https://i.pinimg.com/564x/a0/75/00/a075004f0d26d076d869eadb600aef97.jpg')
      .addFields({ name: 'Invite me!', value: `[Link](${inviteUrl})`, inline: false })
      .setTimestamp()
      .setFooter({
        text: 'Convida ai!',
        iconURL: client.user.displayAvatarURL({ extension: 'png' })
      });

    return interaction.reply({ embeds: [embed] });
  }
};
