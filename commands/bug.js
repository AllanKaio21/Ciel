const fs = require('node:fs/promises');
const path = require('node:path');
const { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';
const BUGS_FILE = path.join(__dirname, '../config/guild/bugs.json');

module.exports = {
  name: 'bug',
  description: 'Reportar um bug do bot!',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.String,
      name: 'relatar',
      description: 'Digite o bug encontrado.',
      required: true
    }
  ],

  run: async (client, interaction) => {
    const args = interaction.options.getString('relatar', true).trim();

    if (!interaction.member?.permissions?.has(PermissionFlagsBits.KickMembers)) {
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Impossível!')
        .setThumbnail('https://c.tenor.com/QDq1cZI2VtsAAAAd/itachi-sasuke.gif')
        .setDescription('Você é fraco... lhe falta permissão!');

      return interaction.reply({ embeds: [embed] });
    }

    if (args.length < 10) {
      return interaction.reply('Mensagem precisa ter pelo menos dez caracteres!');
    }

    const now = new Date();
    const dia = String(now.getDate()).padStart(2, '0');
    const mes = String(now.getMonth() + 1).padStart(2, '0');
    const ano = now.getFullYear();
    const dataAtual = `\n**Data:** ${dia}/${mes}/${ano}\n`;
    const autor = `**Author:** ${interaction.user.username}\n`;
    const text = `**Bug:** ${args} ${dataAtual}`;

    try {
      const raw = await fs.readFile(BUGS_FILE, 'utf8');
      const obj = JSON.parse(raw);
      if (!Array.isArray(obj.bugs)) obj.bugs = [];
      obj.bugs.push(autor + text);
      await fs.writeFile(BUGS_FILE, JSON.stringify(obj, null, 2), 'utf8');

      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('Bug relatado com sucesso!')
        .setThumbnail('https://calculojuridico.com.br/assets/images/2021_04_14_contratacao_escritorios.gif')
        .setDescription('Um bug? affs mais trabalho...');

      return interaction.reply({ embeds: [embed] });
    } catch (error) {
      console.error('[Command:bug]', error);
      return interaction.reply(`${config.emoji.error} Não foi possível salvar o relato do bug.`);
    }
  }
};
