/* eslint-disable max-len */
const { Events, MessageFlags } = require('discord.js');
const { addInteraction, checkEmblems } = require('../utils/profileManager');

module.exports = {
    name: Events.InteractionCreate,
    async execute(interaction, dependencies = { addInteraction, checkEmblems }) {
        if (interaction.isAutocomplete?.()) {
            const autocompleteCommand = interaction.client.commands.get(interaction.commandName);
            if (typeof autocompleteCommand?.autocomplete === 'function') {
                await autocompleteCommand.autocomplete(interaction).catch(async (error) => {
                    console.error(`Erro no autocomplete de /${interaction.commandName}:`, error);
                    await interaction.respond([]).catch(() => {});
                });
            }
            return;
        }
        const { user } = interaction;
        const { guildId } = interaction;

        const grantProgress = async (checkUnlocks, source = 'command') => {
            if (!guildId || user.bot) return { newEmblems: [], newRewards: [] };
            try {
                const profile = await dependencies.addInteraction(user.id, user.username, source);
                return profile && checkUnlocks
                    ? await dependencies.checkEmblems(profile)
                    : { newEmblems: [], newRewards: [] };
            } catch (profileErr) {
                console.error('Erro ao atualizar perfil:', profileErr);
                return { newEmblems: [], newRewards: [] };
            }
        };

        if (!interaction.isChatInputCommand()) {
            const dungeon = interaction.client.commands.get('dungeon');
            if (dungeon?.componentPrefix && interaction.customId?.startsWith(dungeon.componentPrefix)) {
                // O coletor da partida concede progresso apenas após validar a ação.
                if (!dungeon.isParticipant(interaction.message?.id, user.id)) {
                    await interaction.reply({
                        content: 'Você não participa desta masmorra ou a partida já terminou.',
                        flags: MessageFlags.Ephemeral,
                    }).catch((error) => {
                        if (![10008, 10062, 40060].includes(Number(error.code))) console.error('Erro ao responder na masmorra:', error);
                    });
                }
                return;
            }
            const schedule = interaction.client.commands.get('marcar');
            if (interaction.isButton?.() && schedule && interaction.customId?.startsWith(schedule.buttonPrefix)) {
                try {
                    await schedule.handleButton(interaction);
                } catch (error) {
                    console.error('Erro ao processar confirmação de mesa:', error);
                    const response = { content: 'Não consegui processar esta resposta agora. Tente novamente.', flags: MessageFlags.Ephemeral };
                    const respond = interaction.deferred ? 'followUp' : 'reply';
                    await interaction[respond](response).catch(() => {});
                }
                return;
            }
            if (interaction.isButton?.() && interaction.customId?.startsWith('gideon_profile:')) {
                try {
                    const accepted = await interaction.client.commands.get('perfil')?.handleButton(interaction);
                    if (accepted) await grantProgress(false);
                } catch (error) {
                    if (![10008, 10062, 40060].includes(Number(error.code))) console.error('Erro em botão do perfil:', error);
                }
                return;
            }
            const earnsXp = interaction.isMessageComponent?.() || interaction.isModalSubmit?.();
            await grantProgress(false, earnsXp ? 'command' : 'renown');
            return;
        }

        const command = interaction.client.commands.get(interaction.commandName);
        if (!command) {
            await grantProgress(false, 'renown');
            return;
        }

        const awardBeforeCommand = interaction.commandName === 'perfil';
        let unlocks = { newEmblems: [], newRewards: [] };

        if (awardBeforeCommand) {
            if (!interaction.replied && !interaction.deferred) {
                await interaction.deferReply({ flags: 0 }).catch((error) => {
                    console.error('Erro ao preparar o comando /perfil:', error);
                });
            }
            unlocks = await grantProgress(true);
        }

        try {
            const xpSource = await command.execute(interaction);
            if (interaction.commandName === 'dungeon' && xpSource === false) return;
            if (!awardBeforeCommand) {
                const source = xpSource === 'dice' ? 'dice' : 'command';
                unlocks = await grantProgress(true, xpSource === false ? 'renown' : source);
            }
        } catch (err) {
            console.error('Erro ao processar interação:', err);
            try {
                if (!interaction.replied && !interaction.deferred) {
                    await interaction.reply({
                        content: '⚠️ Houve um erro ao executar este comando.',
                        flags: 64, // 64 = ephemeral flag
                    });
                } else if (interaction.deferred) {
                    await interaction.editReply({
                        content: '⚠️ Houve um erro ao executar este comando.',
                    });
                }
            } catch (replyErr) {
                console.error('Erro ao tentar responder após falha:', replyErr);
            }
            if (!awardBeforeCommand) unlocks = await grantProgress(true, 'renown');
        }

        const { newEmblems, newRewards } = unlocks;
        if (!interaction.isRepliable() || (newEmblems.length === 0 && newRewards.length === 0)) return;
        const notification = {
            content: `${user}, você desbloqueou:\n🏅 Emblemas: ${newEmblems.join(', ') || 'nenhum'}\n🎁 Recompensas: ${newRewards.join(', ') || 'nenhuma'}`,
            flags: 64,
        };
        if (interaction.replied || interaction.deferred) {
            await interaction.followUp(notification).catch(() => {});
        } else {
            await interaction.reply(notification).catch(() => {});
        }
    },
};
