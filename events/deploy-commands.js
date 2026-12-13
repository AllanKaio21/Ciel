const { REST, Routes } = require('discord.js');
const fs = require('node:fs');
const path = require('node:path');
const { clientId, TOKEN, guildId } = require('../config/config.json');

module.exports.run = async (targetGuildId = guildId || '690916695014899734') => {
  const commands = [];
  const commandsPath = path.join(__dirname, '../commands');
  const commandFiles = fs.readdirSync(commandsPath).filter((file) => file.endsWith('.js'));

  for (const file of commandFiles) {
    const command = require(path.join(commandsPath, file));
    if (!command?.name) continue;
    commands.push({
      name: command.name,
      description: command.description,
      type: command.type,
      options: command.options ?? []
    });
  }

  const rest = new REST({ version: '10' }).setToken(TOKEN);

  try {
    console.log(`Started refreshing ${commands.length} application (/) commands.`);
    const data = await rest.put(
      Routes.applicationGuildCommands(clientId, targetGuildId),
      { body: commands }
    );
    console.log(`Successfully reloaded ${data.length} application (/) commands.`);
    return data;
  } catch (error) {
    console.error('[DeployCommands] Erro ao registrar comandos:', error);
    throw error;
  }
};
