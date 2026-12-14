# O melhor bot para sua mesa de RPG

## Gideon the Bard

```text
┏┓• ┓        ┏┳┓┓     ┓      ┓
┃┓┓┏┫┏┓┏┓┏┓   ┃ ┣┓┏┓  ┣┓┏┓┏┓┏┫
┗┛┗┗┻┗ ┗┛┛┗   ┻ ┛┗┗   ┗┛┗┻┛ ┗┻
```

Gideon é um bot multitarefa para Discord criado para acompanhar campanhas de RPG. Ele reúne música, Soundpad, rolagem de dados, documentos de campanha, agenda de mesas e perfis com progressão compartilhada entre servidores.

## Recursos principais

- Música e playlists de YouTube, Spotify e SoundCloud em uma fila por servidor.
- Player interativo com pausa, troca de faixa, saltos de 10 segundos, repetição, volume, embaralhamento e Autoplay.
- Encerramento manual do soundpad com desconexão e remoção automática do painel.
- Soundboard organizado por categorias para SoundEffects, músicas e trilhas locais.
- Origem do áudio exibida no soundpad; uploads são agrupados em **Outros**.
- Rolagem segura de dados e cálculo automático de expressões solitárias no chat.
- XP e Renome por atividade, progressão de nível e moedas pela recompensa diária.
- Perfil, XP, Renome, saldo e resgate diário compartilhados entre servidores. O estoque do mercador é local.
- Mercador com estoque diário aleatório de 1 a 6 unidades por oferta e servidor.
- Documentos de campanha ilustrados em PNG com papel envelhecido e fundo transparente.
- Agendamento de sessões com convites por DM e painel privado de presença para o mestre.
- Carrossel para navegar pelo manual do bot.
- Registro de erros em `logs/log.txt`, com ocultação dos valores conhecidos das credenciais.
- Status personalizado rotativo e painel medieval no terminal.

## Comandos

### Música e áudio

| Comando | Função |
| --- | --- |
| `/play` | Busca pelo nome no YouTube ou adiciona faixas e listas por link de YouTube, Spotify ou SoundCloud. |
| `/soundpad` | Abre o catálogo de áudios locais por categoria, com trilha e efeitos simultâneos e volumes independentes. |
| `/uploadaudio` | Adiciona um MP3, OGG ou WAV de até 25 MiB ao soundpad. Restrito aos donos do bot. |
| `/ytmp3` | Baixa áudios de até 2 horas e 250 MiB do YouTube. Restrito aos donos do bot. |
| `/audiosize` | Mostra o espaço utilizado pelo catálogo local. |

`/play` e `/soundpad` são mutuamente exclusivos em cada servidor. O bot encerra a sessão de áudio e fecha o painel após **3 minutos sem reprodução** ou quando o canal de voz fica sem usuários humanos.

#### Limites do `/play`

| Origem | Quantidade |
| --- | --- |
| Fila do servidor | **Até 1.000 faixas**, incluindo a atual. Se a lista não couber no espaço livre, o pedido é recusado. |
| Busca pelo nome ou link de vídeo individual do YouTube | **1 faixa** por pedido. |
| Playlist do YouTube | Até **6 páginas** por padrão, cerca de **600 faixas** quando o YouTube retorna 100 por página. O total depende do que o plugin consegue carregar. [Configuração do Lavalink](https://lavalink.dev/configuration/config/file) |
| Mix do YouTube | Até **50 faixas**. Se um Mix personalizado (RDMM) falhar, o Gideon tenta o Mix padrão para o mesmo vídeo. Se apenas o vídeo carregar, ele entra na fila com um aviso no Discord. |
| Playlist do Spotify | O LavaSrc está configurado para **até 10 páginas**, dentro do limite de **1.000 faixas** da fila. Listas e APIs podem retornar menos. A consulta pública alternativa pode ficar nas primeiras **100 faixas** quando o token de consulta não está disponível. [LavaSrc 4.8.3](https://github.com/topi314/LavaSrc/blob/4.8.3/README.md#configuration) |
| Playlist ou set do SoundCloud | Adiciona as faixas retornadas pelo Lavalink, dentro do espaço livre na fila. |

O histórico de **Anterior** guarda até **100 faixas**. O `/play` usa Lavalink 4 com Kazagumo e Shoukaku. A busca por nome compara o título e o artista e tenta o YouTube Music se a busca inicial falhar ou retornar vazia. Links do Spotify usam metadados para procurar uma gravação equivalente no YouTube. Se uma faixa individual do SoundCloud falhar, o bot tenta encontrar no YouTube uma versão com o mesmo título e artista.

O Gideon pode preparar a próxima faixa antes da transição. Após uma queda do Lavalink, o bot tenta retomar a fila perto do ponto da interrupção quando o serviço volta. Pausas manuais são respeitadas.

O `/play` identifica automaticamente vídeos, playlists e Mixes do YouTube:

- **Vídeo com tempo marcado.** Toca apenas aquele vídeo a partir do ponto indicado, mesmo se o link contiver `list`. Em `/play query:https://youtu.be/GrJmWLtVCVc?t=90`, o tempo inicial é **1min30s**. Aceita também `t=1m30s`, `start=90`, `#t=90` e `t=0`.
- **Playlist.** Use `/playlist?list=...` ou um link de vídeo com `list` sem tempo marcado. As faixas retornadas entram em ordem.
- **Mix.** Um link com `list=RD...` sem tempo marcado adiciona as recomendações retornadas pelo YouTube, até o limite de 50 faixas.

Aceita os formatos `youtu.be`, `/watch`, Shorts, `/live`, `/embed` e links do YouTube Music.

O **Salão das Canções** mostra a faixa atual e o estado da fila. O volume vai de **0% a 150%** em passos de 10 pontos. Os botões **−10s** e **+10s** funcionam em faixas que permitem navegar no áudio. O **Autoplay** começa desligado e, quando ativado, busca uma música relacionada ao fim da fila.

O botão **Historico** mostra até **100 faixas tocadas** na sessão atual, da mais recente à mais antiga. Selecione uma para adicioná-la ao fim da fila.

No botão **Fila**, abra o **Pergaminho das Baladas** e selecione uma faixa para tocar imediatamente. A faixa interrompida vai para o histórico e as demais mantêm a ordem. Com a repetição de uma faixa ativa, a prioridade toca uma vez antes de seguir a fila.

### RPG, perfil e economia

| Comando | Função |
| --- | --- |
| `/roll` | Rola dados ou calcula uma expressão matemática. |
| Expressão no chat | Detecta rolagens, descrições e expressões inline, como `1d20+7 ataque` ou `Ataque [d20] e dano [2d6]`. |
| `/perfil` | Exibe a ficha em imagem, com progresso de XP, moedas, Renome e botões de conquistas e personalização. |
| `/daily` | Recebe a recompensa diária em um intervalo global de 24 horas. |
| `/pagar` | Transfere moedas do saldo global para outro jogador do servidor. |
| `/mercador` | Abre as ofertas de relíquias, elixires de XP e tomos de Renome. |

Os botões do perfil e o painel de personalização expiram após um minuto sem uso. Abra a personalização pelo botão **Personalizar** da ficha.

O mercador renova seu estoque à **00:00 no horário de Brasília**. Cada oferta recebe de **1 a 6 unidades** naquele servidor e fica indisponível quando todas forem compradas.

Na primeira inicialização com perfis globais, o Gideon soma XP, Renome e saldos dos perfis antigos, reúne emblemas e relíquias e conserva a aparência do perfil mais avançado. Os registros antigos ficam preservados.

### Documentos de campanha

Use `/documentos` e escolha um formato em `tipo`. O formulário abre com os campos próprios do documento.

| Formato | O que você pode preencher |
| --- | --- |
| **Pergaminho** | Destinatário e mensagem, com título e assinatura opcionais. |
| **Cartaz de procurado** | Nome da pessoa, motivo de até **120 caracteres** e recompensa opcional. Sai em uma única folha. |
| **Diário** | Autor e relato da sessão, com título e data opcionais. |

A opção `imagem` aceita PNG, JPG ou WebP de até **4 MiB e 10 megapixels**. Use `privado` para receber o resultado visível só para você.
Os documentos saem em PNG com papel envelhecido e fundo externo transparente. Pergaminhos e diários aceitam até **2.000 caracteres** e podem ocupar até seis páginas.

### Agenda de mesas

Use `/marcar` no servidor para informar o nome da mesa, o sistema e o início. Preencha a data e a hora no formato **DD/MM/AAAA HH:mm**, no horário de Brasília. Selecione de **1 a 10 jogadores** do servidor. O banner é opcional e aceita PNG, JPG ou WebP de até **4 MiB e 10 megapixels**.

- **Jogador** — recebe em DM o cartão da sessão com os botões **Vou participar** e **Não vou**. O cartão destaca a resposta escolhida, que pode ser alterada até o início da sessão.
- **Mestre** — recebe em DM um painel com a lista de presença, o total de confirmações e as falhas de entrega. O painel muda a cada resposta e tem o botão **Atualizar lista**.

Nos dois cartões, o banner, as informações da sessão e os botões ficam juntos. O Discord exibe o horário no fuso de quem lê. As confirmações ficam salvas no MongoDB e continuam disponíveis após reiniciar o bot.
Se a DM do mestre estiver indisponível, o Gideon avisa no comando e interrompe o envio dos convites.

### Motor de dados do Gideon

O `/roll` e a detecção no chat compartilham o mesmo interpretador de expressões. Os sorteios usam `crypto.randomInt`. O texto da descrição deve vir separado da expressão por um espaço.

| Expressão | Função |
| --- | --- |
| `1d20+7 ataque` | Dado, modificador e descrição. |
| `(2d6+3)*2` | Operações com prioridade e parênteses; aceita também `x`, `×` e `÷`. |
| `2d20kh1` / `2d20kl1` | Mantém o maior / menor resultado: vantagem e desvantagem. |
| `4d6k3` / `4d6kh3` | Mantém os três maiores dados. |
| `4d6kl2` | Mantém os dois menores dados. |
| `4d6d1` / `4d6dl1` / `4d6dh1` | Descarta o menor / menor / maior dado. |
| `6#4d6kh3` | Avalia a rolagem seis vezes. |
| `d6!` / `d6!5` | Explode no valor máximo / a partir de 5. As explosões geram dados adicionais. |
| `4d6ns` | Desativa a ordenação da exibição; o padrão é do maior para o menor. |
| `4d6++2` / `4d6--2` | Modifica cada dado individualmente. |
| `10d6 >> 4` / `10d6 << 3` | Conta os valores maiores ou iguais a 4 / menores ou iguais a 3. |
| `1d20+7 >= 15` | Compara o resultado. Aceita `<`, `<=`, `>`, `>=`, `=` e `==` no final da expressão. |
| `4dF` | Fate/Fudge: quatro dados com valores −1, 0 e +1. |
| `B5` / `G5` / `W5` | Burning Wheel: cinco d6, contando sucessos nos limiares 4 / 3 / 2. Aceita `!`. |
| `2d6daro` / `3d6taro` / `4d6aro` | Dados iniciais iguais geram dados adicionais enquanto o valor se repete. |
| `4d20c19` | Destaca a faixa crítica a partir de 19. Não combina com manter/descartar. |
| `Ataque [d20+7] e dano [2d6+3]` | Avalia várias expressões inline em uma única resposta. |
| `1d20+50%` / `85+50%` | Soma 50% ao subtotal. |

Os dados descartados aparecem riscados; mínimos, máximos e a faixa crítica recebem destaque. Conversas comuns, números soltos e exemplos dentro de código não ativam o bot. Expressões explícitas inválidas no `/roll` recebem uma explicação.

Limites por mensagem: **20 resultados**, **1.000 sorteios no total**, até **100 dados por termo** e **100.000 faces por dado**. Expressões possuem até 500 caracteres e 32 níveis de aninhamento. As explosões e o ARO compartilham o mesmo orçamento de sorteios e não podem criar ciclos infinitos. Quando necessário, a resposta resume os detalhes para caber no Discord sem perder os totais.

### Utilidades e administração

| Comando | Função |
| --- | --- |
| `/help` | Abre o manual completo do Gideon por categorias. |
| `/ping` | Verifica se o bot está respondendo. |
| `/clear` | Apaga mensagens recentes. Requer **Gerenciar Mensagens**. |
| `/emoji` | Lista, envia ou apaga emojis da aplicação; restrito ao dono do bot. |

## Requisitos

- [Node.js](https://nodejs.org/) 22.12 ou superior.
- Uma aplicação configurada no [Discord Developer Portal](https://discord.com/developers/applications).
- MongoDB Atlas ou uma instalação MongoDB com suporte a transações. `/pagar` e as compras no mercador usam transações, que exigem um replica set ou um cluster fragmentado. [Documentação do MongoDB](https://www.mongodb.com/docs/manual/core/transactions/)
- Credenciais da API do Spotify são recomendadas para playlists e metadados completos.

No Developer Portal, habilite o intent **Message Content** para permitir a detecção automática de expressões de dados no chat. Na instalação do app, mantenha os escopos `bot` e `applications.commands`.

## Instalação

```powershell
# Entre na pasta do projeto
cd Bot

# Instale as dependências travadas no package-lock.json
npm ci

# Depois de configurar o .env, publique os slash commands globais
npm run deploy:commands

# Inicie o Gideon
npm start
```

Ao conectar ao Discord, o Gideon sincroniza os comandos globais com o código local e remove registros antigos por servidor. Para publicar os comandos globais manualmente, use `npm run deploy:commands`.

No Windows, dê dois cliques em **Iniciar Gideon.vbs** para rodar o bot sem janela de terminal. O inicializador e `npm start` compartilham a proteção contra duas instâncias na mesma pasta. Se o processo do bot falhar, o supervisor tenta reiniciá-lo com intervalos crescentes. Consulte `logs/log.txt` para erros do bot e `logs/inicializador.txt` para a saída de erro do inicializador sem terminal.

### Serviço de música

Ao abrir o Gideon, o bot procura um Lavalink em `127.0.0.1:2333`. Se necessário, inicia o Docker Desktop e sobe o Lavalink e o `yt-cipher` pelo Compose. Use o [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) em modo de contêineres Linux. Ao encerrar o Gideon, ele para os serviços que iniciou. Uma instância já em execução é reutilizada.

Para administrar os serviços manualmente na raiz do bot:

```powershell
npm run lavalink:up
docker compose logs -f lavalink
npm run lavalink:down
```

A porta `2333` é publicada só em `127.0.0.1`. O serviço `yt-cipher` fica na rede interna do Compose e resolve as assinaturas de vídeos públicos do YouTube.

Quando o Docker estiver indisponível, o Gideon usa a opção portátil se o Java 21, o `Lavalink.jar` e o `yt-cipher.exe` estiverem preparados em `.runtime-tmp/lavalink`. Use `GIDEON_LAVALINK_LOCAL=false` para confiar apenas no Docker, ou `GIDEON_LAVALINK_AUTOSTART=false` para gerenciar o servidor manualmente.

## Configuração

Crie um arquivo `.env` na raiz do projeto:

```dotenv
TOKEN=token_do_bot
CLIENT_ID=id_da_aplicacao
MONGO_URI=mongodb+srv://usuario:senha@cluster/banco

# Obrigatórias para o Docker Compose
LAVALINK_PASSWORD=senha_do_lavalink
YOUTUBE_CIPHER_PASSWORD=senha_interna_do_yt_cipher

# Opcionais
APPLICATION_ID=id_da_aplicacao
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
CUSTOM_DNS=true
```

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `TOKEN` | Sim | Token de autenticação do bot. |
| `CLIENT_ID` | Sim | ID da aplicação usado para publicar os comandos. |
| `MONGO_URI` | Sim | String de conexão do MongoDB. |
| `APPLICATION_ID` | Não | ID usado pelo gerenciador de emojis; usa a aplicação conectada como alternativa. |
| `SPOTIFY_CLIENT_ID` | Não | Client ID da API oficial do Spotify. |
| `SPOTIFY_CLIENT_SECRET` | Não | Client secret da API oficial do Spotify. |
| `LAVALINK_URL` | Não | Padrão `http://127.0.0.1:2333`. Para um serviço remoto, use HTTPS e configure uma senha própria. |
| `LAVALINK_PASSWORD` | No Compose | Senha do serviço de música, compartilhada entre o bot e o Lavalink. |
| `YOUTUBE_CIPHER_PASSWORD` | No Compose | Senha interna compartilhada entre Lavalink e yt-cipher. Use um valor diferente de `LAVALINK_PASSWORD`. |
| `CUSTOM_DNS` | Não | `true` força DNS público; `false` desativa o fallback de DNS do MongoDB. |
| `NO_COLOR` | Não | Desativa as cores ANSI do painel do terminal. |

Mantenha o `.env` e os cookies do navegador fora do Git. O `.gitignore` já cobre o `.env` e os arquivos `*cookies*.txt`.

## Reprodução do YouTube

Por padrão, o bot reproduz o YouTube sem login. Para vincular uma conta adulta que já consegue assistir aos vídeos restritos, execute `npm run lavalink:oauth` com o runtime portátil preparado. Abra a página de ativação indicada e autorize pelo código exibido. O comando salva `YOUTUBE_OAUTH_REFRESH_TOKEN` e ativa `YOUTUBE_OAUTH_ENABLED` no `.env`. Reinicie o serviço de áudio para usar a conta. No Docker, rode `npm run lavalink:up` para recriar o serviço com a configuração atualizada.

Use uma conta separada da sua conta principal. O plugin alerta para limites de uso e possível suspensão da conta. Para desativar a autenticação, defina `YOUTUBE_OAUTH_ENABLED=false` no `.env` e reinicie o serviço de áudio.

O `/ytmp3` usa o executável `src/commands/commands-audios/yt-dlp.exe`, o Node.js em execução e o FFmpeg instalado pelas dependências do projeto. Se o Windows bloquear o executável, abra suas propriedades e marque **Desbloquear**.

## Scripts de desenvolvimento

| Script | Função |
| --- | --- |
| `npm start` | Inicia o bot com supervisão e proteção contra duas instâncias na mesma pasta. |
| `npm run dev` | Inicia com reinicialização automática pelo Nodemon. |
| `npm run lavalink:up` | Sobe o Lavalink e o yt-cipher pelo Docker Compose. |
| `npm run lavalink:down` | Encerra os serviços do Compose. |
| `npm run lavalink:local` | Inicia o runtime portátil de áudio no Windows. |
| `npm run lavalink:oauth` | Vincula uma conta ao YouTube pelo código de autorização. |
| `npm run deploy:commands` | Publica a lista atual de slash commands globais. |
| `npm run validate` | Valida carregamento, nomes duplicados e estrutura dos comandos. |
| `npm run lint` | Executa o ESLint no projeto. |

Antes de enviar alterações ao Git:

```powershell
npm run validate
npm run lint
```

## Diagnóstico

- Erros de execução são gravados em `logs/log.txt`.
- Segredos conhecidos são substituídos por `[SEGREDO_REMOVIDO]` antes da gravação.
- Se o MongoDB retornar `querySrv ECONNREFUSED`, o bot tenta novamente com DNS público, exceto quando `CUSTOM_DNS=false`.
- Falhas HTTP 5xx, de rede ou do Gateway durante o login no Discord são repetidas automaticamente.
- Se uma transmissão falhar após começar, o player pode fazer uma tentativa de retomar aquela faixa antes de seguir a fila.
- O Lavalink está configurado para manter o registro do corpo das requisições desligado. No modo portátil, os logs de serviço ficam em `logs/lavalink.txt` e `logs/yt-cipher.txt`.

## Estrutura resumida

```text
Bot/
├── app.js                       # Inicialização, MongoDB e handlers globais
├── config.js                    # Validação das credenciais principais
├── slashBuilder.js              # Publicação dos slash commands
├── scripts/                     # Supervisão, execução do Lavalink e validação dos comandos
├── logs/                        # Registro local de erros
└── src/
    ├── commands/                # Comandos de RPG, áudio e música
    │   └── economia/            # Daily, transferências e mercador
    ├── events/                  # Eventos do Discord
    ├── handlers/                # Botões, carrosséis e sessões
    ├── models/                  # Modelos MongoDB
    └── utils/                   # Catálogo, DNS, logs e perfis
```

## Licença

© 2025 Exxxtriker. O código do Gideon é licenciado sob a [GNU GPL versão 3](LICENSE) (`GPL-3.0-only`).
