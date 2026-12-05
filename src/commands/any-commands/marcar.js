const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, InteractionContextType,
    MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, Routes, SeparatorBuilder,
    SlashCommandBuilder, TextDisplayBuilder, escapeMarkdown, time,
} = require('discord.js');
const ScheduledTable = require('../../models/scheduledTable');
const { documentImageSources, fetchDocumentImage } = require('../../utils/documentImage');

const PREFIX = 'gideon_table:';
const PLAYER_LIMIT = 10;
const BANNER_NAME = 'banner-mesa.webp';
const STATUS = {
    sending: '➜ Enviando convite',
    pending: '⏳ Aguardando resposta',
    yes: '✅ Confirmou presença',
    no: '❌ Não vai participar',
    failed: '⚠️ DM não entregue',
};
const panelUpdates = new Map();
const inviteUpdates = new Map();

function parseStart(value) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/u.exec(value.trim());
    if (!match) return null;
    const [, day, month, year, hours, minutes] = match.map(Number);
    const local = new Date(Date.UTC(year, month - 1, day, hours, minutes));
    if (local.getUTCFullYear() !== year || local.getUTCMonth() !== month - 1
        || local.getUTCDate() !== day || local.getUTCHours() !== hours
        || local.getUTCMinutes() !== minutes) return null;
    return new Date(local.getTime() + 3 * 60 * 60 * 1000);
}

async function loadBanner(attachment) {
    const sources = documentImageSources(attachment);
    if (!sources.length) throw new Error('Anexo inválido.');
    const image = await fetchDocumentImage(sources);
    const { createCanvas } = require('@napi-rs/canvas');
    const scale = Math.min(1, 1200 / image.width, 700 / image.height);
    const canvas = createCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.encode('webp', 88);
}

function addText(card, lines) {
    return card.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
}

function safeText(value) {
    return escapeMarkdown(value.replace(/\s+/gu, ' ').trim());
}

function sessionCard(table, heading, color, hasBanner) {
    const card = new ContainerBuilder().setAccentColor(color);
    addText(card, [heading, `## ${safeText(table.name)}`]);
    if (hasBanner) {
        card.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
            new MediaGalleryItemBuilder()
                .setURL(`attachment://${BANNER_NAME}`)
                .setDescription('Banner da mesa de RPG'),
        ));
    }
    return addText(card, [
        `**Sistema** · ${safeText(table.system)}`,
        `**Início** · ${time(table.startsAt, 'F')} (${time(table.startsAt, 'R')})`,
    ]);
}

function button(tableId, action, style, label) {
    return new ButtonBuilder().setCustomId(`${PREFIX}${tableId}:${action}`).setStyle(style).setLabel(label);
}

function panelCard(table, tableId, hasBanner = Boolean(table.panelAttachmentId)) {
    const started = table.startsAt.getTime() <= Date.now();
    const yes = table.participants.filter(({ status }) => status === 'yes').length;
    const card = sessionCard(table, '-# 📜 AGENDA DO MESTRE', 0xb68a47, hasBanner);
    card.addSeparatorComponents(new SeparatorBuilder());
    addText(card, [
        '### Lista de presença',
        ...table.participants.map(({ userId, status }) => {
            const label = started && status === 'pending' ? '— Sem resposta' : STATUS[status];
            return `<@${userId}> · ${label}`;
        }),
        `-# ${yes} de ${table.participants.length} confirmados · ${started ? 'Respostas encerradas' : 'Respostas abertas'}`,
    ]);
    return card.addActionRowComponents(new ActionRowBuilder().addComponents(
        button(tableId, 'refresh', ButtonStyle.Secondary, 'Atualizar lista').setEmoji('🔄'),
    ));
}

function inviteCard(table, tableId, hasBanner, status) {
    const color = { yes: 0x3f775d, no: 0x934b55 }[status] ?? 0x735388;
    const card = sessionCard(table, '-# 🎲 CONVITE PARA A MESA', color, hasBanner);
    addText(card, [`**Mestre** · <@${table.masterId}>`]);
    card.addSeparatorComponents(new SeparatorBuilder());
    addText(card, status
        ? [`**Sua resposta** · ${STATUS[status]}`, '-# Você pode mudar a resposta até o início da sessão.']
        : ['**Você vai jogar?**', '-# Responda até o início da sessão.']);
    return card.addActionRowComponents(new ActionRowBuilder().addComponents(
        button(tableId, 'yes', status === 'no' ? ButtonStyle.Secondary : ButtonStyle.Success, 'Vou participar'),
        button(tableId, 'no', status === 'yes' ? ButtonStyle.Secondary : ButtonStyle.Danger, 'Não vou'),
    ));
}

function dmPayload(card, banner) {
    return {
        flags: MessageFlags.IsComponentsV2,
        components: [card],
        allowedMentions: { parse: [] },
        ...(banner && { files: [{ attachment: banner, name: BANNER_NAME }] }),
    };
}

function enqueue(updates, key, task) {
    const previous = updates.get(key) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    updates.set(key, next);
    return next.finally(() => {
        if (updates.get(key) === next) updates.delete(key);
    });
}

function refreshPanel(client, tableId) {
    return enqueue(panelUpdates, tableId, async () => {
        const table = await ScheduledTable.findById(tableId).lean();
        if (!table?.panelMessageId) return;
        const body = {
            flags: MessageFlags.IsComponentsV2,
            embeds: [],
            components: [panelCard(table, tableId).toJSON()],
            allowed_mentions: { parse: [] },
        };
        if (table.panelAttachmentId) body.attachments = [{ id: table.panelAttachmentId }];
        await client.rest.patch(Routes.channelMessage(table.panelChannelId, table.panelMessageId), { body });
    });
}

async function sendInvite(user, table, banner) {
    const card = inviteCard(table, table.id, Boolean(banner));
    let status = 'pending';
    try {
        await user.send(dmPayload(card, banner));
    } catch (error) {
        status = 'failed';
        if (Number(error.code) !== 50007) console.error('Falha ao enviar convite de mesa.', { code: error.code });
    }
    await ScheduledTable.updateOne({
        _id: table.id,
        participants: { $elemMatch: { userId: user.id, status: 'sending' } },
    }, { $set: { 'participants.$.status': status } });
    return status === 'pending';
}

const data = new SlashCommandBuilder()
    .setName('marcar')
    .setDescription('Agenda uma sessão de RPG e pede confirmação por mensagem privada.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) => option.setName('mesa').setDescription('Nome da mesa').setMaxLength(100).setRequired(true))
    .addStringOption((option) => option.setName('sistema').setDescription('Sistema de RPG').setMaxLength(80).setRequired(true))
    .addStringOption((option) => option.setName('inicio').setDescription('Data e hora de Brasília no formato DD/MM/AAAA HH:mm').setRequired(true));
for (let index = 1; index <= PLAYER_LIMIT; index += 1) {
    data.addUserOption((option) => option
        .setName(`jogador_${index}`).setDescription(`Jogador ${index}`).setRequired(index === 1));
}
data.addAttachmentOption((option) => option.setName('banner').setDescription('Imagem PNG, JPG ou WebP para os convites'));

async function execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const { options, user } = interaction;
    const name = options.getString('mesa', true).trim();
    const system = options.getString('sistema', true).trim();
    const startsAt = parseStart(options.getString('inicio', true));
    if (!name || !system || !startsAt || startsAt.getTime() <= Date.now()) {
        await interaction.editReply('Preencha o nome e o sistema e escolha uma data futura em DD/MM/AAAA HH:mm (Brasília).');
        return false;
    }

    const selected = Array.from({ length: PLAYER_LIMIT }, (_, index) => `jogador_${index + 1}`)
        .map((option) => ({ player: options.getUser(option), member: options.getMember(option) }))
        .filter(({ player }) => player);
    if (selected.some(({ player, member }) => player.bot || player.id === user.id || !member)) {
        await interaction.editReply('Selecione jogadores deste servidor, sem incluir bots ou você mesmo.');
        return false;
    }
    const players = new Map(selected.map(({ player }) => [player.id, player]));

    const attachment = options.getAttachment('banner');
    let banner;
    if (attachment) {
        try {
            banner = await loadBanner(attachment);
        } catch {
            await interaction.editReply('Não consegui abrir o banner. Use PNG, JPG ou WebP de até 4 MB e 10 megapixels.');
            return false;
        }
    }

    const table = await ScheduledTable.create({
        _id: interaction.id,
        masterId: user.id,
        name,
        system,
        startsAt,
        participants: [...players.keys()].map((userId) => ({ userId, status: 'sending' })),
    });
    const card = panelCard(table, table.id, Boolean(banner));
    let panel;
    try {
        panel = await user.send(dmPayload(card, banner));
    } catch (error) {
        await table.deleteOne();
        if (Number(error.code) !== 50007) console.error('Falha ao enviar painel de mesa.', { code: error.code });
        await interaction.editReply('Não consegui enviar o painel para sua DM. Libere mensagens privadas deste servidor e tente novamente.');
        return false;
    }
    table.panelChannelId = panel.channelId;
    table.panelMessageId = panel.id;
    table.panelAttachmentId = panel.attachments.find((file) => file.name === BANNER_NAME)?.id;
    await table.save();

    const delivered = await Promise.all([...players.values()].map((player) => sendInvite(player, table, banner)));
    await refreshPanel(interaction.client, table.id).catch((error) => {
        console.error('Erro ao atualizar o painel da mesa:', error);
    });
    const sent = delivered.filter(Boolean).length;
    await interaction.editReply(`Painel enviado à sua DM. Convites entregues: ${sent}/${players.size}.`);
    return undefined;
}

async function saveAnswer(interaction, tableId, action) {
    const saved = await ScheduledTable.findOneAndUpdate({
        _id: tableId,
        panelMessageId: { $exists: true },
        startsAt: { $gt: new Date() },
        participants: { $elemMatch: { userId: interaction.user.id, status: { $ne: 'failed' } } },
    }, { $set: { 'participants.$.status': action } }, { new: true }).lean();
    if (!saved) {
        await interaction.followUp({ content: 'Este convite não está disponível para resposta.', flags: MessageFlags.Ephemeral });
        return;
    }

    const banner = interaction.message.attachments.find(({ name }) => name === BANNER_NAME);
    const card = inviteCard(saved, tableId, Boolean(banner), action);
    const message = {
        ...dmPayload(card),
        attachments: banner ? [{ id: banner.id }] : [],
    };
    if (!interaction.message.flags.has(MessageFlags.IsComponentsV2)) message.embeds = [];
    const updates = await Promise.allSettled([
        interaction.message.edit(message),
        refreshPanel(interaction.client, tableId),
    ]);
    for (const result of updates) {
        if (result.status === 'rejected') console.error('Falha ao atualizar a DM após confirmação de mesa:', result.reason);
    }
    if (updates[0].status === 'rejected') {
        await interaction.followUp({ content: STATUS[action], flags: MessageFlags.Ephemeral });
    }
}

async function handleButton(interaction) {
    const [, tableId, action] = interaction.customId.split(':');
    if (interaction.inGuild()) return;
    await interaction.deferUpdate();
    if (action === 'refresh') {
        const table = await ScheduledTable.findById(tableId).lean();
        if (interaction.user.id === table?.masterId && interaction.message.id === table.panelMessageId) {
            await refreshPanel(interaction.client, tableId);
        }
    } else if (['yes', 'no'].includes(action)) {
        await enqueue(inviteUpdates, interaction.message.id, () => saveAnswer(interaction, tableId, action));
    }
}

module.exports = {
    data, execute, handleButton, buttonPrefix: PREFIX,
};
