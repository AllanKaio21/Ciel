# Ciel
Bot de música Ciel, desenvolvido em Node.js com `discord.js` v14 e `distube` v5.

## Requisitos
- **Node.js**: `>= 22.22.2` (recomendado para suporte completo ao `@distube/youtube` / `jsdom` v30; em versões anteriores do Node 22 o bot faz fallback automático para o `yt-dlp`)
- **FFmpeg**: instalado no sistema ou provido via `ffmpeg-static`
- **yt-dlp**: instalado no `PATH` ou baixado automaticamente pelo `@distube/yt-dlp`

## Configuração (`config/config.json`)
Preencha seus tokens e ajuste as opções conforme necessário:
- `prefix`: prefixo exibido no `/help` e presença
- `TOKEN`: token do bot no Discord
- `clientId`: ID da aplicação do bot
- `spyId` / `spySecret`: credenciais da API do Spotify (necessárias para o `/search`)
- `embedColor`: cor padrão dos embeds (padrão: `#eb1616`)
- `cooldownSeconds`: tempo de cooldown por servidor em segundos (padrão: `5`)
- `defaultVolume`: volume inicial da fila (padrão: `50`)
- `cookiesFile`: caminho para `cookies.json` (array JSON de cookies) ou `cookies.txt` (formato Netscape) do YouTube
- `youtubeStrategy`: `"auto"` (tenta `@distube/youtube` e faz fallback para `yt-dlp`), `"yt-dlp"` (sempre `yt-dlp`) ou `"ytdl"` (apenas `@distube/youtube`)
- `useCookiesFirst`: `false` (tenta sem cookies e usa cookies automaticamente se o YouTube exigir autenticação) ou `true` (sempre envia cookies primeiro — útil em VPS)
- `ytDlpPath`: caminho customizado para o executável `yt-dlp` (vazio = detecção automática)
- `debug`: `false` ou `true` para logs detalhados do DisTube e do extrator de YouTube
- `emoji`: ícones usados nas respostas

### Cookies do YouTube (contra bloqueios / "Sign in to confirm you're not a bot")
- Caso rode o bot em VPS/datacenter ou enfrente bloqueios do YouTube, exporte cookies de uma conta secundária em aba anônima (formato JSON ou Netscape `cookies.txt`) e aponte em `cookiesFile` no `config/config.json`.

## Inicializar localmente
```bash
npm install
npm start
```

## Inicializar com Dockerfile
```bash
docker build -t ciel .
docker run -d --name ciel ciel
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
