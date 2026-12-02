const { SlashCommandBuilder } = require('discord.js');
const engine = require('../../utils/diceEngine');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('roll')
        .setDescription('Rola dados ou calcula uma expressão matemática')
        .addStringOption((option) => option.setName('expressao')
            .setDescription('Ex.: 1d20+7, 10x10+78 ou 85+50%')
            .setRequired(true))
        .setDMPermission(false),

    async execute(interaction) {
        let response;
        let xpSource = false;
        try {
            const result = engine.rollMessage(interaction.options.getString('expressao'));
            response = { content: result.content, allowedMentions: { parse: [] } };
            xpSource = result.draws > 0 ? 'dice' : 'command';
        } catch (error) {
            response = { content: `❌ ${error.message}`, flags: 64, allowedMentions: { parse: [] } };
        }
        await interaction.reply(response);
        return xpSource;
    },
    ...engine,
    calculateExpression: engine.rollExpression,
    parseArithmeticExpression: (rawInput) => engine.parseRollExpression(rawInput).tree,
};
