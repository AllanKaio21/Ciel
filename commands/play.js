const { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder, PermissionsBitField } = require('discord.js');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

function formatPlayError(err) {
  const code = err?.errorCode || err?.code;
  switch (code) {
    case 'VOICE_MISSING_PERMS':
      return 'Não tenho permissão para entrar ou falar neste canal de voz!';
    case 'VOICE_FULL':
      return 'Este canal de voz está cheio!';
    case 'NO_RESULT':
      return 'Não encontrei nenhuma música para essa busca.';
    case 'NOT_SUPPORTED_URL':
      return 'Esse link não é suportado.';
    case 'UNAVAILABLE_VIDEO':
      return 'Esse vídeo está indisponível ou privado.';
    case 'UNPLAYABLE_FORMATS':
      return 'Não encontrei um formato de áudio reproduzível para essa faixa.';
    default:
      return err?.message ? `Erro ao reproduzir: ${err.message.slice(0, 220)}` : 'Erro desconhecido ao tentar tocar a música.';
  }
}

module.exports = {
  name: 'play',
  description: 'Tocar músicas e playlists!',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.String,
      name: 'música',
      description: 'Digite o nome de uma música ou link.',
      required: true
    }
  ],

  run: async (client, interaction) => {
    const query = interaction.options.getString('música', true);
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
    await interaction.editReply('🔎 Pesquisando...');

    try {
      await client.distube.play(voiceChannel, query, {
        member: interaction.member,
        textChannel: interaction.channel
      });
      await interaction.editReply('Ta ai! 😎');
    } catch (err) {
      console.error('[Command:play]', err);
      await interaction.editReply(`${config.emoji.error} ${formatPlayError(err)}`);
    }
  }
};
