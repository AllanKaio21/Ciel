# Ciel
Bot de música Ciel, desenvolvido em Node.js com `discord.js` v14 e `distube` v5.

## Requisitos
- **Node.js**: `>= 22.22.2` (recomendado para suporte completo ao `@distube/youtube` / `jsdom` v30; em versões anteriores do Node 22 o bot faz fallback automático para o `yt-dlp`)
- **FFmpeg**: instalado no sistema ou provido via `ffmpeg-static`
- **yt-dlp**: instalado no `PATH` ou baixado automaticamente pelo `@distube/yt-dlp`

## Configuração

### Variáveis de ambiente (`.env`)
Copie o arquivo `.env.example` para `.env` e preencha seus tokens e opções de ambiente (carregadas automaticamente via `dotenv`):
- `DISCORD_TOKEN`: token do bot no Discord
- `DISCORD_CLIENT_ID`: ID da aplicação do bot
- `DISCORD_GUILD_ID`: (opcional) ID da guilda padrão usada pelo `events/deploy-commands.js`
- `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`: credenciais da API do Spotify (necessárias para o `/search`)
- `COOKIES_FILE`: caminho para `cookies.json` (array JSON de cookies) ou `cookies.txt` (formato Netscape) do YouTube
- `YOUTUBE_STRATEGY`: `auto` (tenta `@distube/youtube` e faz fallback para `yt-dlp`), `yt-dlp` (sempre `yt-dlp`) ou `ytdl` (apenas `@distube/youtube`)
- `USE_COOKIES_FIRST`: `false` (tenta sem cookies e usa cookies automaticamente se o YouTube exigir autenticação) ou `true` (sempre envia cookies primeiro — útil em VPS)
- `YT_DLP_PATH`: caminho customizado para o executável `yt-dlp` (vazio = detecção automática)
- `YOUTUBE_PROXY`: (opcional) proxy HTTP/HTTPS/SOCKS5 usado apenas nas requisições ao YouTube (ex.: `http://usuario:senha@host:porta` ou `socks5://usuario:senha@host:porta`; vazio = desativado). Se o YouTube falhar, o bot faz fallback automático para o SoundCloud.
- `WEBSITE_WEBHOOK_URL`: URL do webhook para sincronizar "Tocando agora" no site (ex.: `https://<SEU-DOMINIO>.vercel.app/api/discord-webhook`)
- `CIEL_WEBHOOK_SECRET`: segredo compartilhado com o site (mesmo valor de `CIEL_WEBHOOK_SECRET` na Vercel)
- `DEBUG`: `false` ou `true` para logs detalhados do DisTube, do extrator de YouTube e do webhook do site

### Aparência e comportamento (`config/config.json`)
Armazena apenas configurações estáticas do bot (sem segredos):
- `prefix`: prefixo exibido no `/help` e presença
- `embedColor`: cor padrão dos embeds (padrão: `#eb1616`)
- `cooldownSeconds`: tempo de cooldown por servidor em segundos (padrão: `5`)
- `defaultVolume`: volume inicial da fila (padrão: `50`)
- `autoLeaveSeconds`: tempo em segundos para sair automaticamente da call quando ficar vazia ou após terminar todas as músicas (padrão: `60`)
- `emoji`: ícones usados nas respostas

### Sincronização com Site ("Tocando Agora" via Webhook HTTP)
- O envio é **opcional**: se `WEBSITE_WEBHOOK_URL` ou `CIEL_WEBHOOK_SECRET` estiverem vazios no `.env`, o bot ignora os envios silenciosamente sem afetar o player.
- Quando configurados, [utils/websiteSync.js](utils/websiteSync.js) envia `POST` JSON com `Authorization: Bearer <segredo>` e timeout de `4000ms` nos eventos do player e comandos ao vivo (`/pause`, `/resume`, `/volume`, `/filter`, `/loop`, `/stoploop`, `/autoplay`, `/seek`, `/shuffle`, `/stop`, `/leave`).

### Cookies do YouTube (contra bloqueios / "Sign in to confirm you're not a bot")
- Caso rode o bot em VPS/datacenter ou enfrente bloqueios do YouTube, exporte cookies de uma conta secundária em aba anônima (formato JSON ou Netscape `cookies.txt`) e aponte em `COOKIES_FILE` no `.env`.

## Inicializar localmente
```bash
npm install
cp .env.example .env
npm start
```

## Inicializar com Dockerfile
```bash
docker build -t ciel .
docker run -d --name ciel --env-file .env ciel
```

## Comandos disponíveis (22)
- `/play` — Tocar músicas e playlists (YouTube, Spotify, SoundCloud, links diretos)
- `/search` — Pesquisar faixas e álbuns no Spotify
- `/pause` — Pausar ou retomar a música atual
- `/resume` — Retomar a música pausada
- `/skip` — Pular para a próxima música
- `/previous` — Voltar para a música anterior
- `/stop` — Parar a reprodução e sair da call
- `/leave` — Sair do canal de voz
- `/loop` — Repetir música atual, fila ou desativar
- `/stoploop` — Desativar o loop
- `/queue` — Exibir a fila de reprodução
- `/nowplaying` — Exibir detalhes e progresso da música atual
- `/shuffle` — Embaralhar as músicas da fila
- `/autoplay` — Ativar ou desativar reprodução automática de músicas relacionadas
- `/filter` — Aplicar ou remover filtros de áudio (`bassboost`, `nightcore`, `vaporwave`, `3d`, `echo`, `karaoke`, `reverse`, `off`)
- `/seek` — Avançar ou voltar para um segundo específico
- `/volume` — Ajustar o volume (0 a 100)
- `/help` — Listar comandos disponíveis
- `/ping` — Verificar latência do bot e da API
- `/invite` — Link para convidar o bot
- `/say` — Fazer o bot enviar uma mensagem
- `/bug` — Reportar um bug (requer permissão de expulsar membros)
