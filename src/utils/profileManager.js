const Profile = require('../models/profile');

const XP_SOURCES = {
    command: { xp: 1, points: 2, cooldownMs: 15_000 },
    message: { xp: 2, points: 2, cooldownMs: 60_000 },
    dice: { xp: 3, points: 2, cooldownMs: 45_000 },
    voice: { xp: 6, points: 0 },
};
const EMBLEM_RULES = [
    {
        points: 50, level: 0, emblem: '<:d4:1412780743117246615> Novato',
    },
    {
        points: 250, level: 5, emblem: '<:d6:1412780753904996435> Interativo',
    },
    {
        points: 1000, level: 10, emblem: '<:d8:1412780768740114543> Herói',
    },
    {
        points: 3000, level: 20, emblem: '<:d10:1412780786675089478> Mestre',
    },
    {
        points: 7000, level: 35, emblem: '<:d12:1412780918837477387> Lendário',
    },
    {
        points: 15000, level: 50, emblem: '<:d20:1412780936055230567> Ancião',
    },
    {
        points: 30000, level: 70, emblem: '<:rpggoldshield:1412780636032209009> Imortal',
    },
    {
        points: 50000, level: 90, emblem: '<:rpgbigsword:1412780685571129374> Deus',
    },
    {
        points: 90000, level: 100, emblem: '<:rpgwarhammer:1412780570290815046> Eterno',
    },
];

const XP_VOICE_INTERVAL_MINUTES = 5;
const XP_VOICE_DAILY_MINUTES = 60;
const progressUpdateQueues = new Map();
const sourceCooldowns = new Map();
const saoPauloDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' });

function xpDayKey(date = new Date()) {
    return saoPauloDay.format(date);
}

function rememberCooldown(key, until) {
    sourceCooldowns.delete(key);
    sourceCooldowns.set(key, until);
    if (sourceCooldowns.size > 10_000) sourceCooldowns.delete(sourceCooldowns.keys().next().value);
}

function getFeaturedEmblem(profile) {
    const owned = profile.emblems || [];
    const selected = profile.customizations?.featuredEmblem;
    if (selected && owned.includes(selected)) return selected;
    return [...EMBLEM_RULES].reverse().find(({ emblem }) => owned.includes(emblem))?.emblem || owned.at(-1);
}

function calculateRank(level) {
    if (level >= 90) return 'Ancião';
    if (level >= 70) return 'Lendário';
    if (level >= 50) return 'Mestre';
    if (level >= 30) return 'Herói';
    if (level >= 10) return 'Aventureiro';
    return 'Novato';
}

async function updateProgress(userId, username, source) {
    const identity = { userId };
    const now = new Date();
    const awardRenown = () => Profile.findOneAndUpdate(
        identity,
        {
            $inc: { points: 2 },
            $set: { username, lastInteraction: now },
            $setOnInsert: identity,
        },
        { new: true, upsert: true, setDefaultsOnInsert: true },
    ).select('userId level points emblems');
    if (source === 'renown') return awardRenown();

    const rule = XP_SOURCES[source];
    const cooldownKey = [userId, source].join(':');
    if (rule.cooldownMs && sourceCooldowns.get(cooldownKey) > now.getTime()) return awardRenown();

    const findProgress = () => Profile.findOne(identity).select('level xp xpActivity');
    for (let attempt = 0; attempt < 4; attempt += 1) {
        let profile = await findProgress(); // eslint-disable-line no-await-in-loop
        if (!profile) {
            try {
                await Profile.updateOne( // eslint-disable-line no-await-in-loop
                    identity,
                    { $setOnInsert: { ...identity, username } },
                    { upsert: true, setDefaultsOnInsert: true },
                );
            } catch (error) {
                if (error.code !== 11000) throw error;
            }
            profile = await findProgress(); // eslint-disable-line no-await-in-loop
            if (!profile) return null;
        }

        const changes = { username, lastInteraction: now };
        if (source === 'voice') {
            const day = xpDayKey(now);
            const minutes = profile.xpActivity?.voiceDay === day ? profile.xpActivity.voiceMinutes || 0 : 0;
            if (minutes >= XP_VOICE_DAILY_MINUTES) return null;
            const recentAward = profile.xpActivity?.voiceAt;
            if (recentAward && now - recentAward < XP_VOICE_INTERVAL_MINUTES * 60_000 - 15_000) return undefined;
            changes['xpActivity.voiceAt'] = now;
            changes['xpActivity.voiceDay'] = day;
            changes['xpActivity.voiceMinutes'] = minutes + XP_VOICE_INTERVAL_MINUTES;
        } else {
            const timestampField = `${source}At`;
            const lastAward = profile.xpActivity?.[timestampField];
            const availableAt = Number(lastAward) + rule.cooldownMs;
            if (lastAward && availableAt > now.getTime()) {
                rememberCooldown(cooldownKey, availableAt);
                return awardRenown();
            }
            changes[`xpActivity.${timestampField}`] = now;
        }

        let { level, xp } = profile;
        xp += rule.xp;
        while (xp >= level * 100) {
            xp -= level * 100;
            level += 1;
        }
        Object.assign(changes, { level, xp });
        if (level !== profile.level) changes.rank = calculateRank(level);

        const updated = await Profile.findOneAndUpdate( // eslint-disable-line no-await-in-loop
            { _id: profile.id, level: profile.level, xp: profile.xp },
            { $set: changes, $inc: { points: rule.points } },
            { new: true },
        ).select('userId level points emblems');
        if (updated) {
            if (rule.cooldownMs) rememberCooldown(cooldownKey, now.getTime() + rule.cooldownMs);
            return updated;
        }
    }
    throw new Error('O perfil mudou durante a atualização de XP.');
}

async function withProfileLock(userId, operation) {
    const previous = progressUpdateQueues.get(userId) ?? Promise.resolve();
    const update = previous.catch(() => {}).then(operation);
    progressUpdateQueues.set(userId, update);
    try {
        return await update;
    } finally {
        if (progressUpdateQueues.get(userId) === update) progressUpdateQueues.delete(userId);
    }
}

async function addInteraction(userId, username, source = 'command') {
    return withProfileLock(userId, () => updateProgress(userId, username, source));
}

// Verifica emblemas e desbloqueia recompensas
async function checkEmblems(profile) {
    const newEmblems = [];
    const newRewards = [];

    const existingEmblems = new Set(profile.emblems ?? []);

    for (const rule of EMBLEM_RULES) {
        if (
            profile.points >= rule.points
            && profile.level >= rule.level
            && !existingEmblems.has(rule.emblem)
        ) {
            // O predicado e o $addToSet impedem notificações duplicadas entre interações ou processos.
            const result = await Profile.updateOne( // eslint-disable-line no-await-in-loop
                { userId: profile.userId, emblems: { $ne: rule.emblem } },
                { $addToSet: { emblems: rule.emblem } },
            );
            if (result.modifiedCount === 1) newEmblems.push(rule.emblem);
        }
    }

    return { newEmblems, newRewards };
}

async function getProfile(userId) {
    return Profile.findOne({ userId });
}

module.exports = {
    addInteraction,
    EMBLEM_RULES,
    getFeaturedEmblem,
    calculateRank,
    checkEmblems,
    getProfile,
    withProfileLock,
    xpDayKey,
    XP_VOICE_INTERVAL_MINUTES,
};
