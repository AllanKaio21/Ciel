require('dotenv').config();
const { REST, Routes } = require('discord.js');
const fs = require('node:fs');
const path = require('node:path');

module.exports.run = async (targetGuildId = process.env.DISCORD_GUILD_ID || '690916695014899734') => {
  const token = process.env.DISCORD_TOKEN;
  const clientId = process.env.DISCORD_CLIENT_ID;

  if (!token || !clientId) {
    throw new Error('DISCORD_TOKEN e DISCORD_CLIENT_ID devem estar configurados no .env.');
  }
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

  const rest = new REST({ version: '10' }).setToken(token);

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
