const { EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const {
    buildCarouselControls,
    registerCarousel,
} = require('../../handlers/carouselInteractionHandler');
const { isBotOwner } = require('../../utils/botOwners');

const OWNER_AUDIO_HELP = [
    '`/uploadaudio` — Envia um áudio; restrito aos donos do bot.',
    '`/ytmp3` — Salva um áudio do YouTube; restrito aos donos do bot.',
].join('\n');

const HELP_PAGES = [
    {
        id: 'inicio',
        title: '🏰 Guia de Gideon',
        description: [
            'Gideon reúne música, trilhas, efeitos sonoros e rolagens de dados para campanhas de RPG.',
            '',
            '**Progressão automática**',
            'Ganhe XP rolando dados, conversando, usando o bot e participando de calls elegíveis.',
            'Perfil, moedas e progresso acompanham você entre servidores. O estoque do mercador é local.',
            '',
            '**Como navegar**',
            'Use `◀️` e `▶️` para folhear este guia.',
            '',
            '`/help` — Abre novamente este manual.',
        ].join('\n'),
    },
    {
        id: 'perfil',
        title: '🛡️ Perfil e economia',
        description: [
            '`/perfil` — Exibe sua ficha, nível, progresso de XP, moedas e Renome.',
            'Use **Personalizar** no /perfil para alterar cor, título, lema, brasão e emblema em destaque. Expira após 1 minuto sem uso.',
            '`/daily` — Resgata a recompensa diária de moedas.',
            '`/pagar` — Transfere moedas para outro jogador.',
            '`/mercador` — Abre as ofertas de relíquias, elixires de XP e tomos de Renome.',
            '',
            'Cada oferta recebe **1 a 6 unidades por servidor**.',
            'O mercador renova o estoque à **00:00**, no horário de Brasília.',
        ].join('\n'),
    },
    {
        id: 'agenda',
        title: '📅 Agenda de mesas',
        description: [
            '/marcar — Agenda uma sessão e convida até **10 jogadores** por DM.',
            'Informe o nome, o sistema e o início em **DD/MM/AAAA HH:mm** (Brasília). O banner é opcional.',
            'Os jogadores podem confirmar ou recusar até o início da sessão.',
            'O mestre recebe um painel privado com as respostas e os convites que não foram entregues.',
        ].join('\n'),
    },
    {
        id: 'aventura',
        title: '⚔️ Masmorra de Gideon',
        description: [
            '/dungeon — Jogue solo ou convide até dois amigos. Cada pessoa escolhe Guerreiro, Clérigo ou Mago.',
            'No piso 5, o jogo sorteia um entre cinco chefes. A dificuldade aumenta conforme o tamanho do grupo.',
            'Provocar, Cura Restauradora e Explosão Arcana têm recarga contada nos turnos do próprio herói.',
            'Inimigos anunciam seus golpes especiais antes de atacar. Interrompa o preparo ou defenda os alvos indicados.',
            'Drops que sobrarem são vendidos ao vencer o combate. O valor depende da raridade e é pago na vitória da aventura.',
            'Certos saques épicos e lendários viram emblemas do perfil. Repetidos são convertidos em moedas.',
            'Cada piso sorteia um de três eventos. Vote na rota segura ou arrisque uma das duas alternativas.',
            'Nos descansos, quem iniciou a aventura escolhe os bônus e o mercador pode aparecer.',
            'Escolha alvos e use Atacar, Mirar, Interromper, Proteger ou as habilidades de classe. Inimigos têm PV e traços sorteados.',
            'Vitória: 350 moedas e 40 / 65 / 100 de Renome por participante em Normal, Média e Difícil. Outros finais encerram sem prêmio.',
        ].join('\n'),
    },
    {
        id: 'documentos',
        title: '📜 Documentos de campanha',
        description: [
            '`/documentos` — Cria um pergaminho, um cartaz de procurado ou uma entrada de diário em PNG.',
            'Escolha o formato, anexe uma imagem se quiser e preencha o nome e o texto no formulário.',
            'No cartaz, selecione **usuario** para usar o avatar do Discord e preencher o nome, que pode ser editado.',
            'Use a opção **privado** para preparar material visível apenas a você.',
        ].join('\n'),
    },
    {
        id: 'musica',
        title: '🎶 Música e áudios',
        description: [
            '`/play` — Toca músicas e playlists de YouTube, Spotify e SoundCloud.',
            'Vídeo com `t=90` ou `t=1m30s`: toca só o vídeo em **1min30s**, mesmo com `list` no link.',
            'Sem tempo marcado, links com `list` carregam a playlist ou até **50 faixas** de um Mix.',
            '`/soundpad` — Reproduz trilhas e efeitos simultâneos, com volume próprio para cada camada.',
            '',
            'Os players possuem fila, pausa, pular, voltar e loop.',
            'No **Pergaminho** do /play, navegue pela fila e escolha uma faixa para tocar agora.',
            'As outras músicas mantêm a ordem; a faixa interrompida fica no histórico.',
            'Use **Historico** para consultar as últimas 100 faixas tocadas na sessão e adicioná-las de volta ao fim da fila.',
            'Também controlam volume e encerramento automático.',
            '',
            '`/play` e `/soundpad` são exclusivos.',
            'Quando um está ativo no servidor, o outro fica bloqueado.',
        ].join('\n'),
    },
    {
        id: 'dados',
        title: '🎲 Dados • Rolagens de Gideon',
        description: [
            'Funciona no `/roll` e diretamente no chat.',
            '`1d20+7 ataque` — Dado com modificador e descrição.',
            '`(2d6+3)*2` — Operações e parênteses.',
            '`2d20kh1` / `2d20kl1` — Vantagem / desvantagem.',
            '`4d6kh3` ou `4d6d1` — Mantém os 3 maiores / descarta o menor.',
            '`4d6kl2`, `4d6dh1`, `4d6dl1` — Mantém menores ou descarta maiores/menores.',
            '`6#4d6kh3` — Repete para gerar atributos.',
            '`Ataque [d20+7] e dano [2d6+3]` — Várias rolagens na mensagem.',
            '`1d20+50%` / `85+50%` — Porcentagens do Gideon.',
            '',
            'Descartes aparecem ~~riscados~~. Use `ns` para manter a ordem dos sorteios.',
        ].join('\n'),
    },
    {
        id: 'dados-avancados',
        title: '🎲 Dados • Sistemas e modificadores',
        description: [
            '`d6!` / `d6!5` — Explode no máximo / a partir de 5.',
            '`4d6++2` / `4d6--2` — Soma/subtrai 2 em cada dado.',
            '`10d6 >> 4` / `10d6 << 3` — Conta valores ≥ 4 / ≤ 3.',
            '`1d20+7 >= 15` — Compara o total; retorna SUCESSO ou FALHA.',
            'Comparações: `<`, `<=`, `>`, `>=`, `=`, `==`, sempre no final.',
            '`4dF` — Dados Fate: −1, 0 e +1.',
            '`B5`, `G5`, `W5` — Burning Wheel: sucessos a partir de 4, 3 e 2.',
            '`B5!` — Burning Wheel com explosões.',
            '`2d6daro`, `3d6taro`, `4d6aro` — Dados iguais podem gerar novos sorteios.',
            '`4d20c19` — Destaca valores a partir de 19; não combina com keep/drop.',
            '`4d6ns` — Mostra a ordem original dos dados.',
            '',
            'Limites: **100 dados por termo, 20 resultados e 1.000 sorteios por mensagem**, incluindo explosões.',
            'Detalhes longos são resumidos, mantendo os totais.',
        ].join('\n'),
    },
    {
        id: 'utilidades',
        title: '🎲 Dados e administração',
        description: [
            '`/roll` — Rola dados ou calcula expressões matemáticas.',
            '`1d20+7`, `1d20+50%` ou `10x10+78` no chat — Detecta e resolve automaticamente.',
            '`/ping` — Mostra se Gideon está respondendo.',
            '`/clear` — Limpa mensagens; exige Gerenciar Mensagens.',
            '`/audiosize` — Informa o espaço ocupado pelos áudios.',
            '`/emoji` — Gerencia emojis; disponível somente ao dono do bot.',
        ].join('\n'),
    },
];

function getHelpPages(userId) {
    if (!isBotOwner(userId)) return HELP_PAGES;
    return HELP_PAGES.map((page) => (page.id === 'utilidades'
        ? { ...page, description: `${page.description}\n${OWNER_AUDIO_HELP}` }
        : page));
}

function createHelpEmbed(position, pages = HELP_PAGES) {
    const page = pages[position];
    return new EmbedBuilder()
        .setColor(0x8B1E2D)
        .setAuthor({ name: '📜 MANUAL DO AVENTUREIRO' })
        .setTitle(page.title)
        .setDescription(page.description)
        .setFooter({ text: `${position + 1}/${pages.length} • /help` });
}

function createHelpPayload(position, pages = HELP_PAGES) {
    return {
        embeds: [createHelpEmbed(position, pages)],
        components: [buildCarouselControls(position, pages.length)],
    };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('Mostra todas as funções e comandos de Gideon.')
        .addStringOption((option) => option
            .setName('categoria')
            .setDescription('Abre o manual diretamente em uma categoria.')
            .addChoices(...HELP_PAGES.map((page) => ({
                name: page.title,
                value: page.id,
            }))))
        .setDMPermission(false),

    async execute(interaction) {
        const pages = getHelpPages(interaction.user.id);
        const category = interaction.options.getString('categoria');
        const selected = pages.findIndex((page) => page.id === category);
        const position = selected >= 0 ? selected : 0;
        const render = (nextPosition) => createHelpPayload(nextPosition, pages);

        await interaction.reply(render(position));
        await registerCarousel(interaction, {
            position,
            total: pages.length,
            render,
        });
        return undefined;
    },

    HELP_PAGES,
    createHelpEmbed,
    createHelpPayload,
    getHelpPages,
};
