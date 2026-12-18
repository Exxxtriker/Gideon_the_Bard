const {
    ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, SlashCommandBuilder,
} = require('discord.js');
const { EMBLEM_RULES, getFeaturedEmblem, getProfile } = require('../../utils/profileManager');
const { openProfileCustomization, PROFILE_IDLE_MS } = require('../../handlers/profileCustomization');

const { LOOT_EMBLEMS } = require('../../utils/adventureGame');

const achievements = new Set([...EMBLEM_RULES.map(({ emblem }) => emblem), ...Object.values(LOOT_EMBLEMS)]);

function achievementProgress(emblems) {
    const owned = new Set(emblems);
    const count = [...achievements].filter((emblem) => owned.has(emblem)).length;
    return [count, achievements.size].join('/');
}

const DEFAULT_PROFILE_COLOR = '#8B1E2D';
const DEFAULT_CREST = '⚔️';
const LEGACY_DEFAULT_COLOR = '#00FF00';
const activePanels = new Map();
const numberFormatter = new Intl.NumberFormat('pt-BR');

function cleanDisplayText(value, maxLength, fallback = '') {
    const clean = Array.from(String(value ?? ''))
        .filter((character) => {
            const code = character.codePointAt(0);
            return code > 31 && code !== 127;
        })
        .join('')
        .trim()
        .slice(0, maxLength);

    return clean || fallback;
}

function escapeDisplayText(value, maxLength, fallback = '') {
    return cleanDisplayText(value, maxLength, fallback)
        .replace(/([\\`*_~|>])/g, '\\$1')
        .replace(/@/g, '＠');
}

function normalizeProfile(profile = {}) {
    const customizations = profile.customizations || {};
    const rawColor = String(customizations.color || '');

    return {
        level: Math.max(1, Number.parseInt(profile.level, 10) || 1),
        xp: Math.max(0, Number.parseInt(profile.xp, 10) || 0),
        points: Math.max(0, Number.parseInt(profile.points, 10) || 0),
        money: Math.max(0, Number.parseInt(profile.money, 10) || 0),
        emblems: Array.isArray(profile.emblems) ? profile.emblems : [],
        rewards: Array.isArray(profile.rewards) ? profile.rewards : [],
        customizations: {
            color: /^#[0-9a-f]{6}$/i.test(rawColor)
                && rawColor.toUpperCase() !== LEGACY_DEFAULT_COLOR
                ? rawColor
                : DEFAULT_PROFILE_COLOR,
            title: escapeDisplayText(customizations.title, 30),
            motto: escapeDisplayText(customizations.motto, 80),
            crest: escapeDisplayText(customizations.crest, 8, DEFAULT_CREST),
        },
    };
}

function getXPProgress(currentXP, level) {
    const requiredXP = Math.max(100, level * 100);
    const safeXP = Math.max(0, Number(currentXP) || 0);
    const percent = Math.min(100, Math.floor((safeXP / requiredXP) * 100));
    const barLength = 14;
    const filledLength = Math.round((barLength * percent) / 100);

    return {
        requiredXP,
        percent,
        bar: `${'▰'.repeat(filledLength)}${'▱'.repeat(barLength - filledLength)}`,
    };
}

function generateXPBar(currentXP, level) {
    const progress = getXPProgress(currentXP, level);
    return `${progress.bar}  **${progress.percent}%**\n\`${numberFormatter.format(currentXP)} / ${numberFormatter.format(progress.requiredXP)} XP\``;
}

function levelTitle(level) {
    if (level >= 90) return 'Soberano das Lendas';
    if (level >= 70) return 'Imperador Arcano';
    if (level >= 50) return 'Senhor da Guerra';
    if (level >= 35) return 'Campeão do Reino';
    if (level >= 20) return 'Cavaleiro Real';
    if (level >= 10) return 'Aventureiro Veterano';
    if (level >= 5) return 'Aprendiz da Guilda';
    return 'Viajante Novato';
}

function listItems(items, fallback, maxLength = 1024) {
    const text = items
        .map((item) => {
            const customEmojis = [];
            const protectedText = String(item ?? '').replace(
                /<a?:[a-z0-9_]{2,32}:\d{17,20}>/gi,
                (emoji) => {
                    const token = `\uE000${customEmojis.length}\uE001`;
                    customEmojis.push({ token, emoji });
                    return token;
                },
            );
            let formatted = escapeDisplayText(protectedText, 120);
            customEmojis.forEach(({ token, emoji }) => {
                formatted = formatted.replace(token, emoji);
            });
            return formatted;
        })
        .filter(Boolean)
        .join('  •  ');

    return (text || fallback).slice(0, maxLength);
}

function buildProfileEmbed(user, rawProfile, clientUser) {
    const profile = normalizeProfile(rawProfile);
    const displayName = escapeDisplayText(
        user.displayName || user.globalName || user.username,
        80,
        'Aventureiro',
    );
    const rank = levelTitle(profile.level);
    const epithet = profile.customizations.title || rank;
    const motto = profile.customizations.motto || 'Minha história ainda está sendo escrita nas crônicas da guilda.';

    const embed = new EmbedBuilder()
        .setColor(profile.customizations.color)
        .setAuthor({
            name: '⚜️ GIDEON • REGISTRO DOS AVENTUREIROS',
            iconURL: clientUser?.displayAvatarURL?.(),
        })
        .setTitle(`${profile.customizations.crest} ${displayName} • Ficha de Aventureiro`)
        .setThumbnail(user.displayAvatarURL?.({ size: 256 }) || null)
        .setDescription(`**❖ ${epithet}**\n> “${motto}”`)
        .addFields(
            {
                name: '🏰 Patente',
                value: `**Nível ${profile.level}**\n${rank}`,
                inline: true,
            },
            {
                name: '🪙 Tesouro',
                value: `**${numberFormatter.format(profile.money)}** moedas`,
                inline: true,
            },
            {
                name: '✨ Renome',
                value: `**${numberFormatter.format(profile.points)}** pontos`,
                inline: true,
            },
            {
                name: `📈 Jornada até o nível ${profile.level + 1}`,
                value: generateXPBar(profile.xp, profile.level),
                inline: false,
            },
            {
                name: '🏅 Emblema em destaque',
                value: getFeaturedEmblem(rawProfile) || 'Nenhum emblema conquistado.',
            },
            {
                name: `🏵️ Conquistas · ${achievementProgress(profile.emblems)}`,
                value: listItems(profile.emblems, 'Nenhum brasão conquistado até agora.'),
                inline: false,
            },
        )
        .setFooter({
            text: 'Crônicas de Gideon • Personalize sua ficha pelo botão abaixo',
            iconURL: clientUser?.displayAvatarURL?.(),
        })
        .setTimestamp();

    if (profile.rewards.length) {
        embed.addFields({
            name: '🎁 Relíquias e recompensas',
            value: listItems(profile.rewards, 'Nenhuma relíquia encontrada.'),
            inline: false,
        });
    }

    return embed;
}

function emblemName(emblem) {
    return cleanDisplayText(emblem?.replace(/<a?:[a-z0-9_]+:\d+>\s*/gi, ''), 60, 'Nenhum emblema conquistado');
}

function closestMilestone(profile) {
    const next = EMBLEM_RULES.find(({ emblem }) => !profile.emblems.includes(emblem));
    if (!next) return 'Todos os emblemas de progressão foram conquistados';
    return [
        `Próximo emblema · ${emblemName(next.emblem)}`,
        `Nível ${Math.max(1, next.level)}`,
        `${numberFormatter.format(next.points)} de Renome`,
    ].join(' · ');
}

function profileButtons(id, disabled = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(['gideon_profile', 'awards', id].join(':'))
            .setLabel('Conquistas').setStyle(ButtonStyle.Secondary)
            .setDisabled(disabled),
        new ButtonBuilder().setCustomId(['gideon_profile', 'customize', id].join(':'))
            .setLabel('Personalizar').setStyle(ButtonStyle.Primary)
            .setDisabled(disabled),
    );
}

async function disableProfileButtons(message, id) {
    await message.edit({ components: [profileButtons(id, true)] }).catch((error) => {
        if (![10008, 50001, 50013].includes(Number(error.code))) console.error('Erro ao desativar os botões do perfil:', error);
    });
}

function expirePanel(panel) {
    if (activePanels.get(panel.id) !== panel) return undefined;
    activePanels.delete(panel.id);
    clearTimeout(panel.timer);
    return disableProfileButtons(panel.message, panel.id);
}

function registerPanel(interaction, message) {
    const { id, user } = interaction;
    const panel = {
        id, message, ownerId: user.id, expiresAt: Date.now() + PROFILE_IDLE_MS,
    };
    panel.timer = setTimeout(() => expirePanel(panel), PROFILE_IDLE_MS);
    panel.timer.unref?.();
    activePanels.set(id, panel);
}

async function buildProfileCard(user, rawProfile) {
    const { renderProfileCard } = require('../../utils/profileCard');
    const profile = normalizeProfile(rawProfile);
    const {
        level, xp, money, points,
    } = profile;
    const { requiredXP } = getXPProgress(xp, level);
    const { customizations = {} } = rawProfile;
    const name = cleanDisplayText(user.globalName || user.username, 80, 'Aventureiro');
    const data = {
        name,
        level,
        title: cleanDisplayText(customizations.title, 30, levelTitle(level)),
        motto: cleanDisplayText(customizations.motto, 80, 'Minha história ainda está sendo escrita.'),
        accent: profile.customizations.color,
        crest: cleanDisplayText(customizations.crest, 8, DEFAULT_CREST),
        emblem: emblemName(getFeaturedEmblem(rawProfile)),
        achievements: achievementProgress(profile.emblems),
        milestone: closestMilestone(profile),
        money: numberFormatter.format(money),
        renown: numberFormatter.format(points),
        progress: {
            ratio: Math.min(1, xp / requiredXP),
            text: `${numberFormatter.format(xp)} / ${numberFormatter.format(requiredXP)} XP`,
        },
    };
    return new AttachmentBuilder(await renderProfileCard(user, data), {
        name: 'ficha-de-aventureiro.png',
        description: [
            name, data.title, `Nível ${level}`, data.progress.text, data.emblem, data.milestone,
            `${data.achievements} conquistas`, `${data.money} moedas`, `${data.renown} de Renome`,
        ].join('. '),
    });
}

async function handleButton(interaction) {
    const [prefix, action, panelId] = interaction.customId.split(':');
    if (prefix !== 'gideon_profile' || !panelId || !['awards', 'customize'].includes(action)) return false;
    const panel = activePanels.get(panelId);
    if (!panel || panel.message.id !== interaction.message?.id || Date.now() >= panel.expiresAt) {
        await interaction.reply({
            content: 'Os botões desta ficha expiraram. Abra o /perfil novamente.',
            flags: MessageFlags.Ephemeral,
        });
        if (panel && panel.message.id === interaction.message?.id) await expirePanel(panel);
        else if (!panel && interaction.message) await disableProfileButtons(interaction.message, panelId);
        return false;
    }
    if (panel.ownerId !== interaction.user.id) {
        await interaction.reply({ content: 'Abra seu próprio perfil com /perfil.', flags: MessageFlags.Ephemeral });
        return false;
    }
    panel.expiresAt = Date.now() + PROFILE_IDLE_MS;
    panel.timer.refresh();
    if (action === 'customize') {
        await openProfileCustomization(interaction, async (saved) => {
            if (panel.message.embeds?.length) {
                await panel.message.edit({ embeds: [buildProfileEmbed(interaction.user, saved, interaction.client.user)] });
            } else {
                const card = await buildProfileCard(interaction.user, saved);
                await panel.message.edit({ attachments: [], files: [card] });
            }
        });
        return true;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const profile = normalizeProfile(await getProfile(panel.ownerId) || {});
    const embed = new EmbedBuilder()
        .setColor(profile.customizations.color)
        .setTitle(`🏅 Conquistas da Jornada · ${achievementProgress(profile.emblems)}`)
        .setDescription(closestMilestone(profile))
        .addFields(
            { name: 'Emblemas', value: listItems(profile.emblems, 'Nenhum emblema conquistado.') },
            { name: 'Relíquias', value: listItems(profile.rewards, 'Nenhuma relíquia encontrada.') },
        );
    await interaction.editReply({ embeds: [embed] });
    return true;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('perfil')
        .setDescription('Exibe sua ficha de aventureiro.')
        .setDMPermission(false),

    async execute(interaction) {
        try {
            if (!interaction.replied && !interaction.deferred) {
                await interaction.deferReply();
            }

            const profile = await getProfile(interaction.user.id);

            if (!profile) {
                await interaction.editReply({
                    content: '❌ Não consegui abrir sua ficha agora. Tente novamente em alguns instantes.',
                });
                return;
            }

            const components = [profileButtons(interaction.id)];
            let message;
            try {
                const card = await buildProfileCard(interaction.user, profile);
                message = await interaction.editReply({ files: [card], components });
            } catch (error) {
                if (![50013, 50001].includes(Number(error.code))) {
                    console.error('Erro ao gerar ou enviar a imagem do perfil:', error);
                }
                message = await interaction.editReply({
                    embeds: [buildProfileEmbed(interaction.user, profile, interaction.client.user)],
                    components,
                });
            }
            registerPanel(interaction, message);
        } catch (error) {
            console.error('Erro ao exibir perfil:', error);
            const payload = { content: '❌ Ocorreu um erro ao abrir sua ficha de aventureiro.' };

            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(payload).catch(() => {});
            } else {
                await interaction.reply(payload).catch(() => {});
            }
        }
    },

    DEFAULT_PROFILE_COLOR,
    DEFAULT_CREST,
    buildProfileEmbed,
    buildProfileCard,
    handleButton,
    escapeDisplayText,
    generateXPBar,
    getXPProgress,
    levelTitle,
    normalizeProfile,
};
