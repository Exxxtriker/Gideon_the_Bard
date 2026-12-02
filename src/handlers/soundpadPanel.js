const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ContainerBuilder,
    MessageFlags,
    SectionBuilder,
    SeparatorBuilder,
    StringSelectMenuBuilder,
    TextDisplayBuilder,
    ThumbnailBuilder,
    escapeMarkdown,
} = require('discord.js');
const { getCategoryEmoji } = require('../utils/audioCatalog');

const SOUNDPAD_GIF = 'https://img1.picmix.com/output/stamp/normal/2/1/0/5/2725012_1e75a.gif';
const ICONS = {
    pause: '1577064926210687018',
    play: '1577065027947462666',
    repeat: '1577065227382558833',
    stop: '1577066030705152254',
    volumeDown: '1577066135919001610',
    volumeUp: '1577066231872229496',
};

function button(action, label, options = {}) {
    const { emoji, style = ButtonStyle.Secondary, disabled = false } = options;
    const control = new ButtonBuilder()
        .setCustomId(`soundpad_${action}`)
        .setLabel(label)
        .setStyle(style)
        .setDisabled(disabled);
    if (emoji) control.setEmoji(emoji);
    return control;
}

function addLayer(panel, manager, layer, name, title, playLabel) {
    const { category, page } = manager.catalogPositions[layer];
    const pages = manager.getTotalPages(layer);
    const categories = manager.getCategories(layer);
    const audioPage = manager.getAudioPage(layer);
    const volume = Math.round(manager.volumes[layer] * 100);
    const sourceChannel = manager.getAudioMetadata(name)?.sourceChannel;
    const status = name ? escapeMarkdown(manager.getDisplayName(name).replace(/\s+/g, ' ').slice(0, 125)) : 'Nenhum áudio ativo';
    const source = sourceChannel ? ` · Fonte ${escapeMarkdown(String(sourceChannel).replace(/\s+/g, ' ').slice(0, 100))}` : '';
    panel
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent([
            `### ${title}`,
            `**${status}**`,
            `-# Volume ${volume}%${source}`,
        ].join('\n')));

    if (categories.length > 1) {
        panel.addActionRowComponents(new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`soundpad_category_${layer}`)
                .setPlaceholder(category || 'Escolher categoria')
                .addOptions(categories.map((label) => ({
                    label,
                    value: label,
                    emoji: getCategoryEmoji(label),
                    default: label === category,
                }))),
        ));
    }

    if (audioPage.length) {
        panel.addActionRowComponents(new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`soundpad_select_${layer}`)
                .setPlaceholder(pages > 1 ? `${playLabel} · Página ${page}/${pages}` : playLabel)
                .addOptions(audioPage.map((entry) => ({
                    label: entry.displayName.slice(0, 100),
                    value: entry.id,
                }))),
        ));
    }

    if (pages > 1) {
        panel.addActionRowComponents(new ActionRowBuilder().addComponents(
            button(`previous_${layer}`, 'Anterior', { emoji: '◀️', disabled: page <= 1 }),
            button(`next_${layer}`, 'Próxima', { emoji: '▶️', disabled: page >= pages }),
        ));
    }

    const controls = [
        button(`${layer}_down`, 'Vol −', { emoji: { id: ICONS.volumeDown }, disabled: volume === 0 }),
        button(`${layer}_up`, 'Vol +', { emoji: { id: ICONS.volumeUp }, disabled: volume === 200 }),
    ];
    if (layer === 'background') {
        controls.unshift(button('loop', manager.loopEnabled ? 'Loop ativo' : 'Loop inativo', {
            emoji: { id: ICONS.repeat },
            style: manager.loopEnabled ? ButtonStyle.Success : ButtonStyle.Secondary,
        }));
    }
    controls.push(button(`stop_${layer}`, 'Parar', {
        emoji: { id: ICONS.stop }, style: ButtonStyle.Danger, disabled: !name,
    }));
    panel.addActionRowComponents(new ActionRowBuilder().addComponents(...controls));
}

function createSoundpadMessage(manager) {
    const count = manager.getAudioCount();
    const refreshedAt = Math.floor(manager.lastReloadAt / 1000);
    const hasAudio = Boolean(manager.backgroundAudioName || manager.effectAudioName);
    const paused = manager.isPaused();
    let color = hasAudio ? 0x71385E : 0x47375F;
    if (paused) color = 0xC39A55;
    const panel = new ContainerBuilder()
        .setAccentColor(color)
        .addSectionComponents(new SectionBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent([
                '## ⚜ Mesa de Som do Bardo',
                `<#${manager.voiceChannel.id}> · **${manager.getPlaybackStatusLabel()}**`,
                `-# ${count} no acervo · Atualizado <t:${refreshedAt}:R>`,
                count ? null : 'Adicione trilhas, músicas ou efeitos ao catálogo e clique em Atualizar.',
            ].filter(Boolean).join('\n')))
            .setThumbnailAccessory(new ThumbnailBuilder().setURL(SOUNDPAD_GIF).setDescription('Animação do Soundpad do Bardo')));

    addLayer(panel, manager, 'background', manager.backgroundAudioName, '🎶 Trilha', 'Escolher trilha');
    addLayer(panel, manager, 'effect', manager.effectAudioName, '⚡ Efeitos', 'Disparar efeito');

    panel
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(new ActionRowBuilder().addComponents(
            button(paused ? 'resume' : 'pause', paused ? 'Continuar' : 'Pausar', {
                emoji: { id: paused ? ICONS.play : ICONS.pause },
                style: paused ? ButtonStyle.Success : ButtonStyle.Primary,
                disabled: !hasAudio,
            }),
            button('reload', 'Atualizar', { emoji: '🔄' }),
            button('close', 'Encerrar', { emoji: { id: ICONS.stop }, style: ButtonStyle.Danger }),
        ));

    return { flags: MessageFlags.IsComponentsV2, components: [panel], allowedMentions: { parse: [] } };
}

module.exports = { createSoundpadMessage };
