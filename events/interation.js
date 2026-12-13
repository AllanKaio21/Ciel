const { Events, MessageFlags } = require('discord.js');
const config = require('../config/config.json');
const cooldown = require('./cooldown.js');

const DEFAULT_COOLDOWN_MS = (config.cooldownSeconds ?? 5) * 1000;

module.exports.run = async (client) => {
  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Use meus comandos dentro de um servidor!',
        flags: MessageFlags.Ephemeral
      });
    }

    const cmd = client.slashCommands.get(interaction.commandName);
    if (!cmd) {
      return interaction.reply({
        content: 'Comando não encontrado!',
        flags: MessageFlags.Ephemeral
      });
    }

    if (cooldown.is(interaction.guildId)) {
      const remaining = cooldown.getTime(interaction.guildId) ?? Math.ceil(DEFAULT_COOLDOWN_MS / 1000);
      return interaction.reply({
        content: `Espere **${remaining}s** para usar outro comando!`,
        flags: MessageFlags.Ephemeral
      });
    }

    cooldown.add(interaction.guildId, DEFAULT_COOLDOWN_MS);

    try {
      await cmd.run(client, interaction);
    } catch (error) {
      console.error(`[Command:${interaction.commandName}]`, error);
      const replyPayload = {
        content: `${config.emoji?.error || '❌'} Ocorreu um erro ao executar este comando.`,
        flags: MessageFlags.Ephemeral
      };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content: replyPayload.content }).catch(() => null);
      } else {
        await interaction.reply(replyPayload).catch(() => null);
      }
    }
  });
};
