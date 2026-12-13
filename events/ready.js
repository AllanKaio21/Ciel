const { ActivityType, Events } = require('discord.js');
const config = require('../config/config.json');

module.exports.run = async (client) => {
  const intervalMs = 5000 * 60;

  client.once(Events.ClientReady, () => {
    const activities = [
      () => ({ name: `${config.prefix}help !`, type: ActivityType.Listening }),
      () => ({ name: 'Rocket League', type: ActivityType.Competing }),
      () => ({ name: `Pedra em ${client.guilds.cache.size} servidores!`, type: ActivityType.Playing }),
      () => ({ name: 'uma música! 🎵🎶', type: ActivityType.Listening })
    ];

    let i = 0;
    const updatePresence = () => {
      const activity = activities[i]();
      client.user.setPresence({
        activities: [activity],
        status: 'dnd'
      });
      i = (i + 1) % activities.length;
    };

    updatePresence();
    setInterval(updatePresence, intervalMs);
    console.log(`Estou Online em ${client.guilds.cache.size} Servidores!`);
  });
};
