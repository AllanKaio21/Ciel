const { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder, PermissionsBitField } = require('discord.js');
const { search } = require('../spotify/index.js');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

function formatSearchError(err) {
  const code = err?.errorCode || err?.code;
  if (code === 'VOICE_MISSING_PERMS') {
    return 'Não tenho permissão para entrar ou falar neste canal de voz!';
  }
  if (code === 'VOICE_FULL') {
    return 'Este canal de voz está cheio!';
  }
  if (code === 'NO_RESULT') {
    return 'Não consegui encontrar áudio reproduzível para essa faixa do Spotify.';
  }
  return err?.message ? err.message.slice(0, 220) : 'Erro desconhecido ao pesquisar no Spotify.';
}

module.exports = {
  name: 'search',
  description: 'Pesquise por álbuns e faixas de músicas no Spotify.',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.String,
      name: 'type',
      description: 'Escolha o que deseja pesquisar.',
      required: true,
      choices: [
        { name: 'Faixa', value: 'track' },
        { name: 'Álbum', value: 'album' }
      ]
    },
    {
      type: ApplicationCommandOptionType.String,
      name: 'query',
      description: 'Digite o nome de uma música ou álbum.',
      required: true
    }
  ],

  run: async (client, interaction) => {
    const type = interaction.options.getString('type', true);
    const query = interaction.options.getString('query', true);
    const voiceChannel = interaction.member?.voice?.channel;

    if (!voiceChannel) {
      const embed = new EmbedBuilder()
        .setTitle('Entre em um canal de voz!!')
        .setThumbnail('https://3.bp.blogspot.com/-Ht6GDhPLkXM/WrfC848CXUI/AAAAAAAASeU/ElCzKraOlREPSOQcuTJ71wS4qICb0smOwCLcBGAs/s640/Kyoko.gif')
        .setColor(EMBED_COLOR)
        .setDescription('Ué, quer que eu toque para quem?');

      return interaction.reply({ embeds: [embed] });
    }

    const me = interaction.guild.members.me;
    const perms = voiceChannel.permissionsFor(me);
    if (!perms?.has([PermissionsBitField.Flags.Connect, PermissionsBitField.Flags.Speak])) {
      return interaction.reply(`${config.emoji.error} Não tenho permissão para conectar ou falar neste canal de voz!`);
    }

    await interaction.deferReply();
    await interaction.editReply('🔎 Pesquisando no Spotify...');

    try {
      const spotifyUrl = await search(query, type);
      await client.distube.play(voiceChannel, spotifyUrl, {
        member: interaction.member,
        textChannel: interaction.channel
      });
      await interaction.editReply('Ta ai! 😎');
    } catch (err) {
      console.error('[Command:search]', err);
      await interaction.editReply(`${config.emoji.error} ${formatSearchError(err)}`);
    }
  }
};
