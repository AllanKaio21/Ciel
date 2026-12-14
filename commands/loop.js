const { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder } = require('discord.js');
const { RepeatMode } = require('distube');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

const MODE_LABELS = {
  [RepeatMode.DISABLED]: 'Loop desativado!',
  [RepeatMode.SONG]: 'Repetindo a música atual! 🔂',
  [RepeatMode.QUEUE]: 'Repetindo toda a fila! 🔁'
};

module.exports = {
  name: 'loop',
  description: 'Repetir música ou fila!',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.String,
      name: 'modo',
      description: 'Escolha o modo de repetição (padrão: Música).',
      required: false,
      choices: [
        { name: 'Música', value: '1' },
        { name: 'Fila', value: '2' },
        { name: 'Desativar', value: '0' }
      ]
    }
  ],

  run: async (client, interaction) => {
    const queue = client.distube.getQueue(interaction);
    if (!queue) {
      const embed = new EmbedBuilder()
        .setTitle('Que música?')
        .setColor(EMBED_COLOR)
        .setDescription('Acho que não tem música...');

      return interaction.reply({ embeds: [embed] });
    }

    const rawMode = interaction.options.getString('modo');
    const selectedMode = rawMode !== null ? Number(rawMode) : RepeatMode.SONG;
    const activeMode = queue.setRepeatMode(selectedMode);
    void syncQueueToWebsite(queue);

    const embed = new EmbedBuilder()
      .setTitle('Loop!')
      .setDescription(MODE_LABELS[activeMode] || 'Essa é boaaa!!!')
      .setColor(EMBED_COLOR);

    return interaction.reply({ embeds: [embed] });
  }
};
