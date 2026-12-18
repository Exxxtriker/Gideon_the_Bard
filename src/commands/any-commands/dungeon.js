const { setTimeout: delay } = require('node:timers/promises');
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, InteractionContextType,
    MessageFlags, SectionBuilder, SeparatorBuilder, SlashCommandBuilder, StringSelectMenuBuilder,
    TextDisplayBuilder, ThumbnailBuilder, parseEmoji,
} = require('discord.js');
const mongoose = require('mongoose');
const Profile = require('../../models/profile');
const { guardComponentHandler } = require('../../utils/componentHandler');
const {
    ADVENTURE_ITEMS, BOSS_RELICS, CAMP_GOODS, CLASSES, DUNGEON_FLOORS, REWARD, REST_HEAL, REVIVAL_COST, SALE_PRICES,
    applyCampPurchase, canUseItem, chooseBoon,
    chooseClass, completeRevival, confirmTravelEvent, createAdventure, declineRevival, expireRevival,
    currentTurn, getAllyTarget, getApprovedRevivalTarget, getCampPurchase, getEnemyTarget, getPlayerTarget, getRevivalShare, getTravelChoice,
    playEnemyTurn, playTurn, refuseRevivalShare, roundPressure, selectTarget,
    specialCooldown, techniqueCooldown, voteTravelEvent,
} = require('../../utils/adventureGame');

const { addInteraction } = require('../../utils/profileManager');

const RESERVED = new Set();
const sessions = new Map();
let shuttingDown = false;

function stopAdventures() {
    shuttingDown = true;
    return Promise.all([...sessions.values()].map((session) => {
        session.collector.stop('shutdown');
        return session.done;
    }));
}

const ACTIVE_STATES = new Set(['lobby', 'combat', 'event', 'loot']);
const STAGE_ACTIONS = new Set(['buy', 'event_vote']);
const PREFIX = 'adventure';
const INVENTORY_ID = `${PREFIX}:inventory`;
const ALLOWED_MENTIONS = { parse: [] };

function itemRarities(hero, key, item) {
    const drops = hero.drops.filter(({ id }) => id === key);
    const rarities = drops.map(({ rarity }) => rarity);
    if (hero.inventory[key] > drops.length) rarities.push(item.rarity);
    return [...new Set(rarities)].join('/');
}

function inventoryButton() {
    return new ButtonBuilder().setCustomId(INVENTORY_ID).setLabel('Inventário').setEmoji({ id: '1583561765894095028' })
        .setStyle(ButtonStyle.Secondary);
}

function controls(game, revision) {
    if (!ACTIVE_STATES.has(game.state)) return [];
    const id = (action) => [PREFIX, revision, action].join(':');
    if (game.state === 'event') {
        const options = game.travelEvent.choices.map(({ id: value, label }) => ({ value, label }));
        const event = game.travelEvent;
        const choice = getTravelChoice(game);
        let buttons;
        if (event.revival) {
            const share = getRevivalShare(game);
            buttons = choice?.targetId ? game.players.filter(({ hp }) => hp > 0).map(({ id: heroId, username }) => {
                const approved = event.approvals.has(heroId);
                const label = approved ? `${username} · Confirmado` : `${username} · Aceitar ${share} moedas`;
                return new ButtonBuilder().setCustomId(`${PREFIX}:${event.approvalRound}:revival_accept:${heroId}`)
                    .setLabel(label).setStyle(approved ? ButtonStyle.Success : ButtonStyle.Primary)
                    .setDisabled(approved);
            }) : [];
            const decline = choice?.targetId
                ? new ButtonBuilder().setCustomId(`${PREFIX}:${event.approvalRound}:revival_refuse`)
                    .setLabel('Recusar minha parte').setStyle(ButtonStyle.Danger)
                : new ButtonBuilder().setCustomId(id('event_decline')).setLabel('Seguir sem reviver').setStyle(ButtonStyle.Secondary);
            buttons.push(decline);
        } else {
            buttons = [new ButtonBuilder().setCustomId(id('event_confirm')).setLabel('Líder · Confirmar votação')
                .setStyle(ButtonStyle.Primary)
                .setDisabled(!choice)];
        }
        return [
            new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId(`${PREFIX}:${game.stage}:event_vote`).setPlaceholder('Votar em uma opção').addOptions(options)),
            new ActionRowBuilder().addComponents(...buttons, inventoryButton()),
        ];
    }
    if (game.state === 'lobby' || game.state === 'loot') {
        const lobby = game.state === 'lobby';
        const options = lobby
            ? Object.entries(CLASSES).map(([value, job]) => ({
                value,
                label: job.name,
                description: `${job.hp} PV · ${job.skill}`,
                emoji: parseEmoji(job.icon),
            }))
            : game.boons.map((boon) => ({ value: boon.id, label: boon.name, description: boon.description }));
        const rows = [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(id(lobby ? 'class' : 'boon'))
            .setPlaceholder(lobby ? 'Escolha sua classe' : 'Líder · Escolher bônus e descer')
            .addOptions(options))];
        if (!lobby && game.merchant) {
            const offers = Object.entries(CAMP_GOODS).map(([value, item]) => ({
                value,
                label: `${item.name} · ${item.price} moedas`,
                description: item.description,
                emoji: parseEmoji(item.emoji),
            }));
            rows.unshift(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId(`${PREFIX}:${game.stage}:buy`)
                .setPlaceholder('Mercador viajante · Comprar item')
                .addOptions(offers)));
        }
        return [...rows, new ActionRowBuilder().addComponents(inventoryButton())];
    }
    const turn = currentTurn(game);
    if (turn?.side !== 'player') return [new ActionRowBuilder().addComponents(inventoryButton())];

    const hero = turn.actor;
    const makeButton = (action, label, style, emojiId) => new ButtonBuilder()
        .setCustomId(id(action)).setLabel(label).setStyle(style)
        .setEmoji({ id: emojiId });
    const rows = [];
    const enemies = game.enemies.filter((enemy) => enemy.hp > 0);
    if (enemies.length > 1) {
        const target = getPlayerTarget(game, hero);
        const options = enemies.map((enemy) => ({
            value: String(enemy.index),
            label: enemy.name,
            description: `${enemy.hp}/${enemy.maxHp} PV · ${enemy.trait.name}`,
            emoji: parseEmoji(enemy.icon),
            default: enemy === target,
        }));
        rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(id('target_enemy')).setPlaceholder('Alvo do ataque').addOptions(options)));
    }
    const allies = game.players.filter((ally) => ally.hp > 0);
    const supportTarget = getAllyTarget(game, hero);
    const { skill, skillEmoji, technique } = CLASSES[hero.classId];
    const remaining = techniqueCooldown(hero);
    const turns = remaining === 1 ? 'turno' : 'turnos';
    const techniqueLabel = remaining ? `${technique.name} · ${remaining} ${turns}` : technique.name;
    const noInjury = hero.classId === 'cleric' && supportTarget.hp === supportTarget.maxHp;
    if (allies.length > 1) {
        const options = allies.map((ally) => ({
            value: ally.id,
            label: ally.username,
            description: `${CLASSES[ally.classId].name} · ${ally.hp}/${ally.maxHp} PV`,
            emoji: parseEmoji(CLASSES[ally.classId].icon),
            default: ally === supportTarget,
        }));
        rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(id('target_ally')).setPlaceholder('Alvo de proteção, cura ou poção').addOptions(options)));
    }
    const usable = Object.entries(ADVENTURE_ITEMS).filter(([key]) => canUseItem(game, hero, key));
    if (usable.length) {
        const options = usable.map(([value, item]) => ({
            value,
            label: `${item.name} ×${hero.inventory[value]}`,
            description: `${itemRarities(hero, value, item)} · ${item.description}`.slice(0, 100),
            emoji: parseEmoji(item.emoji),
        }));
        rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(id('item')).setPlaceholder('Usar item da bolsa · gasta o turno').addOptions(options)));
    }
    rows.push(
        new ActionRowBuilder().addComponents(
            makeButton('attack', 'Atacar', ButtonStyle.Primary, '1583561752929501325'),
            makeButton('skill', skill, ButtonStyle.Success, skillEmoji).setDisabled(hero.skillUsed),
            makeButton('technique', techniqueLabel, ButtonStyle.Primary, technique.emoji).setDisabled(Boolean(remaining) || noInjury),
            makeButton('guard', 'Defender', ButtonStyle.Secondary, '1583561755383300198'),
        ),
        new ActionRowBuilder().addComponents(
            makeButton('aim', 'Mirar', ButtonStyle.Secondary, '1583561757903818764').setDisabled(hero.aiming),
            makeButton('interrupt', 'Interromper', ButtonStyle.Secondary, '1583561760328392704').setDisabled(hero.interruptUsed),
            makeButton('protect', 'Proteger', ButtonStyle.Secondary, '1583561762815352923').setDisabled(supportTarget === hero),
            inventoryButton(),
            makeButton('flee', 'Fugir com o grupo', ButtonStyle.Danger, '1583561768460886106'),
        ),
    );
    return rows;
}

const PRESENTATION = {
    lobby: { title: 'Convocação', color: 0x83609e, icon: '<:rpgwarhammer:1412780570290815046>' },
    loot: { title: 'Descanso e bônus', color: 0x4c8164, icon: '<a:ferreiro:1412780714801365053>' },
    victory: { title: 'Vitória', color: 0xc49a47, icon: '🏆' },
    defeat: { title: 'Grupo derrotado', color: 0xa84451, icon: '💀' },
    fled: { title: 'Retirada', color: 0x795e53, icon: '🚪' },
    expired: { title: 'Aventura encerrada', color: 0x625e71, icon: '⌛' },
};

function meter(hp, maxHp, width) {
    const filled = hp > 0 ? Math.ceil((hp / maxHp) * width) : 0;
    return '▰'.repeat(filled) + '▱'.repeat(width - filled);
}

function specialAudience(game, enemy) {
    if (enemy.pendingSpecial.scope === 'all') return 'o grupo inteiro';
    const target = getEnemyTarget(game, enemy);
    if (enemy.pendingSpecial.scope === 'pair' && game.players.some((hero) => hero.hp > 0 && hero !== target)) {
        return `<@${target.id}> e mais um herói`;
    }
    return `<@${target.id}>`;
}

function statusText(game, rewardPaid) {
    switch (game.state) {
    case 'lobby':
        return ['Escolha sua classe. A aventura começa quando todos estiverem prontos.'];
    case 'combat': {
        const turn = currentTurn(game);
        const active = turn.actor;
        if (turn.side === 'enemy') {
            return [
                `### ${active.icon} ${active.name}`,
                active.pendingSpecial
                    ? `⚠️ **${active.pendingSpecial.name}** prestes a atingir ${specialAudience(game, active)}.`
                    : `**Turno inimigo** · Alvo <@${getEnemyTarget(game, active).id}>`,
            ];
        }
        const target = getPlayerTarget(game, active);
        return [
            `**Turno de <@${active.id}>**`,
            `Alvo · ${target.icon} **${target.name}** · ${target.hp}/${target.maxHp} PV`,
        ];
    }
    case 'event': {
        const {
            votes, choices, description, approvalDeadline,
        } = game.travelEvent;
        const survivors = game.players.filter(({ hp }) => hp > 0);
        const living = survivors.length;
        const pendingTarget = getTravelChoice(game)?.targetId;
        const pending = pendingTarget ? survivors.filter(({ id }) => !game.travelEvent.approvals.has(id)) : [];
        const guidance = game.travelEvent.revival
            ? 'Cada herói de pé tem 30 segundos para aceitar. Uma recusa cancela o ritual.'
            : 'O líder pode confirmar os votos já registrados.';
        const cost = game.travelEvent.revival
            ? `**Rateio** · ${getRevivalShare(game)} moedas por herói de pé.` : null;
        const secondsLeft = Math.max(0, Math.ceil((approvalDeadline - Date.now()) / 1_000));
        const countdown = approvalDeadline ? `**Tempo restante** · **${secondsLeft}s**` : null;
        const waiting = pending.length ? `**Falta aceitar** · ${pending.map(({ id }) => `<@${id}>`).join(', ')}` : null;
        const balanceNotice = game.travelEvent.revival ? game.revivalBalanceNotice : null;
        return [description, cost, countdown, balanceNotice, ...choices.map(({ id, label, detail }) => {
            const tally = [...votes.values()].filter((choice) => choice === id).length;
            return `**${label}** · ${detail}\n-# ${tally} voto(s)`;
        }), `-# ${votes.size}/${living} votaram · ${guidance}`,
        pendingTarget ? `**Indicado para o ritual** · <@${pendingTarget}> · **${living - pending.length}/${living} aceites**` : null, waiting];
    }
    case 'loot':
        return [
            game.travelResult,
            game.travelEvent?.revival ? game.revivalBalanceNotice : null,
            `<a:ferreiro:1412780714801365053> Descanso entre pisos · Até **${REST_HEAL} PV** já recuperados.`,
            `**Próximo piso** · ${DUNGEON_FLOORS[game.stage + 1].name}`,
            `<@${game.leaderId}> escolhe o bônus e abre a passagem.`,
        ];
    case 'victory':
        return [rewardPaid
            ? `**${REWARD} moedas** e **${game.difficulty.renown} de Renome** para cada aventureiro.`
            : 'O chefe caiu. Houve uma falha ao registrar as moedas.'];
    case 'fled':
    case 'defeat':
        return ['Nenhuma moeda foi concedida.'];
    default:
        return ['O tempo de espera acabou. Nenhuma moeda foi concedida.'];
    }
}

function partyText(game) {
    const turn = currentTurn(game);
    return game.players.map((hero) => {
        const job = CLASSES[hero.classId];
        if (!job) return `<@${hero.id}> · ⏳ Escolhendo classe`;
        const active = turn?.side === 'player' && turn.actor === hero ? ' **◀ Em turno**' : '';
        const leader = hero.id === game.leaderId ? ' · Líder' : '';
        const name = `${job.icon} <@${hero.id}> · ${job.name}${leader}${active}`;
        const health = hero.hp > 0
            ? `\`${meter(hero.hp, hero.maxHp, 6)}\` ${hero.hp}/${hero.maxHp} PV` : '💀 Caído';
        const items = [
            hero.rune && 'Runa', hero.ward && 'Talismã', hero.aiming && 'Mirando', hero.guarding && 'Protegido',
            hero.counterReady && 'Contra-ataque pronto',
            hero.cursed > 0 && 'Amaldiçoado', hero.exposed > 0 && 'Exposto', hero.poison > 0 && 'Envenenado',
        ].filter(Boolean);
        const inventory = Object.entries(ADVENTURE_ITEMS).filter(([key]) => hero.inventory[key])
            .map(([key, item]) => `${item.emoji} ${item.name} (${itemRarities(hero, key, item)}) ×${hero.inventory[key]}`);
        const summary = inventory.join(' · ') || 'Vazia';
        const bag = summary.length > 170 ? `${inventory.length} tipos · Ver inventário` : summary;
        return `${name}\n-# ${[health, ...items].join(' · ')}\n-# 🎒 Bolsa · ${bag}`;
    });
}

function addText(card, lines) {
    card.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
}

function inventoryView(hero) {
    const card = new ContainerBuilder().setAccentColor(0xb68a47);
    addText(card, ['## 🎒 Inventário da aventura']);
    const inventory = Object.entries(ADVENTURE_ITEMS).filter(([key]) => hero.inventory[key]);
    if (inventory.length) {
        const lines = inventory.map(([key, item]) => (
            `${item.emoji} **${item.name} ×${hero.inventory[key]}** · ${itemRarities(hero, key, item)}\n-# ${item.description}`
        ));
        addText(card, lines);
    } else addText(card, ['Sua bolsa está vazia.']);
    card.addSeparatorComponents(new SeparatorBuilder());
    const details = [];
    if (hero.lootCoins) details.push(`**${hero.lootCoins} moedas** reservadas para a vitória.`);
    for (const { emblem } of hero.emblemDrops) details.push(`🏅 ${emblem} · reservado para a vitória.`);
    details.push('-# No seu turno, use o menu **Usar item da bolsa** no painel da aventura.');
    addText(card, details);
    return {
        flags: [MessageFlags.Ephemeral, MessageFlags.IsComponentsV2],
        components: [card],
        allowedMentions: ALLOWED_MENTIONS,
    };
}

function addPortrait(card, lines, icon, description) {
    const emoji = parseEmoji(icon);
    if (!emoji?.id) {
        addText(card, lines);
        return;
    }

    const extension = emoji.animated ? 'gif' : 'webp';
    const thumbnail = new ThumbnailBuilder()
        .setURL(`https://cdn.discordapp.com/emojis/${emoji.id}.${extension}?size=128`)
        .setDescription(description);
    card.addSectionComponents(new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')))
        .setThumbnailAccessory(thumbnail));
}

function encounterText(game) {
    const enemies = game.enemies.map((enemy) => {
        const hp = enemy.hp > 0 ? `${enemy.hp}/${enemy.maxHp} PV · ${enemy.trait.name} · Alvo <@${getEnemyTarget(game, enemy).id}>` : 'Derrotado';
        const conditions = [];
        if (enemy.hp > 0 && enemy.tauntedBy && getEnemyTarget(game, enemy).id === enemy.tauntedBy) conditions.push('Provocado');
        if (enemy.hp > 0 && enemy.weakened) conditions.push('Enfraquecido');
        if (enemy.hp > 0 && enemy.opening) conditions.push('⚔️ Guarda aberta');
        if (enemy.hp > 0 && enemy.enraged) conditions.push('🔥 Enfurecido');
        if (enemy.hp > 0 && enemy.shield) conditions.push(`${enemy.shield} de escudo`);
        const recharge = specialCooldown(enemy);
        if (enemy.hp > 0 && !enemy.pendingSpecial && recharge) conditions.push(`Recarga ${recharge}/${enemy.lastSpecialCooldown}`);
        const warning = conditions.length ? ` · ${conditions.join(' · ')}` : '';
        const pending = enemy.hp > 0 && enemy.pendingSpecial
            ? `\n⚠️ Preparando **${enemy.pendingSpecial.name}** · ${specialAudience(game, enemy)}` : '';
        return `${enemy.icon} **${enemy.name}**\n-# ${hp}${warning}${pending}`;
    });
    const order = game.initiative.filter(({ actor }) => actor.hp > 0).map(({ side, actor }) => (
        side === 'player' ? `<@${actor.id}>` : actor.icon
    ));
    return ['### Inimigos', ...enemies, `-# Iniciativa · ${order.join(' → ')}`];
}

function view(game, revision, rewardPaid) {
    const floor = DUNGEON_FLOORS[game.stage];
    const floorTitle = floor && `Piso ${game.stage + 1}/${DUNGEON_FLOORS.length} · ${floor.name}`;
    let appearance = PRESENTATION[game.state];
    if (game.state === 'combat') {
        appearance = { title: floorTitle, color: floor.color, icon: floor.icon };
    } else if (game.state === 'event') {
        const { title, icon } = game.travelEvent;
        appearance = { title, icon, color: 0x9165a4 };
    }
    const card = new ContainerBuilder().setAccentColor(appearance.color);
    const heading = ['-# ◇ MASMORRA DE GIDEON ◇', `## ${appearance.icon} ${appearance.title}`];
    heading.push(`-# Dificuldade ${game.difficulty.name}`);
    if (game.state === 'lobby') {
        const ready = game.players.filter(({ classId }) => classId).length;
        heading.push(`-# ${ready}/${game.players.length} prontos · ${DUNGEON_FLOORS.length} pisos · Chefe no último piso`);
    } else if (floor) {
        heading.push(`-# ${game.state === 'combat' ? floor.atmosphere : floorTitle}`);
        const clearedFloor = ['event', 'loot', 'victory'].includes(game.state)
            && !(game.state === 'event' && game.travelEvent.beforeBoss);
        const cleared = game.stage + Number(clearedFloor);
        const progress = DUNGEON_FLOORS.map((_, index) => (index < cleared ? '◆' : '◇'));
        if (game.state === 'combat' || (game.state === 'event' && !clearedFloor)) progress[game.stage] = '◈';
        heading.push(`-# Pisos · ${progress.join(' · ')} · ${cleared}/${DUNGEON_FLOORS.length} superados`);
    }
    const turn = currentTurn(game);
    const body = statusText(game, rewardPaid);
    const job = CLASSES[turn?.side === 'player' ? turn.actor.classId : game.players[0].classId];
    if (turn) {
        const pressure = roundPressure(game);
        const modifier = pressure ? ` · Pressão inimiga +${pressure} de dano` : '';
        heading.push(`-# Rodada ${game.round}${modifier}`);
    }
    if (turn?.side === 'enemy') addPortrait(card, [...heading, ...body], turn.actor.icon, turn.actor.name);
    else if (job) addPortrait(card, [...heading, ...body], job.icon, job.name);
    else addText(card, [...heading, ...body]);
    if (turn) {
        card.addSeparatorComponents(new SeparatorBuilder());
        addText(card, encounterText(game));
    }
    if (game.state === 'loot' && game.merchant) {
        card.addSeparatorComponents(new SeparatorBuilder());
        addText(card, [
            '### <a:ferreiro:1412780714801365053> Mercador viajante',
            'Cada herói de pé pode comprar um item para a bolsa antes de o líder escolher o bônus e avançar.',
            `-# Compraram neste descanso · ${game.merchant.purchases.size}`,
        ]);
    }
    card.addSeparatorComponents(new SeparatorBuilder());
    addText(card, ['### <:rpgbarbarshield:1412780699983020244> Grupo', ...partyText(game)]);
    if (game.power || game.armor) {
        const boons = [];
        if (game.power) boons.push(`+${game.power} dano`);
        if (game.armor) boons.push(`${game.armor} de redução de dano`);
        addText(card, [`-# Bônus da partida · ${boons.join(' · ')}`]);
    }
    if (game.lastLoot) addText(card, [`-# 🎒 Último saque · ${game.lastLoot}`]);
    if (['event', 'loot'].includes(game.state) && game.lastSales?.length) {
        const lines = game.lastSales.map(({ id, coins }) => `<@${id}> · **${coins} moedas** reservadas para a vitória.`);
        addText(card, ['### 💰 Venda dos saques', ...lines]);
    }
    if (game.state === 'victory' && rewardPaid) {
        const sales = rewardPaid.filter(({ lootCoins }) => lootCoins)
            .map(({ id, lootCoins }) => `<@${id}> · **+${lootCoins} moedas** por saques e eventos.`);
        const emblems = rewardPaid.flatMap(({ id, emblems: unlocked }) => unlocked.map((emblem) => `<@${id}> · ${emblem}`));
        if (sales.length) addText(card, ['### 💰 Saques e eventos', ...sales]);
        if (emblems.length) addText(card, ['### 🏅 Emblemas da aventura', ...emblems]);
    }
    if (!ACTIVE_STATES.has(game.state) && (game.revivalResult || game.revivalBalanceNotice)) {
        card.addSeparatorComponents(new SeparatorBuilder());
        addText(card, ['### 🕯️ Santuário do Retorno', game.revivalBalanceNotice, game.revivalResult].filter(Boolean));
    }
    if (game.log) {
        card.addSeparatorComponents(new SeparatorBuilder());
        addText(card, ['-# Última ação', game.log]);
    }
    const rows = controls(game, revision);
    if (rows.length) card.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(...rows);
    return { flags: MessageFlags.IsComponentsV2, components: [card], allowedMentions: ALLOWED_MENTIONS };
}

async function payVictory(id, { players, difficulty }) {
    return mongoose.connection.transaction(async (session) => {
        const ledger = mongoose.connection.collection('adventureRewards');
        const existing = await ledger.findOne({ _id: id }, { session });
        if (existing) return existing.settlement ?? [];

        const profiles = await Profile.find({ userId: { $in: players.map((hero) => hero.id) } })
            .select('userId emblems').session(session).lean();
        const byId = new Map(profiles.map((profile) => [profile.userId, profile.emblems]));
        const settlement = players.map((hero) => {
            const known = new Set(byId.get(hero.id) ?? []);
            const emblems = [];
            let { lootCoins } = hero;
            for (const drop of hero.emblemDrops) {
                if (known.has(drop.emblem)) lootCoins += SALE_PRICES[drop.rarity];
                else {
                    known.add(drop.emblem);
                    emblems.push(drop.emblem);
                }
            }
            return { id: hero.id, lootCoins, emblems };
        });
        const operations = settlement.map(({ id: userId, lootCoins, emblems }, index) => ({
            updateOne: {
                filter: { userId },
                update: {
                    $inc: { money: REWARD + lootCoins, points: difficulty.renown },
                    $setOnInsert: { userId, username: players[index].username },
                    ...(emblems.length && { $addToSet: { emblems: { $each: emblems } } }),
                },
                upsert: true,
            },
        }));
        await Profile.bulkWrite(operations, { session });
        await ledger.insertOne({
            _id: id,
            paidAt: new Date(),
            playerIds: players.map((hero) => hero.id),
            amount: REWARD,
            renown: difficulty.renown,
            settlement,
        }, { session });
        return settlement;
    });
}

async function buyCampItem(messageId, game, component) {
    const userId = component.user.id;
    const [itemId] = component.values;
    const purchase = getCampPurchase(game, userId, itemId);
    if (!purchase) return 'A compra exige um herói de pé e está limitada a um item por descanso.';

    const { item } = purchase;
    const paid = await mongoose.connection.transaction(async (session) => {
        const ledger = mongoose.connection.collection('adventurePurchases');
        const id = `${messageId}:${game.stage}:${userId}`;
        const existing = await ledger.findOne({ _id: id }, { session });
        if (existing) return existing.itemId === itemId;
        const buyer = await Profile.updateOne(
            { userId, money: { $gte: item.price } },
            { $inc: { money: -item.price } },
            { session },
        );
        if (!buyer.matchedCount) return false;
        await ledger.insertOne({
            _id: id, itemId, price: item.price, purchasedAt: new Date(),
        }, { session });
        return true;
    });
    if (!paid) return 'Você precisa de saldo suficiente e só pode comprar um item neste descanso.';
    applyCampPurchase(game, userId, itemId);
    return null;
}

async function loadRelics(players) {
    const profiles = await Profile.find({ userId: { $in: players.map(({ id }) => id) } }).select('userId adventureRelics').lean();
    const byId = new Map(profiles.map((profile) => [profile.userId, profile.adventureRelics]));
    for (const hero of players) {
        const relics = byId.get(hero.id);
        for (const key of BOSS_RELICS) {
            if (relics?.[key] > 0) hero.inventory[key] = relics[key];
        }
    }
}

async function spendRelic(game, component, key) {
    const turn = currentTurn(game);
    const userId = component.user.id;
    if (turn?.side !== 'player' || turn.actor.id !== userId || !canUseItem(game, turn.actor, key)) {
        return 'Esta relíquia não pode ser usada agora.';
    }

    const spent = await mongoose.connection.transaction(async (session) => {
        const ledger = mongoose.connection.collection('adventureRewards');
        const id = `relic:${component.id}`;
        if (await ledger.findOne({ _id: id }, { session })) return true;
        const field = `adventureRelics.${key}`;
        const updated = await Profile.updateOne({ userId, [field]: { $gte: 1 } }, { $inc: { [field]: -1 } }, { session });
        if (!updated.matchedCount) return false;
        await ledger.insertOne({
            _id: id, kind: 'relic-use', userId, key, usedAt: new Date(),
        }, { session });
        return true;
    });
    if (!spent) return 'Essa relíquia já não está disponível no seu perfil.';
    playTurn(game, userId, 'item', key);
    return null;
}

async function payForRevival(messageId, game, targetId) {
    const share = getRevivalShare(game);
    const payerIds = game.players.filter(({ hp }) => hp > 0).map(({ id }) => id);
    const operations = payerIds.map((payerId) => ({
        updateOne: {
            filter: { userId: payerId, money: { $gte: share } },
            update: { $inc: { money: -share } },
        },
    }));
    const receipt = await mongoose.connection.transaction(async (session) => {
        const ledger = mongoose.connection.collection('adventurePurchases');
        const id = `revival:${messageId}:${game.stage}`;
        const existing = await ledger.findOne({ _id: id }, { session });
        if (existing) {
            if (existing.targetId !== targetId) return null;
            return { payerIds: existing.payerIds ?? [existing.userId], share: existing.share ?? existing.price };
        }
        const funded = await Profile.find({ userId: { $in: payerIds }, money: { $gte: share } })
            .select('userId').session(session).lean();
        const fundedIds = new Set(funded.map(({ userId }) => userId));
        const shortfallIds = payerIds.filter((payerId) => !fundedIds.has(payerId));
        if (shortfallIds.length) return { shortfallIds };

        const debit = await Profile.bulkWrite(operations, { session });
        if (debit.matchedCount !== payerIds.length) throw new Error('Não foi possível debitar todas as cotas do ritual.');
        await ledger.insertOne({
            _id: id, kind: 'revival', targetId, price: REVIVAL_COST, payerIds, share, purchasedAt: new Date(),
        }, { session });
        return { payerIds, share };
    });
    if (!receipt) return 'Já existe um pagamento registrado para outro aliado neste ritual.';
    if (receipt.shortfallIds) {
        const names = receipt.shortfallIds.map((id) => `<@${id}>`).join(', ');
        game.revivalBalanceNotice = `**Sem saldo para a cota de ${share} moedas** · ${names}\n**Ninguém foi cobrado nessa tentativa.**`;
        return null;
    }
    completeRevival(game, targetId, receipt);
    return null;
}

async function acceptRevivalShare(messageId, game, hero, buttonOwnerId) {
    const event = game.travelEvent;
    if (game.state !== 'event' || !event?.revival || !getTravelChoice(game)?.targetId || hero.hp <= 0) {
        return 'Este aceite não está disponível.';
    }
    if (hero.id !== buttonOwnerId) return 'Use o botão com seu nome para aceitar sua parte do ritual.';
    if (event.approvals.has(hero.id)) return 'Sua parte já foi confirmada.';
    event.approvals.add(hero.id);
    const targetId = getApprovedRevivalTarget(game);
    if (!targetId) return null;
    try {
        return await payForRevival(messageId, game, targetId);
    } finally {
        if (game.state === 'event') event.approvals.delete(hero.id);
    }
}

function handleAction(game, action, component) {
    const { id } = component.user;
    if (action === 'class') return chooseClass(game, id, component.values[0]);
    if (action === 'boon') return chooseBoon(game, id, component.values[0]);
    if (action === 'event_vote') return voteTravelEvent(game, id, component.values[0]);
    if (action === 'event_confirm') return confirmTravelEvent(game, id);
    if (action === 'event_decline') return declineRevival(game, id);
    if (action === 'revival_refuse') return refuseRevivalShare(game, id);
    if (action === 'target_enemy') return selectTarget(game, id, 'enemy', component.values[0]);
    if (action === 'target_ally') return selectTarget(game, id, 'ally', component.values[0]);
    return playTurn(game, id, action, action === 'item' ? component.values[0] : undefined);
}

function runAdventure(message, game) {
    let revision = 0;
    let actions = Promise.resolve();
    let revivalTimer;
    const collector = message.createMessageComponentCollector({
        time: 40 * 60_000,
        idle: 3 * 60_000,
        filter: (component) => component.customId.startsWith(`${PREFIX}:`)
            && game.players.some(({ id }) => id === component.user.id),
    });
    const progress = new Set();
    const recordAction = (user) => {
        const task = addInteraction(user.id, user.username, 'command')
            .catch((error) => console.error('Erro no progresso da masmorra:', error))
            .finally(() => progress.delete(task));
        progress.add(task);
    };
    const session = { collector, players: game.players };
    sessions.set(message.id, session);
    const enemyAnimation = new AbortController();
    const updatePanel = async (rewardPaid) => {
        try {
            const payload = view(game, revision, rewardPaid);
            try {
                await message.edit(payload);
            } catch (error) {
                if (!(error.status >= 500 || ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'UND_ERR_SOCKET'].includes(error.code))) throw error;
                await delay(350);
                await message.edit(payload);
            }
        } catch (error) {
            collector.stop('panelUnavailable');
            if (![10008, 10003].includes(Number(error.code))) throw error;
        }
    };
    const renderTurns = async () => {
        let enemyActs = currentTurn(game)?.side === 'enemy';
        while (enemyActs && !collector.ended) {
            revision += 1;
            // eslint-disable-next-line no-await-in-loop
            await updatePanel();
            // eslint-disable-next-line no-await-in-loop
            const completed = await delay(1_000, true, { signal: enemyAnimation.signal }).catch((error) => {
                if (error.name !== 'AbortError') throw error;
                return false;
            });
            if (!completed || collector.ended) return;
            playEnemyTurn(game);
            enemyActs = currentTurn(game)?.side === 'enemy';
        }
        if (collector.ended && game.state !== 'victory') return;

        if (game.state !== 'event') {
            clearTimeout(revivalTimer);
            revivalTimer = undefined;
        }
        revision += 1;
        if (!ACTIVE_STATES.has(game.state)) collector.stop('finished');
        let rewardPaid = false;
        if (game.state === 'victory') {
            try {
                rewardPaid = await payVictory(message.id, game);
            } catch (error) {
                console.error('Erro ao creditar vitória de aventura:', error);
            }
        }
        await updatePanel(rewardPaid);
    };
    const scheduleRevivalTimeout = () => {
        const deadline = game.travelEvent?.approvalDeadline;
        if (collector.ended || game.state !== 'event' || !deadline || revivalTimer) return;
        revivalTimer = setTimeout(() => {
            actions = actions.then(async () => {
                revivalTimer = undefined;
                if (collector.ended || game.state !== 'event') return;
                if (expireRevival(game)) await renderTurns();
                else await updatePanel();
            }).catch((error) => {
                if (Number(error.code) !== 10008) console.error('Erro ao atualizar a contagem do ritual:', error);
            }).finally(scheduleRevivalTimeout);
        }, Math.max(0, Math.min(1_000, deadline - Date.now())));
    };
    collector.on('collect', guardComponentHandler(async (component) => {
        // O estado está na partida. Não guarde cada interação e sua mensagem por 40 minutos.
        collector.collected.delete(component.id);
        const hero = game.players.find(({ id }) => id === component.user.id);
        if (!hero || collector.ended) return;

        if (component.customId === INVENTORY_ID) {
            await component.reply(inventoryView(hero));
            recordAction(component.user);
            return;
        }

        await component.deferUpdate();
        const operation = actions.then(async () => {
            if (collector.ended) return;
            if (expireRevival(game)) {
                await renderTurns();
                return;
            }
            const [, clickRevision, action, buttonOwnerId] = component.customId.split(':');
            let expected = STAGE_ACTIONS.has(action) ? game.stage : revision;
            if (action === 'revival_accept' || action === 'revival_refuse') expected = game.travelEvent?.approvalRound;
            const stale = action !== 'class' && Number(clickRevision) !== expected;
            if (action === 'class' && game.state === 'lobby' && hero.classId === component.values[0]) return;
            if (!stale && action === 'event_vote' && game.state === 'event'
                && game.travelEvent.votes.get(hero.id) === component.values[0]) return;
            const leaderControl = (action === 'boon' && game.state === 'loot')
                || (['event_confirm', 'event_decline'].includes(action) && game.state === 'event');
            if (!stale && leaderControl && component.user.id !== game.leaderId) {
                await component.followUp({
                    content: action === 'boon'
                        ? 'Só quem iniciou a aventura pode escolher o bônus do grupo.'
                        : 'Só quem iniciou a aventura pode confirmar ou encerrar a votação pelo grupo.',
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            let notice;
            if (!stale && action === 'buy') notice = await buyCampItem(message.id, game, component);
            else if (!stale && action === 'revival_accept') {
                notice = await acceptRevivalShare(message.id, game, hero, buttonOwnerId);
            } else if (!stale && action === 'item' && BOSS_RELICS.includes(component.values[0])) {
                notice = await spendRelic(game, component, component.values[0]);
            } else if (stale || !handleAction(game, action, component)) {
                notice = 'Esta ação não está disponível. Confira de quem é o turno e os controles atuais.';
            }
            if (notice) {
                await component.followUp({ content: notice, flags: MessageFlags.Ephemeral });
                return;
            }
            recordAction(component.user);
            scheduleRevivalTimeout();
            if (action === 'target_enemy' || action === 'target_ally') await updatePanel();
            else await renderTurns();
        });
        actions = operation.catch(() => {});
        await operation;
    }, 'Erro ao processar uma aventura:'));
    collector.on('end', (_, reason) => {
        clearTimeout(revivalTimer);
        enemyAnimation.abort();
        session.done = actions.then(async () => {
            for (const hero of game.players) RESERVED.delete(hero.id);
            if (game.state === 'victory') return;
            if (['panelUnavailable', 'finished', 'messageDelete', 'channelDelete', 'guildDelete'].includes(reason)) return;
            game.state = 'expired';
            if (reason === 'shutdown') game.log = 'O Gideon está sendo desligado.';
            await message.edit(view(game, revision));
        }).catch((error) => {
            if (Number(error.code) !== 10008) console.error('Erro ao encerrar aventura:', error);
        }).then(() => Promise.all(progress)).finally(() => sessions.delete(message.id));
    });
}

module.exports = {
    stopAdventures,
    componentPrefix: `${PREFIX}:`,
    isParticipant(messageId, userId) {
        const session = sessions.get(messageId);
        return session && !session.collector.ended && session.players.some(({ id }) => id === userId);
    },
    data: new SlashCommandBuilder().setName('dungeon')
        .setDescription('Explore uma masmorra de cinco pisos, sozinho ou com até dois amigos.')
        .setContexts(InteractionContextType.Guild)
        .addUserOption((option) => option.setName('amigo_1').setDescription('Primeiro amigo convidado'))
        .addUserOption((option) => option.setName('amigo_2').setDescription('Segundo amigo convidado')),

    async execute(interaction) {
        if (shuttingDown) return false;
        const invited = ['amigo_1', 'amigo_2']
            .map((option) => ({ user: interaction.options.getUser(option), member: interaction.options.getMember(option) }))
            .filter(({ user }) => user);
        const users = [interaction.user, ...invited.map(({ user }) => user)];
        if (invited.some(({ user, member }) => user.bot || !member)
            || new Set(users.map(({ id }) => id)).size !== users.length) {
            await interaction.reply({ content: 'Convide pessoas diferentes deste servidor.', flags: MessageFlags.Ephemeral });
            return false;
        }
        if (users.some(({ id }) => RESERVED.has(id))) {
            await interaction.reply({ content: 'Alguém do grupo já está em outra aventura.', flags: MessageFlags.Ephemeral });
            return false;
        }

        users.forEach(({ id }) => RESERVED.add(id));
        try {
            const game = createAdventure(users);
            await interaction.deferReply();
            await loadRelics(game.players);
            const inviteIds = users.slice(1).map(({ id }) => id);
            const message = await interaction.editReply({
                ...view(game, 0),
                ...(inviteIds.length && {
                    allowedMentions: { users: inviteIds },
                }),
            });
            runAdventure(message, game);
            if (shuttingDown) sessions.get(message.id).collector.stop('shutdown');
        } catch (error) {
            users.forEach(({ id }) => RESERVED.delete(id));
            throw error;
        }
        return undefined;
    },
};
