const { ChannelType, Events, Status } = require('discord.js');
const {
    addInteraction, checkEmblems, xpDayKey, XP_VOICE_INTERVAL_MINUTES,
} = require('./profileManager');

const VOICE_INTERVAL_MS = XP_VOICE_INTERVAL_MINUTES * 60_000;
const CHECK_INTERVAL_MS = 30_000;
const AWARD_CONCURRENCY = 12;

function isEligible(state) {
    const { channelId, guild, member } = state;
    return channelId && member && !member.user.bot && !state.deaf
        && channelId !== guild.afkChannelId && state.channel?.type === ChannelType.GuildVoice;
}

function trackVoiceXp(client) {
    const sessions = new Map();
    let timer;
    let pending;
    let stopped = false;

    function refreshGuild(guild, now, day = xpDayKey()) {
        if (!guild.available || client.ws.shards.get(guild.shardId)?.status !== Status.Ready) {
            sessions.delete(guild.id);
            return;
        }
        const channels = new Map();
        for (const state of guild.voiceStates.cache.values()) {
            if (isEligible(state)) {
                const members = channels.get(state.channelId) || [];
                members.push(state.member.user);
                channels.set(state.channelId, members);
            }
        }
        const previous = sessions.get(guild.id);
        const eligible = new Map();
        for (const members of channels.values()) {
            if (members.length >= 2) {
                for (const user of members) {
                    const existing = previous?.get(user.id);
                    const session = existing?.day === day ? existing : { day, nextAwardAt: now + VOICE_INTERVAL_MS };
                    session.user = user;
                    eligible.set(user.id, session);
                }
            }
        }
        if (eligible.size) sessions.set(guild.id, eligible);
        else sessions.delete(guild.id);
    }

    function onVoiceState(oldState, newState) {
        if (oldState.channelId !== newState.channelId || oldState.deaf !== newState.deaf) {
            refreshGuild(newState.guild, performance.now());
        }
    }

    function onGuildUnavailable(guild) {
        sessions.delete(guild.id);
    }

    function onShardDisconnect(_event, shardId) {
        for (const guildId of sessions.keys()) {
            if (client.guilds.cache.get(guildId)?.shardId === shardId) sessions.delete(guildId);
        }
    }

    async function award(guildId, session, day) {
        try {
            const { id, username } = session.user;
            const profile = await addInteraction(id, username, 'voice');
            if (profile) await checkEmblems(profile);
            else if (profile === null) {
                const current = sessions.get(guildId)?.get(id);
                if (current) current.cappedDay = day;
            }
        } catch (error) {
            console.error('Erro ao atualizar XP de voz:', error);
        }
    }

    async function checkVoice() {
        const now = performance.now();
        const day = xpDayKey();
        const due = [];
        for (const guild of client.guilds.cache.values()) {
            refreshGuild(guild, now, day);
            for (const session of sessions.get(guild.id)?.values() || []) {
                if (now >= session.nextAwardAt && session.cappedDay !== day) {
                    session.nextAwardAt = Math.max(session.nextAwardAt + VOICE_INTERVAL_MS, now + CHECK_INTERVAL_MS);
                    due.push({ guildId: guild.id, session });
                }
            }
        }

        for (let offset = 0; offset < due.length && !stopped; offset += AWARD_CONCURRENCY) {
            const batch = due.slice(offset, offset + AWARD_CONCURRENCY);
            await Promise.all(batch.map(({ guildId, session }) => award(guildId, session, day))); // eslint-disable-line no-await-in-loop
        }
    }

    function tick() {
        if (pending || stopped || !client.isReady()) return;
        pending = checkVoice()
            .catch((error) => console.error('Erro ao verificar sessões para XP de voz:', error))
            .finally(() => { pending = undefined; });
    }

    function start() {
        tick();
        timer = setInterval(tick, CHECK_INTERVAL_MS);
        timer.unref();
    }

    client.once(Events.ClientReady, start);
    client.on(Events.VoiceStateUpdate, onVoiceState);
    client.on(Events.GuildUnavailable, onGuildUnavailable);
    client.on(Events.GuildDelete, onGuildUnavailable);
    client.on(Events.ShardDisconnect, onShardDisconnect);

    return async () => {
        stopped = true;
        clearInterval(timer);
        client.off(Events.ClientReady, start);
        client.off(Events.VoiceStateUpdate, onVoiceState);
        client.off(Events.GuildUnavailable, onGuildUnavailable);
        client.off(Events.GuildDelete, onGuildUnavailable);
        client.off(Events.ShardDisconnect, onShardDisconnect);
        sessions.clear();
        await pending;
    };
}

module.exports = { trackVoiceXp };
