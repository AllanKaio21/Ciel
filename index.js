const { spawnSync } = require('node:child_process');
const { DisTube } = require('distube');
const Discord = require('discord.js');
const { GatewayIntentBits, PermissionsBitField } = require('discord.js');
const { SpotifyPlugin } = require('@distube/spotify');
const { SoundCloudPlugin } = require('@distube/soundcloud');
const { YtDlpPlugin } = require('@distube/yt-dlp');
const { DirectLinkPlugin } = require('@distube/direct-link');
const ffmpegStatic = require('ffmpeg-static');
const config = require('./config/config.json');
const { ResilientYouTubePlugin } = require('./plugins/youtube.js');

function resolveFfmpegPath() {
  const check = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (!check.error && check.status === 0) {
    return 'ffmpeg';
  }
  return ffmpegStatic || 'ffmpeg';
}

const client = new Discord.Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

client.slashCommands = new Discord.Collection();
require('./handler')(client);

const spotifyOptions =
  config.spyId && config.spySecret
    ? { api: { clientId: config.spyId, clientSecret: config.spySecret } }
    : {};

client.distube = new DisTube(client, {
  plugins: [
    new ResilientYouTubePlugin({
      cookiesFile: config.cookiesFile,
      strategy: config.youtubeStrategy || 'auto',
      useCookiesFirst: Boolean(config.useCookiesFirst),
      ytDlpPath: config.ytDlpPath,
      debug: Boolean(config.debug)
    }),
    new SpotifyPlugin(spotifyOptions),
    new SoundCloudPlugin(),
    new DirectLinkPlugin(),
    new YtDlpPlugin({ update: false })
  ],
  ffmpeg: {
    path: resolveFfmpegPath()
  },
  nsfw: true,
  emitNewSongOnly: true,
  savePreviousSongs: true
});

const ready = require('./events/ready.js');
const interactionHandler = require('./events/interation.js');
const player = require('./events/player.js');

ready.run(client);
interactionHandler.run(client);
player.run(client);

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;
  if (!message.content.startsWith('!tag')) return;

  if (!message.member?.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
    return message.reply('Você não tem permissão para gerenciar cargos!');
  }

  const args = message.content.trim().split(/\s+/);
  if (args.length < 3) {
    return message.reply('Uso correto: `!tag @usuário NomeDoCargo`');
  }

  const targetId = args[1].replace(/[<@!>]/g, '');
  const user =
    message.mentions.members.first() ||
    message.guild.members.cache.get(targetId) ||
    (await message.guild.members.fetch(targetId).catch(() => null));
  const roleName = args.slice(2).join(' ');

  if (!user) {
    return message.reply('Por favor, mencione um usuário válido ou forneça o ID.');
  }

  const role = message.guild.roles.cache.find((r) => r.name.toLowerCase() === roleName.toLowerCase());
  if (!role) {
    return message.reply(`Cargo "${roleName}" não encontrado!`);
  }

  try {
    await user.roles.add(role);
    return message.reply(`Cargo "${role.name}" adicionado a ${user.user.username} com sucesso!`);
  } catch (error) {
    console.error(error);
    return message.reply('Ocorreu um erro ao tentar adicionar o cargo.');
  }
});

process.on('unhandledRejection', (reason) => {
  console.error('[UnhandledRejection]', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[UncaughtException]', error);
});

client.login(config.TOKEN);
