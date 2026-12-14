const {
    advanceCustomQueue,
    adjustQueuePlayback,
    getQueueVoiceChannelId,
    guildQueues,
    playerMessages,
    prefetchNextSong,
    stopCustomQueue,
    toggleQueuePause,
    toggleQueueAutoplay,
    updateMessage,
} = require('../commands/music/play');
const { openMusicQueue } = require('./musicQueueMenu');

const EXPECTED_INTERACTION_ERRORS = new Set([10008, 10062, 40060]);
const MUSIC_BUTTONS = new Set([
    'music_prev',
    'music_pause',
    'music_skip',
    'music_stop',
    'music_loop',
    'music_shuffle',
    'music_queue',
    'music_history',
    'music_autoplay',
    'music_seek_back',
    'music_seek_forward',
    'music_volume_down',
    'music_volume_up',
]);

async function handleMusicInteraction(interaction) {
    if (!interaction.isButton() || !MUSIC_BUTTONS.has(interaction.customId)) return;
    if (!interaction.inGuild()) return;

    const { guildId } = interaction;
    const queue = guildQueues.get(guildId);
    const panelId = playerMessages.get(guildId)?.id;

    if (!queue || !panelId || panelId !== interaction.message?.id) {
        await interaction.reply({ content: '❌ Não há nenhuma música tocando no momento!', flags: 64 });
        return;
    }

    const voiceChannelId = getQueueVoiceChannelId(queue);
    const memberChannelId = interaction.member?.voice?.channelId;
    if (!memberChannelId || memberChannelId !== voiceChannelId) {
        await interaction.reply({
            content: '⚠️ Entre no mesmo canal de voz do bot para usar estes controles.',
            flags: 64,
        });
        return;
    }

    await interaction.deferUpdate();

    try {
        switch (interaction.customId) {
        case 'music_pause':
            await toggleQueuePause(guildId, queue);
            await updateMessage(guildId);
            break;

        case 'music_skip':
            await advanceCustomQueue(guildId);
            await updateMessage(guildId);
            break;

        case 'music_prev':
            if (!await advanceCustomQueue(guildId, 'previous')) throw new Error('Não há música anterior.');
            await updateMessage(guildId);
            break;

        case 'music_stop':
            await stopCustomQueue(guildId);
            break;

        case 'music_loop':
            {
                const modes = ['off', 'song', 'queue'];
                queue.loop = modes[(modes.indexOf(queue.loop) + 1) % modes.length];
            }
            await updateMessage(guildId);
            break;

        case 'music_shuffle':
            if (queue.starting || queue.transitioning) throw new Error('A fila está trocando de faixa. Tente em instantes.');
            for (let index = queue.songs.length - 1; index > 1; index -= 1) {
                const selected = 1 + Math.floor(Math.random() * index);
                [queue.songs[index], queue.songs[selected]] = [queue.songs[selected], queue.songs[index]];
            }
            prefetchNextSong(queue);
            await updateMessage(guildId);
            break;

        case 'music_queue':
            await openMusicQueue(interaction);
            break;
        case 'music_history':
            await openMusicQueue(interaction, 'history');
            break;
        case 'music_autoplay':
            await toggleQueueAutoplay(guildId, queue);
            await updateMessage(guildId);
            break;
        case 'music_seek_back':
        case 'music_seek_forward':
            await adjustQueuePlayback(queue, { seekMs: interaction.customId === 'music_seek_back' ? -10_000 : 10_000 });
            break;
        case 'music_volume_down':
        case 'music_volume_up':
            await adjustQueuePlayback(queue, { volumeSteps: interaction.customId === 'music_volume_down' ? -1 : 1 });
            await updateMessage(guildId);
            break;

        default:
            break;
        }
    } catch (error) {
        if (EXPECTED_INTERACTION_ERRORS.has(Number(error?.code))) return;
        console.error('Erro ao controlar player de música:', error);
        await interaction.followUp({ content: `❌ ${error.message || 'Não foi possível executar o controle.'}`, flags: 64 });
    }
}

module.exports = async (interaction) => {
    try {
        await handleMusicInteraction(interaction);
    } catch (error) {
        if (!EXPECTED_INTERACTION_ERRORS.has(Number(error?.code))) throw error;
    }
};
