const Profile = require('../models/profile');
const { calculateRank, xpDayKey } = require('./profileManager');

const MIGRATION_ID = 'global-profiles-v1';
const BATCH_SIZE = 250;
const TIME_FIELDS = ['commandAt', 'messageAt', 'diceAt', 'voiceAt'];

function nonNegativeInt(value) {
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function newest(first, second) {
    return second && (!first || second > first) ? second : first;
}

function mergeLegacyProfile(group, legacy, today) {
    const level = Math.max(1, nonNegativeInt(legacy.level));
    const totalXp = (level - 1) * level * 50 + nonNegativeInt(legacy.xp);
    group.totalXp += totalXp;
    group.money += nonNegativeInt(legacy.money);
    group.points += nonNegativeInt(legacy.points);
    for (const emblem of legacy.emblems || []) group.emblems.add(emblem);
    for (const reward of legacy.rewards || []) group.rewards.add(reward);
    if (!group.favorite || totalXp > group.favorite.totalXp
        || (totalXp === group.favorite.totalXp && legacy.updatedAt > group.favorite.updatedAt)) {
        group.favorite = { totalXp, updatedAt: legacy.updatedAt, customizations: legacy.customizations };
    }
    if (!group.username || (legacy.lastInteraction && legacy.lastInteraction >= (group.lastInteraction || 0))) {
        group.username = legacy.username || group.username;
    }
    group.lastDaily = newest(group.lastDaily, legacy.lastDaily);
    group.lastInteraction = newest(group.lastInteraction, legacy.lastInteraction);
    group.updatedAt = newest(group.updatedAt, legacy.updatedAt);
    if (legacy.createdAt && (!group.createdAt || legacy.createdAt < group.createdAt)) {
        group.createdAt = legacy.createdAt;
    }
    const activity = legacy.xpActivity || {};
    for (const field of TIME_FIELDS) {
        if (activity[field]) group.xpActivity[field] = newest(group.xpActivity[field], activity[field]);
    }
    if (activity.voiceDay === today) {
        group.xpActivity.voiceDay = today;
        group.xpActivity.voiceMinutes = Math.min(60, (group.xpActivity.voiceMinutes || 0) + nonNegativeInt(activity.voiceMinutes));
    }
}

function createGroup(userId) {
    return {
        userId, totalXp: 0, money: 0, points: 0, emblems: new Set(), rewards: new Set(), xpActivity: {},
    };
}

function finishProfile(group, now) {
    const level = Math.floor((1 + Math.sqrt(1 + group.totalXp / 12.5)) / 2);
    return {
        userId: group.userId,
        username: group.username || 'Aventureiro',
        money: group.money,
        points: group.points,
        level,
        xp: group.totalXp - (level - 1) * level * 50,
        rank: calculateRank(level),
        emblems: [...group.emblems],
        rewards: [...group.rewards],
        customizations: group.favorite?.customizations || {},
        lastDaily: group.lastDaily || null,
        lastInteraction: group.lastInteraction || null,
        xpActivity: group.xpActivity,
        createdAt: group.createdAt || now,
        updatedAt: group.updatedAt || now,
    };
}

async function migrationBatch(operations) {
    if (!operations.length) return;
    try {
        await Profile.collection.bulkWrite(operations, { ordered: false });
    } catch (error) {
        if (!error.writeErrors?.length || error.writeErrors.some((writeError) => writeError.code !== 11000)) throw error;
        const users = operations.map(({ updateOne }) => updateOne.filter.userId);
        if (await Profile.collection.countDocuments({ userId: { $in: users } }) !== users.length) throw error;
    }
}

async function migrateGlobalProfiles(connection) {
    await Profile.init();
    const migrations = connection.db.collection('gideonmigrations');
    if (await migrations.findOne({ _id: MIGRATION_ID })) return;
    const cursor = connection.db.collection('profiles')
        .find({ userId: { $type: 'string', $ne: '' } }, {
            projection: {
                userId: 1,
                username: 1,
                level: 1,
                xp: 1,
                points: 1,
                money: 1,
                emblems: 1,
                rewards: 1,
                customizations: 1,
                xpActivity: 1,
                lastDaily: 1,
                lastInteraction: 1,
                createdAt: 1,
                updatedAt: 1,
            },
        })
        .sort({ userId: 1, _id: 1 })
        .allowDiskUse();
    const now = new Date();
    const today = xpDayKey(now);
    const operations = [];
    const queueProfile = (group) => operations.push({
        updateOne: {
            filter: { userId: group.userId },
            update: { $setOnInsert: finishProfile(group, now) },
            upsert: true,
        },
    });
    let current;
    try {
        for await (const legacy of cursor) {
            if (current?.userId !== legacy.userId) {
                if (current) queueProfile(current);
                if (operations.length >= BATCH_SIZE) await migrationBatch(operations.splice(0)); // eslint-disable-line no-await-in-loop
                current = createGroup(legacy.userId);
            }
            mergeLegacyProfile(current, legacy, today);
        }
    } finally {
        await cursor.close();
    }
    if (current) queueProfile(current);
    await migrationBatch(operations);
    await migrations.updateOne({ _id: MIGRATION_ID }, { $setOnInsert: { completedAt: now } }, { upsert: true });
}

module.exports = { migrateGlobalProfiles };
