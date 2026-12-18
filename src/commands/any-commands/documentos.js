const {
    ActionRowBuilder, AttachmentBuilder, MessageFlags, ModalBuilder, SlashCommandBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');

const { documentImageSources, fetchDocumentImage } = require('../../utils/documentImage');

const FORMATS = {
    pergaminho: {
        label: 'Pergaminho',
        name: 'Nome do destinatário',
        text: 'Mensagem do pergaminho',
        title: 'Título',
        extra: 'Assinatura',
    },
    procurado: {
        label: 'Cartaz de procurado',
        name: 'Nome da pessoa procurada',
        text: 'Motivo da procura',
        textLimit: 120,
        extra: 'Recompensa',
    },
    diario: {
        label: 'Diário',
        name: 'Nome de quem escreve',
        text: 'Relato da sessão',
        title: 'Título da entrada',
        extra: 'Data na campanha',
    },
};

function createForm(format, id, suggestedName) {
    const modal = new ModalBuilder().setCustomId(id).setTitle(format.label);
    const fields = [
        ['nome', format.name, 64, true],
        ['texto', format.text, format.textLimit ?? 2_000, true],
        ['titulo', format.title, 64, false],
        ['extra', format.extra, 60, false],
    ];
    for (const [field, label, length, required] of fields) {
        if (label) {
            const input = new TextInputBuilder()
                .setCustomId(field)
                .setLabel(label)
                .setStyle(field === 'texto' ? TextInputStyle.Paragraph : TextInputStyle.Short)
                .setMaxLength(length)
                .setRequired(required);
            if (field === 'nome' && suggestedName) input.setValue(suggestedName.slice(0, length));
            modal.addComponents(new ActionRowBuilder().addComponents(input));
        }
    }
    return modal;
}

function collectDocument(form, kind) {
    const format = FORMATS[kind];
    const read = (id) => (form.fields.fields.get(id)?.value ?? '').replace(/\r\n?/g, '\n').trim();
    return {
        kind,
        name: read('nome'),
        text: read('texto'),
        title: format.title ? read('titulo') : '',
        extra: format.extra ? read('extra') : '',
    };
}

async function createDocument(interaction) {
    const { options } = interaction;
    const kind = options.getString('tipo', true);
    const attachment = options.getAttachment('imagem');
    const privateResult = options.getBoolean('privado');
    const user = options.getUser('usuario');
    const format = FORMATS[kind];
    if (!format) return false;
    if (user && (kind !== 'procurado' || attachment)) {
        await interaction.reply({
            content: kind !== 'procurado'
                ? 'A opção **usuario** está disponível apenas no cartaz de procurado.'
                : 'Escolha apenas uma opção para o retrato do cartaz, **usuario** ou **imagem**.',
            flags: MessageFlags.Ephemeral,
        });
        return false;
    }
    const sources = user
        ? [user.displayAvatarURL({ extension: 'png', forceStatic: true, size: 1024 })]
        : documentImageSources(attachment);
    if (attachment && !sources.length) {
        await interaction.reply({
            content: 'Use uma imagem PNG, JPG ou WebP de até 4 MB e 10 megapixels.',
            flags: MessageFlags.Ephemeral,
        });
        return false;
    }
    const id = ['documentos', interaction.id].join(':');
    await interaction.showModal(createForm(format, id, user?.globalName || user?.username));
    const modal = await interaction.awaitModalSubmit({
        filter: (submission) => submission.customId === id && submission.user.id === interaction.user.id,
        time: 180_000,
    }).catch((error) => {
        if (error.code === 'InteractionCollectorError') return null;
        throw error;
    });
    if (!modal) return false;

    const data = collectDocument(modal, kind);
    if (!data.name || !data.text) {
        await modal.reply({ content: 'Preencha o nome e o texto do documento.', flags: MessageFlags.Ephemeral });
        return false;
    }
    if (format.textLimit && data.text.length > format.textLimit) {
        await modal.reply({
            content: `Use até ${format.textLimit} caracteres no motivo da procura.`,
            flags: MessageFlags.Ephemeral,
        });
        return false;
    }
    await modal.deferReply(privateResult ? { flags: MessageFlags.Ephemeral } : {});
    if (sources.length) {
        try {
            data.image = await fetchDocumentImage(sources);
        } catch {
            await modal.editReply(user
                ? 'Não consegui carregar a foto de perfil. Tente novamente ou use a opção **imagem**.'
                : 'Não consegui abrir a imagem. Anexe novamente um arquivo PNG, JPG ou WebP de até 4 MB e 10 megapixels.');
            return false;
        }
    }

    try {
        const { renderCampaignDocument } = require('../../utils/campaignDocument');
        const pages = await renderCampaignDocument(data);
        await modal.editReply({
            files: pages.map((page, index) => new AttachmentBuilder(page, {
                name: `${[kind, index + 1].join('-')}.png`,
                description: [format.label, data.name, `página ${index + 1} de ${pages.length}`].join(' · '),
            })),
            allowedMentions: { parse: [] },
        });
    } catch (error) {
        if (error.code === 'DOCUMENT_WANTED_REASON_LIMIT') {
            await modal.editReply('O motivo não cabe no rodapé do cartaz. Use um texto mais curto.');
        } else if (error.code === 'DOCUMENT_PAGES_LIMIT') {
            await modal.editReply('O texto passa de seis páginas. Reduza o conteúdo ou o número de quebras de linha.');
        } else {
            console.error('Erro ao gerar documento de campanha:', error);
            await modal.editReply('Não consegui criar o documento agora. Confira se o bot pode anexar arquivos neste canal.').catch(() => {});
        }
        return false;
    }
    return undefined;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('documentos')
        .setDescription('Crie um pergaminho, cartaz de procurado ou diário para a campanha.')
        .addStringOption((option) => option.setName('tipo')
            .setDescription('Formato do documento').setRequired(true)
            .addChoices(...Object.entries(FORMATS).map(([value, format]) => ({ name: format.label, value }))))
        .addUserOption((option) => option.setName('usuario')
            .setDescription('Cartaz de procurado · usa a foto de perfil e sugere o nome do usuário'))
        .addAttachmentOption((option) => option.setName('imagem')
            .setDescription('Retrato ou ilustração opcional em PNG, JPG ou WebP'))
        .addBooleanOption((option) => option.setName('privado')
            .setDescription('Deixa o documento visível apenas para você'))
        .setDMPermission(false),
    execute: createDocument,
};
