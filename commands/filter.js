const { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'filter',
  description: 'Aplicar ou remover efeitos de áudio na música!',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.String,
      name: 'efeito',
      description: 'Escolha um filtro de áudio.',
      required: true,
      choices: [
        { name: 'Desativar todos (off)', value: 'off' },
        { name: 'Bassboost', value: 'bassboost' },
        { name: 'Nightcore', value: 'nightcore' },
        { name: 'Vaporwave', value: 'vaporwave' },
        { name: '3D', value: '3d' },
        { name: 'Eco (Echo)', value: 'echo' },
        { name: 'Karaoke', value: 'karaoke' },
        { name: 'Reverso (Reverse)', value: 'reverse' }
      ]
    }
  ],

  run: async (client, interaction) => {
    const effect = interaction.options.getString('efeito', true);
    const queue = client.distube.getQueue(interaction);

    if (!queue) {
      const embed = new EmbedBuilder()
        .setTitle('Que música?')
        .setColor(EMBED_COLOR)
        .setDescription('Acho que não tem música...');

      return interaction.reply({ embeds: [embed] });
    }

    if (effect === 'off') {
      queue.filters.clear();
    } else if (queue.filters.has(effect)) {
      queue.filters.remove(effect);
    } else {
      queue.filters.add(effect);
    }

    void syncQueueToWebsite(queue);

    const active = queue.filters.names.length ? queue.filters.names.join(', ') : 'Nenhum';
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Filtros de Áudio! 🎛️')
      .setDescription(`Filtros ativos agora: **${active}**`)
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
