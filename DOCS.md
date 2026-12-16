# Documentação Técnica — Ciel

Este documento explica a arquitetura, a estrutura de pastas, os módulos internos e os padrões de desenvolvimento do **Ciel** (bot de música para Discord em Node.js com `discord.js` v14 e `distube` v5). Ele foi feito para ajudar quem clonar o projeto a entender rapidamente como tudo funciona e criar novos comandos ou recursos seguindo o padrão da base.

---

## 1. Visão Geral da Arquitetura

O Ciel é organizado em módulos CommonJS (`require` / `module.exports`) separados por responsabilidade:

- **Bootstrap (`index.js`)**: carrega o `.env` com `dotenv`, instancia o cliente Discord e o player `DisTube`, carrega comandos via `handler/` e inicializa os listeners de `events/`.
- **Carregamento de comandos (`handler/index.js`)**: lê dinamicamente todos os `.js` em `commands/`, armazena em `client.slashCommands` e registra os slash commands em cada servidor.
- **Eventos (`events/`)**: tratam ciclo de vida do bot (`ready`), execução de slash commands e cooldown (`interation`, `cooldown`), eventos do player de música (`player`) e deploy manual via REST (`deploy-commands`).
- **Extração de YouTube (`plugins/youtube.js`)**: plugin customizado (`ResilientYouTubePlugin`) com proxy loopback HTTP local, fallback automático para `yt-dlp`, download automático do binário standalone do `yt-dlp` e suporte a cookies.
- **Integrações auxiliares (`spotify/`, `utils/`)**: busca de faixas/álbuns no Spotify (`spotify/index.js`) e envio do estado "Tocando Agora" via webhook HTTP para um site externo (`utils/websiteSync.js`).

```mermaid
flowchart TD
    ENV[".env + config/config.json"] --> INDEX["index.js"]
    INDEX --> HANDLER["handler/index.js"]
    INDEX --> DISTUBE["client.distube (DisTube)"]
    INDEX --> EVENTS["events/ (ready, interation, player)"]

    HANDLER --> COMMANDS["commands/*.js (22 comandos)"]
    EVENTS --> COMMANDS
    EVENTS --> COOLDOWN["events/cooldown.js"]
    EVENTS --> SYNC["utils/websiteSync.js"]
    COMMANDS --> DISTUBE
    COMMANDS --> SPOTIFY["spotify/index.js"]
    COMMANDS --> SYNC

    DISTUBE --> YTPLUGIN["plugins/youtube.js (ResilientYouTubePlugin)"]
    DISTUBE --> OTHERPLUGINS["Spotify / SoundCloud / DirectLink / YtDlp"]
    YTPLUGIN --> PROXY["Proxy HTTP 127.0.0.1 -> FFmpeg"]
```

---

## 2. Estrutura de Pastas e Arquivos

```text
Ciel/
├── index.js                    # Ponto de entrada: client, DisTube, eventos, !tag e login
├── package.json                # Dependências e scripts npm
├── dockerfile                  # Imagem Node 22 com ffmpeg, python3 e yt-dlp
├── .env                        # Variáveis locais (ignorado pelo Git)
├── .env.example                # Modelo de variáveis de ambiente
├── README.md                   # Guia rápido de instalação e uso
├── DOCS.md                     # Esta documentação técnica
├── config/
│   ├── config.json             # Configurações estáticas/visuais (emojis, cor, prefixo, cooldown, volume)
│   └── guild/
│       └── bugs.json           # Armazenamento dos relatos criados pelo comando /bug
├── handler/
│   └── index.js                # Carrega commands/*.js e registra slash commands nas guildas
├── commands/                   # 1 arquivo por slash command (carregamento automático)
│   ├── autoplay.js
│   ├── bug.js
│   ├── filter.js
│   ├── help.js
│   ├── invite.js
│   ├── leave.js
│   ├── loop.js
│   ├── nowplaying.js
│   ├── pause.js
│   ├── ping.js
│   ├── play.js
│   ├── previous.js
│   ├── queue.js
│   ├── resume.js
│   ├── say.js
│   ├── search.js
│   ├── seek.js
│   ├── shuffle.js
│   ├── skip.js
│   ├── stop.js
│   ├── stoploop.js
│   └── volume.js
├── events/
│   ├── ready.js                # Rotação de status/presença ao ficar online
│   ├── interation.js           # Listener de InteractionCreate, cooldown e execução de comandos
│   ├── cooldown.js             # Controle de cooldown em memória por servidor
│   ├── player.js               # Listeners de eventos do DisTube (embeds, logs e websiteSync)
│   └── deploy-commands.js      # Utilitário para registrar comandos via REST em uma guilda
├── plugins/
│   └── youtube.js              # ResilientYouTubePlugin (ytdl-core + proxy local + yt-dlp)
├── spotify/
│   └── index.js                # Busca de faixas e álbuns na API do Spotify (/search)
└── utils/
    └── websiteSync.js          # Webhook HTTP para sincronizar estado do player com site externo
```

---

## 3. Configuração: `.env` vs `config/config.json`

O projeto separa **segredos e configurações de ambiente** das **configurações visuais/comportamentais do bot**:

### Variáveis de ambiente (`.env`)
Carregadas automaticamente via `require('dotenv').config()` na primeira linha de `index.js` (e também em `events/deploy-commands.js`):

| Variável | Obrigatória | Padrão | Descrição |
| --- | :---: | --- | --- |
| `DISCORD_TOKEN` | Sim | — | Token do bot no Discord Developer Portal |
| `DISCORD_CLIENT_ID` | Recomendada | `client.user.id` | ID da aplicação (usado no `/invite` e `deploy-commands.js`) |
| `DISCORD_GUILD_ID` | Não | — | ID de guilda padrão para `events/deploy-commands.js` |
| `SPOTIFY_CLIENT_ID` | Não | — | Client ID da API do Spotify (habilita `/search` e melhora o `@distube/spotify`) |
| `SPOTIFY_CLIENT_SECRET` | Não | — | Client Secret da API do Spotify |
| `COOKIES_FILE` | Não | `./cookies.json` | Caminho de cookies do YouTube (JSON array ou Netscape `.txt`) |
| `YOUTUBE_STRATEGY` | Não | `auto` | Estratégia do extrator: `auto`, `ytdl` ou `yt-dlp` |
| `USE_COOKIES_FIRST` | Não | `false` | Se `true`, tenta cookies logo na primeira chamada do `yt-dlp` (útil em VPS) |
| `YT_DLP_PATH` | Não | — | Caminho manual de um executável `yt-dlp` |
| `YOUTUBE_PROXY` | Não | — | Proxy HTTP/HTTPS/SOCKS5 opcional apenas para o YouTube (`http://user:pass@host:port` ou `socks5://...`) |
| `WEBSITE_WEBHOOK_URL` | Não | — | Endpoint HTTP para sincronizar "Tocando Agora" |
| `CIEL_WEBHOOK_SECRET` | Não | — | Token Bearer enviado no header `Authorization` do webhook |
| `DEBUG` | Não | `false` | Se `true`, ativa logs detalhados de DisTube, FFmpeg, YouTube e webhook |

### Configurações estáticas (`config/config.json`)
Arquivo versionado no repositório (não deve conter segredos):

- `prefix`: prefixo exibido no `/help` e na presença (`"/"`).
- `embedColor`: cor hexadecimal padrão dos embeds (`"#eb1616"`).
- `cooldownSeconds`: intervalo padrão de cooldown por servidor (`5`).
- `defaultVolume`: volume inicial aplicado no evento `INIT_QUEUE` (`50`).
- `autoLeaveSeconds`: tempo em segundos para o bot sair automaticamente da call quando ficar vazia ou quando todas as músicas terminarem (`60`).
- `emoji`: objeto com os emojis reutilizados nas respostas (`play`, `stop`, `queue`, `success`, `repeat`, `error`).

---

## 4. Detalhamento dos Módulos e Funções

### `index.js`
Responsável por inicializar toda a aplicação:
- **`resolveFfmpegPath()`**: verifica se `ffmpeg` está disponível no `PATH` via `spawnSync('ffmpeg', ['-version'])`; caso contrário, usa `ffmpeg-static`.
- **Instância `client`**: criada com intents `Guilds`, `GuildVoiceStates`, `GuildMessages` e `MessageContent`.
- **`client.slashCommands`**: `Discord.Collection` preenchida por `require('./handler')(client)`.
- **`client.distube`**: configurado com a cadeia de plugins na ordem recomendada pelo DisTube:
  1. `ResilientYouTubePlugin` (YouTube)
  2. `SpotifyPlugin` (Spotify)
  3. `SoundCloudPlugin` (SoundCloud)
  4. `DirectLinkPlugin` (links diretos de áudio)
  5. `YtDlpPlugin` (fallback genérico para outras plataformas — deve permanecer por último)
- **Eventos registrados**: chama `.run(client)` em `events/ready.js`, `events/interation.js` e `events/player.js`.
- **Comando de mensagem `!tag`**: listener `messageCreate` para adicionar cargo a um membro (`!tag @usuário NomeDoCargo`), exigindo permissão `ManageRoles`.
- **Resiliência de processo**: captura `unhandledRejection` e `uncaughtException` para evitar queda imediata do processo em erros assíncronos inesperados.

### `handler/index.js`
Exporta `async (client) => { ... }`:
- Lê todos os arquivos `.js` da pasta `commands/`.
- Valida se cada módulo exporta `name` e `run` (função).
- Registra o comando em `client.slashCommands.set(command.name, command)` e monta o array de definições (`name`, `description`, `type`, `options`).
- Ao disparar `Events.ClientReady`, sincroniza os comandos em todas as guildas em cache via `guild.commands.set(slashsArray)`.
- Ao disparar `Events.GuildCreate`, registra automaticamente os comandos quando o bot entra em um novo servidor.

### `events/ready.js`
Exporta `run(client)`:
- No evento `ClientReady`, alterna a presença do bot (`status: 'dnd'`) a cada 5 minutos entre 4 atividades (incluindo `${config.prefix}help !` e a contagem de servidores).

### `events/interation.js` e `events/cooldown.js`
- **`events/interation.js`** (`run(client)`):
  - Escuta `Events.InteractionCreate` e filtra `interaction.isChatInputCommand()`.
  - Bloqueia uso em DM (`!interaction.inGuild()`).
  - Busca o comando em `client.slashCommands.get(interaction.commandName)`.
  - Valida cooldown por servidor (`interaction.guildId`) usando `DEFAULT_COOLDOWN_MS = (config.cooldownSeconds ?? 5) * 1000`.
  - Executa `await cmd.run(client, interaction)` dentro de `try/catch`; se ocorrer exceção, responde ou edita a resposta com mensagem amigável e loga `[Command:<nome>]`.
- **`events/cooldown.js`**:
  - Gerencia um `Map` interno (`expirations`) mapeando `id -> timestampExpiracao`.
  - `add(id, durationMs = 5000)`: inicia cooldown.
  - `remove(id)`: remove cooldown manualmente.
  - `is(id)`: verifica se ainda está ativo (limpa automaticamente se já expirou).
  - `setTime(timerSeconds, id)`: define cooldown em segundos.
  - `getTime(id)`: retorna o tempo restante arredondado para cima em segundos (ou `undefined`).

### `events/player.js`
Exporta `run(client)`:
- Define `client.emotes = config.emoji`.
- Mantém um buffer circular (`recentFfmpegLogs`, últimas 12 linhas) para imprimir contexto de diagnóstico quando ocorre `FFMPEG_EXITED`.
- Registra os listeners do DisTube:
  - `INIT_QUEUE`: aplica `config.defaultVolume ?? 50`.
  - `ADD_LIST`, `PLAY_SONG`, `ADD_SONG`: enviam embeds no canal de texto da fila e chamam `syncQueueToWebsite(...)`.
  - `EMPTY`, `DISCONNECT`, `DELETE_QUEUE`, `FINISH`: chamam `syncIdleToWebsite()` (e `FINISH` envia embed de encerramento).
  - `ERROR`: loga erro (e últimos logs do FFmpeg em caso de `FFMPEG_EXITED`) e avisa no canal de texto.
  - `FFMPEG_DEBUG` / `DEBUG`: exibem logs quando `DEBUG=true` no `.env`.

### `events/deploy-commands.js`
Exporta `run(targetGuildId)`:
- Carrega `.env`, lê `commands/*.js` e faz `PUT` via `REST` na rota `Routes.applicationGuildCommands(clientId, targetGuildId)`.
- Útil para forçar registro de comandos em uma guilda específica sem depender do ciclo `ClientReady`.

### `plugins/youtube.js` (`ResilientYouTubePlugin`)
Estende `ExtractorPlugin` do DisTube para garantir reprodução estável do YouTube inclusive em VPS e containers restritos (como Wispbyte):

- **Funções auxiliares de ambiente e cookies**:
  - `loadCookies(cookiesFile)`: aceita tanto array JSON (convertendo automaticamente para arquivo Netscape temporário em `os.tmpdir()`) quanto `cookies.txt` no formato Netscape. Ignora cookies expirados.
  - `isWorkingExecutable(binPath)`: testa `<bin> --version` com timeout de 5s para confirmar que o binário realmente executa no ambiente.
  - `getYtDlpDownloadAssets()` / `getYtDlpInstallTargets()`: escolhe o binário standalone correto para SO/arquitetura (`yt-dlp_linux`, `yt-dlp_linux_aarch64`, `yt-dlp.exe`, `yt-dlp_macos`, com fallback para `yt-dlp`) e define os destinos (`node_modules/@distube/yt-dlp/bin/` com fallback para `os.tmpdir()/ciel-bin/`).
  - `resolveYtDlpBinary(customPath)`: procura nesta ordem: `YT_DLP_PATH`, `yt-dlp` no `PATH`, diretório do `@distube/yt-dlp` e diretório temporário.
- **Métodos públicos da interface DisTube**:
  - `validate(url)`: valida URLs do YouTube via `@distube/youtube` ou regex `YOUTUBE_URL_REGEX`.
  - `resolve(url, options)`: resolve vídeo ou playlist via `@distube/youtube` com fallback automático para `yt-dlp` (`#resolveWithYtDlp`).
  - `searchSong(query, options)`: pesquisa por texto via `@distube/youtube` com fallback para `ytsearch1:<query>` no `yt-dlp`.
  - `getStreamURL(song)`: obtém metadados e registra uma rota temporária em um servidor HTTP local (`127.0.0.1:<porta>/stream/<token>`) para servir o áudio ao FFmpeg, evitando bloqueios HTTP 403 diretos.
  - `getRelatedSongs(song)`: obtém faixas relacionadas para o `/autoplay`.
  - `destroy()`: limpa rotas e fecha o servidor proxy local.
- **Mecanismos internos de resiliência**:
  - `#ensureYtDlpBinary()`: baixa automaticamente o binário standalone do `yt-dlp` do GitHub (com escrita atômica e `chmod 0755`) caso não exista no container — resolve ambientes que bloqueiam `postinstall` do npm ou não têm Python 3.
  - `#spawnYtDlpStream(...)`: envolve `stdout` do `yt-dlp` em `PassThrough`, tratando `proc.on('error')` e `proc.on('close')` para nunca derrubar o bot com `ENOENT` nem encerrar como stream vazio silencioso.
  - `#pipeProxyFactory(...)`: faz streaming com backpressure para o FFmpeg; se o stream falhar ou encerrar com `0 bytes` antes dos headers HTTP, troca automaticamente para o próximo fallback (incluindo alternância com/sem cookies) ou retorna `HTTP 502` em vez de `HTTP 200` vazio.

### `spotify/index.js`
Exporta `search(query, type)`:
- Usa `spotify-get` autenticado com `SPOTIFY_CLIENT_ID` e `SPOTIFY_CLIENT_SECRET`.
- Aceita `type` como `'track'` ou `'album'` e retorna a URL pública do primeiro resultado no Spotify, que em seguida é passada ao `client.distube.play(...)` pelo comando `/search`.

### `utils/websiteSync.js`
Responsável pela integração opcional com um frontend web:
- **`buildQueuePayload(queue, overrides)`**: monta o JSON normalizado com `status`, `title`, `artist`, `url`, `thumbnail`, `source`, `requestedBy`, `guildName`, `duration`, `currentTime`, `volume`, `autoplay`, `loop`, `filter`, `paused` e `queueLength`.
- **`syncQueueToWebsite(queue, overrides)`**: envia o estado atual da fila via `POST` JSON com `Authorization: Bearer <CIEL_WEBHOOK_SECRET>` e timeout de `4000ms`. Se não houver música ativa, chama `syncIdleToWebsite()`.
- **`syncIdleToWebsite()`**: envia `{ "status": "idle" }`.
- Se `WEBSITE_WEBHOOK_URL` ou `CIEL_WEBHOOK_SECRET` não estiverem definidos no `.env`, todas as funções retornam `false` silenciosamente sem afetar o bot.

---

## 5. Catálogo de Comandos Existentes

| Comando | Arquivo | Opções (`*` = obrigatória) | Sincroniza site | Função |
| --- | --- | --- | :---: | --- |
| `/autoplay` | `commands/autoplay.js` | — | Sim | Alterna reprodução automática de faixas relacionadas |
| `/bug` | `commands/bug.js` | `relatar*` | Não | Salva relato de bug em `config/guild/bugs.json` (requer `KickMembers`) |
| `/filter` | `commands/filter.js` | `efeito*` | Sim | Aplica/remove filtros (`bassboost`, `nightcore`, `vaporwave`, `3d`, `echo`, `karaoke`, `reverse`, `off`) |
| `/help` | `commands/help.js` | — | Não | Lista automaticamente até 25 comandos registrados em `client.slashCommands` |
| `/invite` | `commands/invite.js` | — | Não | Gera link OAuth2 de convite usando `DISCORD_CLIENT_ID` |
| `/leave` | `commands/leave.js` | — | Sim | Desconecta o bot da call |
| `/loop` | `commands/loop.js` | `modo` | Sim | Define loop (`off`, `song`, `queue`) |
| `/nowplaying` | `commands/nowplaying.js` | — | Não | Mostra música atual, barra/tempo e detalhes |
| `/pause` | `commands/pause.js` | — | Sim | Pausa ou retoma a música atual |
| `/ping` | `commands/ping.js` | — | Não | Exibe latência do bot e WebSocket |
| `/play` | `commands/play.js` | `música*` | Via evento | Toca música ou playlist (YouTube, Spotify, SoundCloud, links diretos) |
| `/previous` | `commands/previous.js` | — | Via evento | Volta para a faixa anterior |
| `/queue` | `commands/queue.js` | — | Não | Exibe a fila atual |
| `/resume` | `commands/resume.js` | — | Sim | Retoma música pausada |
| `/say` | `commands/say.js` | `texto*` | Não | Faz o bot enviar uma mensagem |
| `/search` | `commands/search.js` | `type*`, `query*` | Via evento | Pesquisa faixa/álbum no Spotify e envia para a fila |
| `/seek` | `commands/seek.js` | `segundos*` | Sim | Avança/volta para um segundo específico |
| `/shuffle` | `commands/shuffle.js` | — | Sim | Embaralha a fila |
| `/skip` | `commands/skip.js` | — | Via evento | Pula para a próxima faixa |
| `/stop` | `commands/stop.js` | — | Sim | Para reprodução e limpa a fila |
| `/stoploop` | `commands/stoploop.js` | — | Sim | Desativa o modo de repetição |
| `/volume` | `commands/volume.js` | `nível*` | Sim | Ajusta volume da fila (`0` a `100`) |

> Além dos 22 slash commands acima, existe o comando por prefixo `!tag @usuário NomeDoCargo` definido diretamente em `index.js`.

---

## 6. Guia Prático para Desenvolver no Projeto

### 6.1 Como rodar localmente após clonar

```bash
git clone https://github.com/AllanKaio21/Ciel.git
cd Ciel
npm install
cp .env.example .env
# Edite o .env e preencha ao menos DISCORD_TOKEN e DISCORD_CLIENT_ID
npm start
```

### 6.2 Como criar um novo Slash Command

Não é necessário editar `index.js`, `handler/index.js` nem `commands/help.js`: qualquer arquivo `.js` criado dentro de `commands/` com `name`, `description`, `type` e `run` é carregado, registrado nas guildas e listado no `/help` automaticamente ao iniciar o bot.

#### Modelo 1 — Comando utilitário simples (`commands/exemplo.js`)

```js
const { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'exemplo',
  description: 'Descrição curta exibida no Discord e no /help.',
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      type: ApplicationCommandOptionType.String,
      name: 'mensagem',
      description: 'Texto de exemplo.',
      required: true
    }
  ],

  run: async (client, interaction) => {
    const mensagem = interaction.options.getString('mensagem', true);

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle(`${config.emoji.success} Comando Exemplo`)
      .setDescription(mensagem)
      .setTimestamp()
      .setFooter({
        text: 'Ciel',
        iconURL: client.user.displayAvatarURL({ extension: 'png' })
      });

    return interaction.reply({ embeds: [embed] });
  }
};
```

#### Modelo 2 — Comando que altera o player de música (`commands/exemplo-musica.js`)

Sempre que um comando interagir com a fila do DisTube:
1. Obtenha a fila com `client.distube.getQueue(interaction)` e trate o caso `!queue`.
2. Se o comando alterar o estado ao vivo do player (pausa, volume, loop, filtro, seek, shuffle, autoplay, stop/leave), chame `void syncQueueToWebsite(queue)` ou `void syncIdleToWebsite()` para manter o webhook sincronizado.
3. Para operações que podem demorar mais de 3 segundos (como buscas ou `distube.play`), chame `await interaction.deferReply()` antes da operação e finalize com `interaction.editReply(...)`.

```js
const { ApplicationCommandType, EmbedBuilder } = require('discord.js');
const config = require('../config/config.json');
const { syncQueueToWebsite } = require('../utils/websiteSync.js');

const EMBED_COLOR = config.embedColor || '#eb1616';

module.exports = {
  name: 'exemplo-musica',
  description: 'Exemplo de comando integrado ao DisTube e ao site.',
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction) => {
    const queue = client.distube.getQueue(interaction);
    if (!queue) {
      const embed = new EmbedBuilder()
        .setTitle('Que música?')
        .setColor(EMBED_COLOR)
        .setDescription('Acho que não tem música...');

      return interaction.reply({ embeds: [embed] });
    }

    // Exemplo: alterar volume ou estado da fila
    queue.setVolume(config.defaultVolume ?? 50);
    void syncQueueToWebsite(queue, { volume: queue.volume });

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('Volume restaurado!')
      .setDescription(`Volume ajustado para **${queue.volume}%**.`)
      .setTimestamp()
      .setFooter({ text: '🎶', iconURL: client.user.displayAvatarURL({ extension: 'png' }) });

    return interaction.reply({ embeds: [embed] });
  }
};
```

> **Atenção ao limite do `/help`:** embeds do Discord aceitam no máximo **25 fields** (`commands/help.js` aplica `.slice(0, 25)`). Atualmente existem 22 comandos; ao ultrapassar 25 comandos, será necessário paginar ou agrupar o `/help` em categorias.

### 6.3 Como adicionar um novo Evento

1. Crie um arquivo em `events/meu-evento.js` exportando `module.exports.run = async (client) => { ... };`.
2. Importe e execute `meuEvento.run(client)` em `index.js` junto aos demais eventos (`ready`, `interation`, `player`).
3. Para eventos do DisTube, adicione diretamente em `events/player.js` na cadeia `client.distube.on(...)`.

### 6.4 Padrões e Boas Práticas do Projeto

- **Segredos apenas no `.env`**: nunca adicione tokens, chaves de API ou caminhos de máquina em `config/config.json`.
- **Variáveis booleanas do `.env`**: sempre compare como string (`String(process.env.MINHA_FLAG).toLowerCase() === 'true'`), pois `Boolean('false')` em JavaScript retorna `true`.
- **Visual consistente**: use `config.embedColor || '#eb1616'` e os emojis de `config.emoji` em novos comandos.
- **Permissões de voz**: em comandos que conectam à call (`/play`, `/search`), valide `interaction.member?.voice?.channel` e as permissões `Connect` e `Speak` do bot antes de chamar `client.distube.play`.
- **Validação antes de commitar**: verifique sintaxe com `node --check <arquivo.js>` e confira com `git status` se `.env` continua ignorado.

---

## 7. Notas de Produção (Wispbyte / VPS / Docker)

- **Containers com `allowScripts` bloqueado (ex.: Wispbyte)**: mesmo que o npm bloqueie os scripts de `postinstall` de `@distube/yt-dlp` e `ffmpeg-static`, o bot detecta o `ffmpeg` do sistema e o `ResilientYouTubePlugin` baixa automaticamente o binário standalone do `yt-dlp` na primeira inicialização (sem exigir Python 3).
- **Bloqueios do YouTube em IPs de datacenter**: exporte cookies de uma conta secundária em aba anônima para `cookies.json` (ou `cookies.txt`), configure `COOKIES_FILE` e, se necessário, defina `USE_COOKIES_FIRST=true` no `.env`.
- **Diagnóstico em produção**: ative `DEBUG=true` no `.env` para ver detalhes de qual estratégia (`ytdl` vs `yt-dlp`), uso de cookies, logs do FFmpeg e respostas do webhook do site.
- **Execução via Docker**: use `docker run -d --name ciel --env-file .env ciel` para injetar as variáveis sem embutir o `.env` na imagem.
