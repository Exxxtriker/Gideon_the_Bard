const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    SlashCommandBuilder,
    StringSelectMenuBuilder,
} = require('discord.js');
const Profile = require('../../models/profile');
const MerchantStock = require('../../models/merchantStock');
const {
    calculateRank,
    getProfile,
    withProfileLock,
} = require('../../utils/profileManager');

const RELIC_ITEMS = [
    {
        id: 'deep_candle',
        type: 'relic',
        emoji: '🕯️',
        name: 'Vela das Profundezas',
        rarity: 'Comum',
        price: 250,
        description: 'Sua chama revela inscrições esquecidas nas masmorras.',
    },
    {
        id: 'obsidian_dice',
        type: 'relic',
        emoji: '🎲',
        name: 'Dados de Obsidiana',
        rarity: 'Comum',
        price: 400,
        description: 'Um conjunto escuro, lapidado para aventureiros de sorte.',
    },
    {
        id: 'wanderer_compass',
        type: 'relic',
        emoji: '🧭',
        name: 'Bússola do Errante',
        rarity: 'Raro',
        price: 600,
        description: 'Dizem que aponta para aquilo que seu portador mais procura.',
    },
    {
        id: 'forgotten_grimoire',
        type: 'relic',
        emoji: '📖',
        name: 'Grimório Desbotado',
        rarity: 'Raro',
        price: 850,
        description: 'Suas páginas guardam fragmentos de feitiços ancestrais.',
    },
    {
        id: 'dungeon_key',
        type: 'relic',
        emoji: '🗝️',
        name: 'Chave da Masmorra',
        rarity: 'Épico',
        price: 1100,
        description: 'Nenhum aventureiro descobriu ainda qual porta ela abre.',
    },
    {
        id: 'bard_ring',
        type: 'relic',
        emoji: '💍',
        name: 'Anel do Bardo',
        rarity: 'Épico',
        price: 1500,
        description: 'Uma pequena melodia ressoa quando o luar toca sua pedra.',
    },
    {
        id: 'lost_king_crown',
        type: 'relic',
        emoji: '👑',
        name: 'Coroa do Rei Perdido',
        rarity: 'Lendário',
        price: 2200,
        description: 'Última lembrança de um reino apagado dos mapas.',
    },
    {
        id: 'dragon_egg',
        type: 'relic',
        emoji: '🐉',
        name: 'Ovo de Dragão',
        rarity: 'Lendário',
        price: 3000,
        description: 'Está estranhamente quente. Talvez ainda exista vida lá dentro.',
    },
    {
        id: 'moon_feather',
        type: 'relic',
        emoji: '🪶',
        name: 'Pena da Coruja Lunar',
        rarity: 'Raro',
        price: 700,
        description: 'Brilha suavemente quando uma criatura se aproxima no escuro.',
    },
    {
        id: 'kraken_map',
        type: 'relic',
        emoji: '🗺️',
        name: 'Mapa do Kraken',
        rarity: 'Épico',
        price: 1300,
        description: 'As rotas desenhadas mudam sempre que a maré sobe.',
    },
    {
        id: 'phoenix_ember',
        type: 'relic',
        emoji: '🔥',
        name: 'Brasa da Fênix',
        rarity: 'Lendário',
        price: 2800,
        description: 'Uma chama eterna que não queima as mãos de quem tem coragem.',
    },
    {
        id: 'giant_horn',
        type: 'relic',
        emoji: '📯',
        name: 'Trompa do Gigante',
        rarity: 'Épico',
        price: 1700,
        description: 'Seu chamado pode ser ouvido além das montanhas do norte.',
    },
    {
        id: 'star_fragment',
        type: 'relic',
        emoji: '🌠',
        name: 'Fragmento de Estrela',
        rarity: 'Lendário',
        price: 3500,
        description: 'Um pedaço frio do céu, cobiçado pelos maiores arquimagos.',
    },
    {
        id: 'mimic_coin',
        type: 'relic',
        emoji: '🪙',
        name: 'Moeda do Mímico',
        rarity: 'Raro',
        price: 750,
        description: 'Às vezes ela pisca. O mercador insiste que é apenas um reflexo.',
    },
    {
        id: 'void_hourglass',
        type: 'relic',
        emoji: '⌛',
        name: 'Ampulheta do Vazio',
        rarity: 'Lendário',
        price: 4000,
        description: 'Sua areia sobe, mas somente durante noites sem lua.',
    },
    {
        id: 'silver_goblet',
        type: 'relic',
        emoji: '🏆',
        name: 'Cálice de Prata Élfica',
        rarity: 'Épico',
        price: 1900,
        description: 'Nenhum veneno permanece ativo quando colocado dentro dele.',
    },
];

const PROFILE_BOOSTER_ITEMS = [
    {
        id: 'xp_elixir',
        type: 'xp',
        emoji: '🧪',
        name: 'Elixir de Experiência',
        rarity: 'Comum',
        price: 400,
        effect: 50,
        description: 'Concede imediatamente 50 XP ao aventureiro que o beber.',
    },
    {
        id: 'greater_xp_elixir',
        type: 'xp',
        emoji: '⚗️',
        name: 'Elixir Superior',
        rarity: 'Épico',
        price: 1100,
        effect: 175,
        description: 'Uma mistura poderosa que concede imediatamente 175 XP.',
    },
    {
        id: 'renown_tome',
        type: 'points',
        emoji: '📜',
        name: 'Tomo do Renome',
        rarity: 'Raro',
        price: 550,
        effect: 100,
        description: 'Acrescenta 100 pontos de renome às crônicas do aventureiro.',
    },
    {
        id: 'glory_banner',
        type: 'points',
        emoji: '🚩',
        name: 'Estandarte da Glória',
        rarity: 'Épico',
        price: 1400,
        effect: 300,
        description: 'Acrescenta 300 pontos de renome ao nome de seu portador.',
    },
];

const PROFILE_ITEMS = [...RELIC_ITEMS, ...PROFILE_BOOSTER_ITEMS];

const RARITY_COLORS = {
    Comum: 0x8B8D91,
    Incomum: 0x2F6B4F,
    Raro: 0x345995,
    Épico: 0x6A3D7C,
    Lendário: 0xC9A227,
};
const MAX_DAILY_STOCK = 6;
const moneyFormatter = new Intl.NumberFormat('pt-BR');

function getSaoPauloDayNumber(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return Math.floor(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)) / 86_400_000);
}

function getDailyOfferKey(date = new Date()) {
    return String(getSaoPauloDayNumber(date));
}

function getStockId(guildId, dayKey, itemId) {
    return `${guildId}:${dayKey}:${itemId}`;
}

function getDailyStockLimit(guildId, dayKey, itemId, maximum = MAX_DAILY_STOCK) {
    const seed = `${guildId}:${dayKey}:${itemId}`;
    let hash = 0;
    for (let index = 0; index < seed.length; index += 1) {
        hash = (hash * 31 + seed.charCodeAt(index)) % 2_147_483_647;
    }
    return (hash % maximum) + 1;
}

async function getStockStates(guildId, dayKey, offers, StockModel = MerchantStock) {
    const stocks = await StockModel.find({
        guildId,
        dayKey,
        itemId: { $in: offers.map((item) => item.id) },
    }).lean();

    const stocksByItem = new Map(stocks.map((stock) => [stock.itemId, stock]));
    return new Map(offers.map((item) => {
        const stock = stocksByItem.get(item.id);
        const limit = Number(stock?.stockLimit)
            || getDailyStockLimit(guildId, dayKey, item.id);
        // Documentos criados pela versão antiga representam uma compra realizada.
        const purchased = stock
            ? Math.max(1, Number(stock.purchasedCount) || 0)
            : 0;
        const remaining = Math.max(0, limit - purchased);
        return [item.id, {
            limit,
            purchased,
            remaining,
            sold: remaining === 0,
        }];
    }));
}

async function getSoldItemIds(guildId, dayKey, offers, StockModel = MerchantStock) {
    const stockStates = await getStockStates(guildId, dayKey, offers, StockModel);
    return new Set([...stockStates.entries()]
        .filter(([, stock]) => stock.sold)
        .map(([itemId]) => itemId));
}

function seededShuffle(items, seed) {
    const shuffled = [...items];
    let state = Math.abs(seed) % 2_147_483_647 || 1;

    for (let index = shuffled.length - 1; index > 0; index -= 1) {
        state = (state * 16_807) % 2_147_483_647;
        const selectedIndex = state % (index + 1);
        [shuffled[index], shuffled[selectedIndex]] = [shuffled[selectedIndex], shuffled[index]];
    }

    return shuffled;
}

function getDailyOffers(date = new Date(), count = 6) {
    const dayNumber = getSaoPauloDayNumber(date);
    const xpItems = PROFILE_BOOSTER_ITEMS.filter((item) => item.type === 'xp');
    const pointItems = PROFILE_BOOSTER_ITEMS.filter((item) => item.type === 'points');
    const guaranteedBoosters = [
        xpItems[dayNumber % xpItems.length],
        pointItems[Math.floor(dayNumber / 2) % pointItems.length],
    ];
    const offerCount = Math.min(count, PROFILE_ITEMS.length);
    const relicCount = Math.max(0, offerCount - guaranteedBoosters.length);
    const relics = seededShuffle(RELIC_ITEMS, dayNumber).slice(0, relicCount);

    return seededShuffle(
        [...guaranteedBoosters, ...relics].slice(0, offerCount),
        dayNumber * 31,
    );
}

function getRewardName(item) {
    return `${item.emoji} ${item.name}`;
}

function ownsItem(profile, item) {
    return item.type === 'relic'
        && Array.isArray(profile?.rewards)
        && profile.rewards.includes(getRewardName(item));
}

function getEffectLabel(item) {
    if (item.type === 'xp') return `+${moneyFormatter.format(item.effect)} XP imediato`;
    if (item.type === 'points') return `+${moneyFormatter.format(item.effect)} de renome`;
    return 'Relíquia colecionável para o /perfil';
}

function normalizeStockState(stock) {
    if (typeof stock === 'boolean') {
        return {
            limit: 1,
            purchased: stock ? 1 : 0,
            remaining: stock ? 0 : 1,
            sold: stock,
        };
    }
    return stock || {
        limit: 1,
        purchased: 0,
        remaining: 1,
        sold: false,
    };
}

function getOfferDescription(profile, item, rawStock) {
    const stock = normalizeStockState(rawStock);
    if (ownsItem(profile, item)) return `${item.rarity} • já pertence a você`;
    if (stock.sold) return `${item.rarity} • estoque 0/${stock.limit}`;
    return `${moneyFormatter.format(item.price)} moedas • estoque ${stock.remaining}/${stock.limit}`;
}

function getOfferStatus(profile, item, rawStock) {
    const stock = normalizeStockState(rawStock);
    if (ownsItem(profile, item)) return '✅ Adquirido';
    if (stock.sold) return `❌ Esgotado · 0/${stock.limit}`;
    return `🪙 ${moneyFormatter.format(item.price)} · Estoque ${stock.remaining}/${stock.limit}`;
}

function createShopMenu(profile, offers, stockStates) {
    const menu = new StringSelectMenuBuilder()
        .setCustomId('merchant_item')
        .setPlaceholder('Examine uma oferta')
        .addOptions(offers.map((item) => ({
            label: item.name,
            value: item.id,
            emoji: item.emoji,
            description: getOfferDescription(profile, item, stockStates.get(item.id)),
        })));

    return new ActionRowBuilder().addComponents(menu);
}

function renderShop(profile, user, offers, stockStates = new Map(), notice = '') {
    const money = Math.max(0, Number(profile?.money) || 0);
    const offerList = offers.map((item) => {
        const status = getOfferStatus(profile, item, stockStates.get(item.id));
        return `${item.emoji} **${item.name}** · ${item.rarity}\n└ ${status}`;
    }).join('\n');
    const noticeText = notice ? `${notice}\n\n` : '';

    const embed = new EmbedBuilder()
        .setColor(0x9C6B30)
        .setAuthor({ name: '⚜️ MERCADOR ERRANTE • GRANDE BAZAR' })
        .setTitle(`Saudações, ${user.displayName || user.globalName || user.username}`)
        .setThumbnail(user.displayAvatarURL?.({ size: 256 }) || null)
        .setDescription(`${noticeText}> “Tenho artefatos que não encontrarás em nenhuma taverna...”`)
        .addFields(
            {
                name: '🪙 Sua bolsa',
                value: `**${moneyFormatter.format(money)} moedas**`,
                inline: false,
            },
            {
                name: '🧰 Ofertas de hoje',
                value: offerList,
                inline: false,
            },
        )
        .setFooter({ text: 'Estoque de 1 a 6 por oferta e servidor • Renovação diária' });

    return {
        embeds: [embed],
        components: [createShopMenu(profile, offers, stockStates)],
    };
}

function renderItem(profile, item, rawStock = false) {
    const stock = normalizeStockState(rawStock);
    const { sold } = stock;
    const money = Math.max(0, Number(profile?.money) || 0);
    const owned = ownsItem(profile, item);
    const canAfford = money >= item.price;
    let buttonLabel = `Pagar ${moneyFormatter.format(item.price)} moedas`;
    if (owned) buttonLabel = 'Relíquia adquirida';
    else if (sold) buttonLabel = 'Esgotado neste servidor';
    else if (!canAfford) buttonLabel = 'Moedas insuficientes';
    let buttonEmoji = '🪙';
    if (owned) buttonEmoji = '✅';
    else if (sold) buttonEmoji = '❌';

    const embed = new EmbedBuilder()
        .setColor(RARITY_COLORS[item.rarity])
        .setTitle(`${item.emoji} ${item.name}`)
        .setDescription(`> ${item.description}`)
        .addFields(
            { name: '💎 Raridade', value: `**${item.rarity}**`, inline: true },
            { name: '🪙 Preço', value: `**${moneyFormatter.format(item.price)}**`, inline: true },
            { name: '👝 Sua bolsa', value: `**${moneyFormatter.format(money)}**`, inline: true },
            { name: '📦 Estoque', value: `**${stock.remaining}/${stock.limit}**`, inline: true },
            { name: '✨ Recompensa', value: `**${getEffectLabel(item)}**`, inline: false },
        );

    const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`merchant_pay:${item.id}`)
            .setLabel(buttonLabel)
            .setEmoji(buttonEmoji)
            .setStyle(owned || sold ? ButtonStyle.Secondary : ButtonStyle.Success)
            .setDisabled(owned || sold || !canAfford),
        new ButtonBuilder()
            .setCustomId('merchant_back')
            .setLabel('Voltar ao bazar')
            .setEmoji('↩️')
            .setStyle(ButtonStyle.Secondary),
    );

    return { embeds: [embed], components: [buttons] };
}

function createPurchaseError(code) {
    const error = new Error(code);
    error.code = code;
    return error;
}

function isDuplicateStockError(error) {
    return error?.code === 11000 || error?.cause?.code === 11000;
}

async function purchaseItem(purchase, dependencies = {}) {
    const ProfileModel = dependencies.ProfileModel || Profile;
    const StockModel = dependencies.StockModel || MerchantStock;
    const connection = dependencies.connection || ProfileModel.db;
    const {
        guildId,
        dayKey,
        userId,
        username,
        item,
    } = purchase;
    const stockId = getStockId(guildId, dayKey, item.id);
    const stockLimit = getDailyStockLimit(guildId, dayKey, item.id);

    if (dayKey !== getDailyOfferKey()) {
        return { status: 'expired', profile: await ProfileModel.findOne({ guildId, userId }) };
    }

    try {
        // Converte de modo compatível um registro da versão antiga (estoque único).
        await StockModel.updateOne(
            { _id: stockId, stockLimit: { $exists: false } },
            { $set: { stockLimit, purchasedCount: 1 } },
        );

        return await withProfileLock(guildId, userId, () => connection.transaction(async (session) => {
            await StockModel.findOneAndUpdate(
                {
                    _id: stockId,
                    purchasedCount: { $lt: stockLimit },
                },
                {
                    $setOnInsert: {
                        guildId,
                        dayKey,
                        itemId: item.id,
                        stockLimit,
                        expiresAt: new Date(Date.now() + 3 * 86_400_000),
                    },
                    $set: {
                        buyerId: userId,
                        purchasedAt: new Date(),
                    },
                    $inc: { purchasedCount: 1 },
                },
                {
                    new: true,
                    upsert: true,
                    session,
                    setDefaultsOnInsert: false,
                },
            );

            const reward = getRewardName(item);
            const query = {
                guildId,
                userId,
                money: { $gte: item.price },
            };
            const increments = { money: -item.price };
            const update = {
                $inc: increments,
                $set: { username },
            };

            if (item.type === 'relic') {
                query.rewards = { $ne: reward };
                update.$addToSet = { rewards: reward };
            } else if (item.type === 'xp') {
                increments.xp = item.effect;
            } else if (item.type === 'points') {
                increments.points = item.effect;
            }

            const purchasedProfile = await ProfileModel.findOneAndUpdate(
                query,
                update,
                { new: true, session },
            );

            if (purchasedProfile) {
                let levelsGained = 0;
                if (item.type === 'xp') {
                    while (purchasedProfile.xp >= purchasedProfile.level * 100) {
                        purchasedProfile.xp -= purchasedProfile.level * 100;
                        purchasedProfile.level += 1;
                        levelsGained += 1;
                    }
                    if (levelsGained > 0) {
                        purchasedProfile.rank = calculateRank(purchasedProfile.level);
                        await purchasedProfile.save({ session });
                    }
                }

                return {
                    status: 'purchased',
                    profile: purchasedProfile,
                    levelsGained,
                };
            }

            const profile = await ProfileModel.findOne({ guildId, userId }).session(session);
            if (ownsItem(profile, item)) throw createPurchaseError('owned');
            throw createPurchaseError('insufficient');
        }));
    } catch (error) {
        const profile = await ProfileModel.findOne({ guildId, userId });
        if (isDuplicateStockError(error)) return { status: 'sold', profile };
        if (['owned', 'insufficient'].includes(error.code)) {
            return { status: error.code, profile };
        }
        throw error;
    }
}

function createPurchaseMessage(item, result) {
    if (result.status === 'owned') return '⚠️ **Essa relíquia já pertence a você.**';
    if (result.status === 'insufficient') {
        return '⚠️ **Você não possui moedas suficientes para essa oferta.**';
    }
    if (result.status === 'sold') return '❌ **Outro aventureiro comprou este item primeiro.**';
    if (result.status === 'expired') return '⌛ **O estoque foi renovado. Abra o mercador novamente.**';
    if (item.type === 'xp') {
        const levelText = result.levelsGained > 0
            ? ` Você avançou **${result.levelsGained} nível(is)**!`
            : '';
        return `✅ **Você recebeu ${moneyFormatter.format(item.effect)} XP.**${levelText}`;
    }
    if (item.type === 'points') {
        return `✅ **Você recebeu ${moneyFormatter.format(item.effect)} pontos de renome.**`;
    }
    return `✅ **${item.name} agora faz parte das suas relíquias.**`;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mercador')
        .setDescription('Veja as ofertas de relíquias, experiência e renome do mercador.')
        .setDMPermission(false),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });
        const userId = interaction.user.id;
        const { guildId } = interaction;
        const now = new Date();
        const dayKey = getDailyOfferKey(now);
        const offers = getDailyOffers(now);
        let collector;
        let selectedItem;
        let busy = false;

        try {
            let profile = await getProfile(guildId, userId);
            if (!profile) {
                profile = await Profile.findOneAndUpdate(
                    { guildId, userId },
                    {
                        $set: { username: interaction.user.username },
                        $setOnInsert: { guildId, userId },
                    },
                    { new: true, upsert: true, setDefaultsOnInsert: true },
                );
            }
            let stockStates = await getStockStates(guildId, dayKey, offers);
            await interaction.editReply(renderShop(profile, interaction.user, offers, stockStates));
            const reply = await interaction.fetchReply();
            collector = reply.createMessageComponentCollector({
                filter: (componentInteraction) => componentInteraction.user.id === userId,
                time: 300_000,
            });

            collector.on('collect', async (componentInteraction) => {
                let handling = false;
                try {
                    await componentInteraction.deferUpdate();
                    if (busy) return;
                    busy = true;
                    handling = true;

                    if (componentInteraction.customId === 'merchant_item') {
                        selectedItem = offers.find((item) => item.id === componentInteraction.values[0]);
                        if (!selectedItem) {
                            return;
                        }
                        stockStates = await getStockStates(guildId, dayKey, offers);
                        await componentInteraction.editReply(renderItem(
                            profile,
                            selectedItem,
                            stockStates.get(selectedItem.id),
                        ));
                        return;
                    }

                    if (componentInteraction.customId === 'merchant_back') {
                        selectedItem = undefined;
                        stockStates = await getStockStates(guildId, dayKey, offers);
                        await componentInteraction.editReply(renderShop(
                            profile,
                            interaction.user,
                            offers,
                            stockStates,
                        ));
                        return;
                    }

                    if (!selectedItem || componentInteraction.customId !== `merchant_pay:${selectedItem.id}`) {
                        return;
                    }

                    const purchasedItem = selectedItem;
                    selectedItem = undefined;
                    const result = await purchaseItem({
                        guildId,
                        dayKey,
                        userId,
                        username: interaction.user.username,
                        item: purchasedItem,
                    });
                    if (result.profile) profile = result.profile;
                    stockStates = await getStockStates(guildId, dayKey, offers);

                    await componentInteraction.editReply(renderShop(
                        profile,
                        interaction.user,
                        offers,
                        stockStates,
                        createPurchaseMessage(purchasedItem, result),
                    ));
                } catch (error) {
                    console.error('Erro no painel do mercador:', error);
                } finally {
                    if (handling) busy = false;
                }
            });

            collector.on('end', () => {
                interaction.editReply({ components: [] }).catch(() => {});
            });
        } catch (error) {
            collector?.stop();
            console.error('Erro no comando /mercador:', error);
            const response = { content: '❌ O mercador fechou sua banca inesperadamente.' };

            if (interaction.replied || interaction.deferred) {
                return interaction.followUp({ ...response, flags: 64 }).catch(() => {});
            }
            return interaction.reply({ ...response, flags: 64 }).catch(() => {});
        }

        return undefined;
    },

    PROFILE_ITEMS,
    createPurchaseMessage,
    getDailyOffers,
    getDailyOfferKey,
    getDailyStockLimit,
    getEffectLabel,
    getRewardName,
    getSoldItemIds,
    getStockStates,
    ownsItem,
    purchaseItem,
    renderItem,
    renderShop,
};
