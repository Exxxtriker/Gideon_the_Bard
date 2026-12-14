const { randomUUID } = require('node:crypto');
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags,
    SeparatorBuilder, StringSelectMenuBuilder, TextDisplayBuilder, escapeMarkdown, parseEmoji,
} = require('discord.js');
const {
    HISTORY_EMOJI, enqueueSongs, guildQueues, getPlatformIcon, getQueueVoiceChannelId, getSongPlatform, prioritizeQueuedSong,
} = require('../commands/music/play');
const { guardComponentHandler } = require('../utils/componentHandler');

const PAGE_SIZE = 25;
const SELECT_ID = 'music_priority_select';
const PREVIOUS_ID = 'music_priority_previous';
const NEXT_ID = 'music_priority_next';
const CLOSE_ID = 'music_priority_close';
const CONTROL_IDS = new Set([SELECT_ID, PREVIOUS_ID, NEXT_ID, CLOSE_ID]);
const EXPECTED_ERRORS = new Set(['MUSIC_QUEUE_CHANGED', 'MUSIC_QUEUE_BUSY', 'MUSIC_TRACK_CURRENT', 'MUSIC_QUEUE_FULL']);
const songIds = new WeakMap();

function getQueuedSongId(song) {
    if (!songIds.has(song)) songIds.set(song, randomUUID());
    return songIds.get(song);
}

function songName(song, maxLength = 45) {
    return String(song?.title ?? song?.name ?? 'Balada desconhecida').replace(/\s+/g, ' ').slice(0, maxLength);
}

function createQueuePanel(history) {
    const title = history ? `## <:${HISTORY_EMOJI.name}:${HISTORY_EMOJI.id}> Historico` : '## 📜 Pergaminho das Baladas';
    return new ContainerBuilder()
        .setAccentColor(0x71385E)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(title))
        .addSeparatorComponents(new SeparatorBuilder());
}

function queueNotice(content, history) {
    const panel = createQueuePanel(history).addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
    return { components: [panel], allowedMentions: { parse: [] } };
}

function buildQueueMenu(queue, requestedPage = 0, notice = '', history = false) {
    const pending = history ? [...queue.playedHistory].reverse() : queue.songs.slice(1);
    const totalPages = Math.max(1, Math.ceil(pending.length / PAGE_SIZE));
    const page = Math.max(0, Math.min(totalPages - 1, requestedPage));
    const start = page * PAGE_SIZE;
    const tracks = pending.slice(start, start + PAGE_SIZE);
    const lines = tracks.map((song, index) => (
        `**${start + index + 1}.** ${getPlatformIcon(song)} ${escapeMarkdown(songName(song))}`
    ));
    const current = queue.songs[0];
    const panel = createQueuePanel(history);
    const empty = history ? '*Nenhuma faixa foi reproduzida nesta sessão.*' : '*Não há outras músicas aguardando.*';
    const list = lines.length ? lines.join('\n') : empty;
    const heading = history ? [] : [
        current ? `🎻 **Agora** · ${getPlatformIcon(current)} ${escapeMarkdown(songName(current, 90))}` : '🎻 **Agora** · Nenhuma faixa',
        '',
    ];
    panel.addTextDisplayComponents(new TextDisplayBuilder().setContent([...heading, list].join('\n')));
    panel.addSeparatorComponents(new SeparatorBuilder());
    const played = pending.length === 1 ? 'tocada' : 'tocadas';
    const qualifier = history ? played : 'na fila';
    const count = `${pending.length} ${pending.length === 1 ? 'faixa' : 'faixas'}`;
    panel.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Página ${page + 1}/${totalPages} · ${count} ${qualifier}`));
    if (notice) panel.addTextDisplayComponents(new TextDisplayBuilder().setContent(notice));
    if (tracks.length > 0) {
        const select = new StringSelectMenuBuilder()
            .setCustomId(SELECT_ID)
            .setPlaceholder(history ? 'Adicionar uma faixa ao fim da fila' : 'Escolha uma faixa para tocar agora')
            .addOptions(tracks.map((song, index) => ({
                label: `${start + index + 1}. ${songName(song, 90)}`.slice(0, 100),
                value: getQueuedSongId(song),
                description: `${getSongPlatform(song)} • ${song.formattedDuration ?? 'Duração desconhecida'}`.slice(0, 100),
                emoji: parseEmoji(getPlatformIcon(song)) ?? '🎵',
            })));
        panel.addActionRowComponents(new ActionRowBuilder().addComponents(select));
    }
    panel.addActionRowComponents(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(PREVIOUS_ID).setEmoji('◀️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === 0),
        new ButtonBuilder().setCustomId(NEXT_ID).setEmoji('▶️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === totalPages - 1),
        new ButtonBuilder().setCustomId(CLOSE_ID).setLabel('Fechar').setStyle(ButtonStyle.Secondary),
    ));
    return {
        page,
        data: {
            components: [panel], allowedMentions: { parse: [] },
        },
    };
}

async function openMusicQueue(interaction, mode = 'queue') {
    const history = mode === 'history';
    const label = history ? 'Historico' : 'Fila';
    const queue = guildQueues.get(interaction.guildId);
    if (!queue) throw new Error('Esta fila já foi encerrada.');
    let view = buildQueueMenu(queue, 0, '', history);
    const message = await interaction.followUp({ ...view.data, flags: [MessageFlags.Ephemeral, MessageFlags.IsComponentsV2] });
    const edit = (payload) => interaction.webhook.editMessage(message.id, payload);
    const collector = message.createMessageComponentCollector({
        time: 180_000,
        filter: (component) => component.user.id === interaction.user.id && CONTROL_IDS.has(component.customId),
    });
    let active = true;
    let controls = Promise.resolve();
    collector.on('collect', guardComponentHandler(async (component) => {
        if (!getQueueVoiceChannelId(queue) || component.member?.voice?.channelId !== getQueueVoiceChannelId(queue)) {
            await component.reply({ content: '⚠️ Entre no mesmo canal de voz do bot para escolher uma faixa.', flags: MessageFlags.Ephemeral });
            return;
        }
        await component.deferUpdate();
        const operation = controls.then(async () => {
            if (!active) return;
            if (guildQueues.get(interaction.guildId) !== queue) {
                collector.stop('closed');
                await edit(queueNotice(`Esta sessão foi encerrada. Abra **${label}** no painel atual.`, history));
                return;
            }
            if (component.customId === CLOSE_ID) {
                collector.stop('closed');
                await edit(queueNotice(history ? 'Historico fechado.' : 'Pergaminho fechado.', history));
                return;
            }
            if (component.customId === SELECT_ID) {
                const songs = history ? queue.playedHistory : queue.songs;
                const song = songs.find((item) => getQueuedSongId(item) === component.values[0]);
                try {
                    if (history) {
                        if (!song) throw Object.assign(new Error('A faixa saiu do Historico.'), { code: 'MUSIC_QUEUE_CHANGED' });
                        const replay = { ...song, user: component.user };
                        delete replay.remoteResolution;
                        delete replay.failedStreamSources;
                        delete replay.streamRecoveryAttempts;
                        await enqueueSongs(interaction.guild, queue.voiceChannel, [replay], { expectedQueue: queue });
                        view = buildQueueMenu(queue, view.page, `🎶 **${escapeMarkdown(songName(song, 120))}** voltou para a fila.`, history);
                        await edit(view.data);
                        return;
                    }
                    const playing = await prioritizeQueuedSong(interaction.guildId, song);
                    collector.stop('selected');
                    await edit(queueNotice(playing
                        ? `🎶 **${escapeMarkdown(songName(song, 120))}** recebeu prioridade. Depois dela, a fila segue na ordem anterior.`
                        : '⚠️ Essa faixa não pôde ser reproduzida. A fila continuou com as músicas restantes.'));
                    return;
                } catch (error) {
                    if (!EXPECTED_ERRORS.has(error.code)) throw error;
                    view = buildQueueMenu(queue, view.page, `⚠️ ${error.message}`, history);
                    await edit(view.data);
                    return;
                }
            }
            const direction = component.customId === NEXT_ID ? 1 : -1;
            view = buildQueueMenu(queue, view.page + direction, '', history);
            await edit(view.data);
        });
        controls = operation.catch(() => {});
        await operation;
    }, 'Erro ao escolher música da fila:'));
    collector.on('end', (_, reason) => {
        active = false;
        if (reason === 'selected' || reason === 'closed') return;
        controls.then(() => edit(queueNotice(`A seleção expirou. Abra **${label}** novamente para escolher uma faixa.`, history))).catch((error) => {
            if (![10008, 10062].includes(Number(error.code))) console.error('Erro ao encerrar seleção da fila:', error);
        });
    });
}

module.exports = { buildQueueMenu, getQueuedSongId, openMusicQueue };
