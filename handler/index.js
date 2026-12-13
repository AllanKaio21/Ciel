const fs = require('node:fs');
const path = require('node:path');
const { Events } = require('discord.js');

module.exports = async (client) => {
  const slashsArray = [];
  const commandsDir = path.join(__dirname, '../commands');
  const files = fs.readdirSync(commandsDir).filter((file) => file.endsWith('.js'));

  for (const file of files) {
    const command = require(path.join(commandsDir, file));
    if (!command?.name || typeof command.run !== 'function') continue;

    client.slashCommands.set(command.name, command);
    slashsArray.push({
      name: command.name,
      description: command.description,
      type: command.type,
      options: command.options ?? []
    });
  }

  client.once(Events.ClientReady, async () => {
    for (const guild of client.guilds.cache.values()) {
      try {
        await guild.commands.set(slashsArray);
      } catch (error) {
        console.error(`[Handler] Falha ao registrar comandos na guilda ${guild.name}:`, error);
      }
    }
  });

  client.on(Events.GuildCreate, async (guild) => {
    console.log(`Entrei na guilda: ${guild.name}`);
    try {
      await guild.commands.set(slashsArray);
    } catch (error) {
      console.error(`[Handler] Falha ao registrar comandos na nova guilda ${guild.name}:`, error);
    }
  });
};
