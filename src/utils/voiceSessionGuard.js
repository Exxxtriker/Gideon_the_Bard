/* eslint no-use-before-define: ["error", { "functions": false }] */
const { AudioPlayerStatus, VoiceConnectionStatus } = require('@discordjs/voice');

const VOICE_IDLE_TIMEOUT_MS = 3 * 60 * 1000;
const voiceListeners = new WeakMap();

function subscribeVoiceState(client, guildId, listener) {
    let entry = voiceListeners.get(client);
    if (!entry) {
        const guilds = new Map();
        const dispatch = (previous, current) => {
            guilds.get(current.guild.id)?.forEach((handler) => handler(previous, current));
        };
        entry = { guilds, dispatch };
        voiceListeners.set(client, entry);
        client.on('voiceStateUpdate', dispatch);
    }
    const { guilds, dispatch } = entry;
    if (!guilds.has(guildId)) guilds.set(guildId, new Set());
    const listeners = guilds.get(guildId);
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
        if (!listeners.size) guilds.delete(guildId);
        if (!guilds.size) {
            client.removeListener('voiceStateUpdate', dispatch);
            voiceListeners.delete(client);
        }
    };
}

function createVoiceSessionGuard({
    client, connection, player, voiceChannel, onLeave, onChannelChanged,
    timers = { setTimeout, clearTimeout },
}) {
    let channel = voiceChannel;
    let timeout = null;
    let disposed = false;

    function clearIdleTimeout() {
        if (timeout !== null) timers.clearTimeout(timeout);
        timeout = null;
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        clearIdleTimeout();
        unsubscribeVoiceState(); // eslint-disable-line no-use-before-define
        player.removeListener('stateChange', syncState);
        connection?.removeListener(VoiceConnectionStatus.Destroyed, onDestroyed);
    }

    function leave(reason) {
        if (disposed) return;
        dispose();
        Promise.resolve().then(() => onLeave(reason)).catch((error) => {
            console.error('Erro ao encerrar sessão de voz:', error);
        });
    }

    function syncState() {
        if (disposed) return;
        if (player.state.status === AudioPlayerStatus.Playing) {
            clearIdleTimeout();
        } else if (timeout === null) {
            timeout = timers.setTimeout(() => {
                timeout = null;
                if (player.state.status !== AudioPlayerStatus.Playing) leave('idle');
            }, VOICE_IDLE_TIMEOUT_MS);
            timeout.unref?.();
        }
    }

    function checkChannel() {
        if (channel?.members && !channel.members.some((member) => !member.user.bot)) leave('empty');
    }

    function onVoiceState(oldState, newState) {
        if (newState.id === client.user?.id) {
            if (!newState.channelId) {
                leave('disconnected');
                return;
            }
            if (newState.channel && newState.channel.id !== channel?.id) {
                const previous = channel;
                channel = newState.channel;
                onChannelChanged?.(channel, previous);
            }
        }
        if (oldState.channelId === channel?.id || newState.channelId === channel?.id) checkChannel();
    }

    function onDestroyed() {
        leave('disconnected');
    }

    const unsubscribeVoiceState = subscribeVoiceState(client, voiceChannel.guild.id, onVoiceState);
    player.on('stateChange', syncState);
    connection?.on(VoiceConnectionStatus.Destroyed, onDestroyed);
    syncState();
    queueMicrotask(checkChannel);

    return {
        dispose,
        syncState,
        clearIdleTimeout,
        get disposed() { return disposed; },
    };
}

module.exports = { createVoiceSessionGuard, VOICE_IDLE_TIMEOUT_MS };
