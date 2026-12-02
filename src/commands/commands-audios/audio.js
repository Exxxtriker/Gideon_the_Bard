/* eslint-disable max-len */
const {
    PermissionsBitField,
    SlashCommandBuilder,
} = require('discord.js');
const { entersState, VoiceConnectionStatus } = require('@discordjs/voice');
const path = require('path');
const fs = require('fs');
const AudioPlayerManager = require('../../handlers/AudioPlayerHandler');
const activePlayers = require('../../handlers/activePlayers');
const { createSoundpadMessage } = require('../../handlers/soundpadPanel');
const { isMusicActive } = require('../music/play');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('soundpad')
        .setDescription('Abre o painel de áudios do bardo para tocar efeitos sonoros e músicas de fundo.')
        .setDMPermission(false),

    async execute(interaction) {
        if (!interaction.inGuild() || !interaction.guild || !interaction.channel) {
            return interaction.reply({
                content: '⚠️ O soundpad só pode ser usado dentro de um servidor.',
                flags: 64,
            });
        }

        const guildId = interaction.guild.id;

        if (isMusicActive(guildId)) {
            return interaction.reply({
                content: '⚠️ O player de música está ativo. Encerre-o antes de usar `/soundpad`.',
                flags: 64,
            });
        }

        const existingPlayer = activePlayers.get(guildId);
        if (existingPlayer?.destroyed) activePlayers.delete(guildId);
        if (activePlayers.has(guildId)) {
            return interaction.reply({ content: '⚠️ Já existe um menu de áudio ativo neste servidor!', flags: 64 });
        }

        const voiceChannel = interaction.member.voice.channel;
        if (!voiceChannel) {
            return interaction.reply({ content: '⚠️ Você precisa estar em um canal de voz para usar este comando!', flags: 64 });
        }

        const botPermissions = voiceChannel.permissionsFor(interaction.guild.members.me);
        if (!botPermissions?.has([PermissionsBitField.Flags.Connect, PermissionsBitField.Flags.Speak])) {
            return interaction.reply({
                content: '⚠️ Preciso das permissões Conectar e Falar nesse canal.',
                flags: 64,
            });
        }

        const textPermissions = interaction.channel.permissionsFor?.(interaction.guild.members.me);
        if (!textPermissions?.has([
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.EmbedLinks,
        ])) {
            return interaction.reply({
                content: '⚠️ Preciso das permissões Ver Canal, Enviar Mensagens e Inserir Links neste canal.',
                flags: 64,
            });
        }

        const audioFolder = path.join(__dirname, 'audios');
        if (!fs.existsSync(audioFolder)) {
            return interaction.reply({ content: '⚠️ A pasta de áudios não foi encontrada!', flags: 64 });
        }

        // Reserva o servidor antes do primeiro await e impede duas inicializações simultâneas.
        const reservation = { initializing: true, destroyed: false };
        activePlayers.set(guildId, reservation);
        try {
            await interaction.deferReply({ flags: 64 });
        } catch (error) {
            if (activePlayers.get(guildId) === reservation) activePlayers.delete(guildId);
            if ([10062, 40060].includes(Number(error.code))) return undefined;
            throw error;
        }

        const supportedExtensions = ['.mp3', '.ogg', '.wav'];
        let audioFiles;
        try {
            audioFiles = fs.readdirSync(audioFolder)
                .filter((file) => supportedExtensions.includes(path.extname(file).toLowerCase()));
        } catch (error) {
            if (activePlayers.get(guildId) === reservation) activePlayers.delete(guildId);
            console.error('Erro ao ler a pasta do soundpad:', error);
            return interaction.editReply({
                content: '❌ Não foi possível ler a pasta de áudios.',
            });
        }
        const audioNames = [...new Set(audioFiles.map((file) => path.basename(file, path.extname(file))))];

        if (audioNames.length === 0) {
            if (activePlayers.get(guildId) === reservation) activePlayers.delete(guildId);
            return interaction.editReply({ content: '⚠️ Nenhum áudio encontrado na pasta!' });
        }

        let deleteListener;
        let playerManager;
        const cleanup = () => {
            if (activePlayers.get(guildId) === playerManager) activePlayers.delete(guildId);
            if (deleteListener) interaction.client.removeListener('messageDelete', deleteListener);
        };

        try {
            playerManager = new AudioPlayerManager(
                interaction.guild,
                voiceChannel,
                audioFolder,
                supportedExtensions,
                interaction.client,
                cleanup,
            );
        } catch (error) {
            if (activePlayers.get(guildId) === reservation) activePlayers.delete(guildId);
            console.error('Erro ao preparar player de áudio:', error);
            return interaction.editReply('❌ Não foi possível preparar o soundpad neste servidor.');
        }
        activePlayers.set(guildId, playerManager);
        try {
            await entersState(playerManager.connection, VoiceConnectionStatus.Ready, 10_000);
            if (playerManager.destroyed) throw new Error('Sessão de voz já encerrada.');
        } catch (error) {
            playerManager.destroy();
            console.error('Erro ao conectar o soundpad ao canal de voz:', error);
            return interaction.editReply('❌ O Soundpad não conseguiu se conectar à call. Confira o canal e tente novamente.');
        }

        let sentMessage;
        try {
            sentMessage = await interaction.channel.send(createSoundpadMessage(playerManager));
        } catch (error) {
            playerManager.destroy();
            console.error('Erro ao criar painel de áudio:', error);
            return interaction.editReply('❌ Não foi possível criar o painel de áudio neste canal.');
        }

        if (playerManager.destroyed) {
            await sentMessage.delete().catch((error) => {
                if (Number(error.code) !== 10008) console.error('Erro ao apagar painel de áudio encerrado:', error);
            });
            return interaction.editReply('⚠️ O Soundpad foi encerrado antes de o painel ficar pronto.');
        }
        playerManager.setSentMessage(sentMessage);
        playerManager.setUpdateMessageFunction(async () => {
            if (playerManager.destroyed) return;
            await sentMessage.edit(createSoundpadMessage(playerManager))
                .catch((error) => {
                    if (error.code === 10008) {
                        playerManager.destroy();
                        return;
                    }
                    throw error;
                });
        });

        // Listener para deletar o menu manualmente
        deleteListener = async (message) => {
            if (message.id === sentMessage.id) {
                playerManager.destroy();
            }
        };
        interaction.client.on('messageDelete', deleteListener);

        // Inicia idleTimeout automaticamente
        playerManager.startIdleTimeout();
        await interaction.deleteReply().catch((error) => {
            if (![10008, 10062].includes(Number(error.code))) {
                console.error('Não foi possível remover a confirmação do painel:', error);
            }
        });
        return undefined;
    },
};
