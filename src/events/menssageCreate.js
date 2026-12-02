const { Events } = require('discord.js');
const { addInteraction, checkEmblems } = require('../utils/profileManager');
const { isDiceExpression, rollMessage } = require('../commands/any-commands/rolls');

module.exports = {
    name: Events.MessageCreate,
    async execute(message) {
        if (message.author.bot || message.webhookId) return;
        let source = 'message';

        if (isDiceExpression(message.content)) {
            try {
                const result = rollMessage(message.content, undefined, { chat: true });
                source = result.draws > 0 ? 'dice' : 'message';
                await message.reply({
                    content: result.content,
                    allowedMentions: { repliedUser: false, parse: [] },
                    failIfNotExists: false,
                });
            } catch (error) {
                await message.reply({
                    content: `❌ ${error.message}`,
                    allowedMentions: { repliedUser: false, parse: [] },
                    failIfNotExists: false,
                }).catch(() => {});
                source = 'renown';
            }
        }

        if (!message.guildId) return;
        if (!message.content.trim() && !message.attachments?.size) source = 'renown';

        try {
            const profile = await addInteraction(message.guildId, message.author.id, message.author.username, source);
            if (!profile) return;
            const { newEmblems, newRewards } = await checkEmblems(profile);

            if (newEmblems.length > 0 || newRewards.length > 0) {
                let reply = `${message.author}, você desbloqueou:`;
                if (newEmblems.length > 0) reply += `\n**Emblemas:** ${newEmblems.join(', ')}`;
                if (newRewards.length > 0) reply += `\n**Recompensas:** ${newRewards.join(', ')}`;
                await message.channel.send({ content: reply, allowedMentions: { users: [message.author.id] } });
            }
        } catch (error) {
            console.error('Erro ao processar XP da mensagem:', error);
        }
    },
};
